import { test, expect } from '@playwright/test'
import { parseProject } from '../src/files.js'
import { readProjectFile } from '../src/versionStore.js'
import { diffProjects } from '../src/versionDiff.js'
import { fixture } from './fixtures.js'

const manual = { side: 'bottom', ratio: 0.5, dx: -12.5, dy: 35 }
const disabled = { side: 'right', ratio: 0, disabled: true }
const anchor = { id: 'n1', ax: 0, ay: -1, dx: -12.5, dy: -35 }

function project(junctions) {
  const doc = structuredClone(fixture)
  doc.states[0].junctions = junctions
  return doc
}

test('State junction settings survive project and history imports without creating extra states or edges', async () => {
  const doc = project([{ ...manual, anchor }, disabled, { side: 'top', ratio: 1, dx: 0, dy: -15 }])
  doc.states[0].incomingJunctions = [{ ...manual, anchor: { ...anchor, id: 'n2' } }]
  const backup = {
    format: 'StateFlow.history.v1',
    project: doc,
    versions: [
      { doc, name: 'V02', time: 2, starred: true },
      { doc: fixture, name: 'V01', time: 1, starred: false },
    ],
  }
  const { next, versions } = await readProjectFile(new Blob([JSON.stringify(backup)]))
  for (const result of [parseProject(JSON.stringify(doc)), next, versions[0].doc]) {
    expect(result.states[0].junctions).toEqual(doc.states[0].junctions)
    expect(result.states[0].incomingJunctions).toEqual(doc.states[0].incomingJunctions)
    expect(result.states[1]).not.toHaveProperty('junctions')
    expect(result.states).toHaveLength(doc.states.length)
    expect(result.transitions).toEqual(doc.transitions)
  }
  expect(versions[1].doc.states[0]).not.toHaveProperty('junctions')
})

test('Junction anchors must refer to another state and use valid relative coordinates', () => {
  for (const key of ['junctions', 'incomingJunctions']) {
    for (const entry of [
      { ...disabled, anchor },
      { ...manual, anchor: null },
      { ...manual, anchor: { ...anchor, id: 'n0' } },
      { ...manual, anchor: { ...anchor, id: 'global0' } },
      { ...manual, anchor: { ...anchor, id: 'missing' } },
      { ...manual, anchor: { ...anchor, ax: 0.5 } },
      { ...manual, anchor: { ...anchor, ay: -2 } },
      { ...manual, anchor: { ...anchor, dx: 1e9 } },
      { ...manual, anchor: { ...anchor, dy: undefined } },
      { ...manual, anchor, extra: true },
    ]) {
      const doc = project([])
      doc.states[0][key] = [entry]
      expect(() => parseProject(JSON.stringify(doc))).toThrow(/junction/)
    }
  }
})

test('Junction anchor diffs distinguish retargeting and movement without reporting state renames', () => {
  const initial = project([{ ...manual, anchor }])
  initial.states[0].incomingJunctions = [{ ...manual, anchor: { ...anchor } }]
  const next = structuredClone(initial)
  next.states[0].junctions[0].anchor.id = 'n2'
  next.states[0].incomingJunctions[0].anchor.dy = -60
  expect(diffProjects(initial, next)[0].fields).toEqual([
    { label: 'Junction · Bottom 50% · Anchored to', before: 'S1 STATE_1', after: 'S2 STATE_2' },
    {
      label: 'Merge junction · Bottom 50% · Anchor',
      before: 'Center / Top · (-12.5, -35) px',
      after: 'Center / Top · (-12.5, -60) px',
    },
  ])
  const renamed = structuredClone(initial)
  renamed.states[1].name = 'READY'
  const changes = diffProjects(initial, renamed)
  expect(changes).toHaveLength(1)
  expect(changes[0].title).toBe('S1 READY')
})

test('Project imports reject ambiguous, duplicate or malformed junction preferences', () => {
  for (const list of [
    null,
    {},
    [null],
    [{}],
    [manual, { ...manual, dx: 18 }],
    [manual, { side: 'bottom', ratio: 0.5, disabled: true }],
    [{ ...manual, side: 'auto' }],
    [{ ...manual, side: 'north' }],
    [{ ...manual, ratio: -1 }],
    [{ ...manual, ratio: 1.1 }],
    [{ ...manual, ratio: '0.5' }],
    [{ ...manual, ratio: undefined }],
    [{ ...manual, dx: undefined }],
    [{ ...manual, dy: '35' }],
    [{ ...manual, dy: Infinity }],
    [{ ...manual, disabled: true }],
    [{ ...disabled, disabled: false }],
    [{ ...manual, unknown: 'field' }],
  ]) {
    expect(() => parseProject(JSON.stringify(project(list)))).toThrow(/junction/)
  }
})

test('Version diff matches junctions by state and port, including reset to automatic placement', () => {
  const initial = project([manual, disabled])
  expect(diffProjects(fixture, project([]))).toEqual([])
  expect(diffProjects(initial, project([disabled, manual]))).toEqual([])
  const next = project([{ ...manual, dy: 44 }])
  const rows = diffProjects(initial, next)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ section: 'State', title: 'S0 STATE_0', kind: 'changed' })
  expect(rows[0].fields).toEqual(
    expect.arrayContaining([
      { label: 'Junction · Bottom 50%', before: '(-12.5, 35) px', after: '(-12.5, 44) px' },
      { label: 'Junction · Right 0%', before: 'Off', after: 'Auto' },
    ]),
  )
  expect(diffProjects(fixture, next)[0].fields).toEqual([
    { label: 'Junction · Bottom 50%', before: 'Auto', after: '(-12.5, 44) px' },
  ])
})
