import { test, expect } from '@playwright/test'
import { parseProject } from '../src/files.js'
import { readProjectFile } from '../src/versionStore.js'
import { diffProjects } from '../src/versionDiff.js'
import { fixture } from './fixtures.js'

const port = { side: 'bottom', ratio: 0.5 }
const manual = { ...port, dx: -15.5, dy: 42 }
const disabled = { ...port, disabled: true }

function project(incomingJunctions, junctions = [disabled]) {
  const doc = structuredClone(fixture)
  Object.assign(doc.states[0], { incomingJunctions, junctions })
  return doc
}

test('Incoming and outgoing preferences at the same port survive project and history imports', async () => {
  const doc = project([manual])
  const backup = {
    format: 'StateFlow.history.v1',
    project: doc,
    versions: [
      { doc: project([disabled], [manual]), name: 'V02', time: 2, starred: false },
      { doc: fixture, name: 'V01', time: 1, starred: false },
    ],
  }
  const { next, versions } = await readProjectFile(new Blob([JSON.stringify(backup)]))
  for (const result of [parseProject(JSON.stringify(doc)), next]) {
    expect(result.states[0]).toMatchObject({ incomingJunctions: [manual], junctions: [disabled] })
    expect(result.transitions).toEqual(doc.transitions)
  }
  expect(versions[0].doc.states[0]).toMatchObject({ incomingJunctions: [disabled], junctions: [manual] })
  expect(versions[1].doc.states[0]).not.toHaveProperty('incomingJunctions')
})

test('Imports reject duplicate or malformed merge preferences', () => {
  for (const list of [null, [manual, disabled], [port], [{ ...manual, ratio: 2 }], [{ ...manual, dy: '42' }]]) {
    expect(() => parseProject(JSON.stringify(project(list)))).toThrow(/merge junction/)
  }
})

test('A merge can change or reset without hiding the outgoing preference in a diff', () => {
  const before = project([manual])
  expect(diffProjects(before, project([disabled], [manual]))[0].fields).toEqual([
    { label: 'Junction · Bottom 50%', before: 'Off', after: '(-15.5, 42) px' },
    { label: 'Merge junction · Bottom 50%', before: '(-15.5, 42) px', after: 'Off' },
  ])
  expect(diffProjects(before, project(undefined))[0].fields).toEqual([
    { label: 'Merge junction · Bottom 50%', before: '(-15.5, 42) px', after: 'Auto' },
  ])
})
