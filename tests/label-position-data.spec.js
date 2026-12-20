import { expect, test } from '@playwright/test'
import { reversePatch } from '../src/editing.js'
import { parseProject } from '../src/files.js'
import { diffProjects } from '../src/versionDiff.js'
import { readProjectFile } from '../src/versionStore.js'
import { fixture } from './fixtures.js'

function project(labelRatio) {
  const doc = structuredClone(fixture)
  doc.transitions[0].labelRatio = labelRatio
  return doc
}

test('Manual condition positions survive project and version imports, including the exact midpoint', async () => {
  const doc = project(0.5)
  const backup = {
    format: 'StateFlow.history.v1',
    project: doc,
    versions: [{ doc: project(0.235), name: 'V01', time: 1, starred: false }],
  }
  const { next, versions } = await readProjectFile(new Blob([JSON.stringify(backup)]))
  expect(next.transitions).toEqual(doc.transitions)
  expect(versions[0].doc.transitions).toEqual(project(0.235).transitions)
  expect(next.transitions[1]).not.toHaveProperty('labelRatio')
  expect(diffProjects(fixture, next)[0].fields).toEqual([
    { label: 'Condition position', before: 'Auto', after: '50%' },
  ])
  expect(diffProjects(next, versions[0].doc)[0].fields).toEqual([
    { label: 'Condition position', before: '50%', after: '23.5%' },
  ])
})

test('Condition positions are numeric fractions and reverse with the transition', () => {
  for (const ratio of [-0.01, 1.01, '0.5', true, null, []]) {
    expect(() => parseProject(JSON.stringify(project(ratio)))).toThrow(/condition position/)
  }
  expect(reversePatch(fixture.transitions[0])).not.toHaveProperty('labelRatio')
  for (const ratio of [0, 0.25, 0.5, 1]) {
    const edge = parseProject(JSON.stringify(project(ratio))).transitions[0]
    expect(reversePatch(edge).labelRatio).toBe(1 - ratio)
  }
})
