import assert from 'node:assert/strict'
import test from 'node:test'
import { validatePrivateBundle } from '../cloudflare/privateValidation.mjs'
import { blank } from '../src/model.js'
import {
  HISTORY_FORMAT,
  orderedTabs,
  readFirstCanvas,
  readProjectFile,
  versionNumber,
} from '../src/versionStore.js'
import { fixture } from '../tests/fixtures.js'

const firstCanvas = { name: '初始状态 ⚡', starred: true }
const load = (data) => readProjectFile(new Blob([JSON.stringify(data)]))
const cloud = (data) => JSON.parse(validatePrivateBundle(JSON.stringify(data)).json)
const project = () => ({
  format: HISTORY_FORMAT,
  project: blank('Controller'),
  active: 0,
  versions: [],
  counter: 9,
})

test('Old files, a renamed canvas and no canvas are distinct across import and cloud validation', async () => {
  for (const canvas of [undefined, null, firstCanvas]) {
    const file = await load({ ...blank('Controller'), canvas })
    assert.deepEqual(file.firstCanvas, canvas)
    assert.equal(file.next.name, 'Controller')
    assert.ok(!Object.hasOwn(file.next, 'canvas'))
    const archive = cloud({ ...project(), firstCanvas: canvas })
    assert.deepEqual(archive.firstCanvas, canvas)
    const backup = await load(archive)
    assert.deepEqual(backup.firstCanvas, canvas)
    assert.equal(backup.active, 0)
    assert.equal(backup.counter, 9)
    assert.deepEqual(backup.versions, [])
  }
})

test('New canvases use 80 px while imports and deleted-canvas archives retain their spacing', async () => {
  assert.equal(blank().verticalGap, 80)
  for (const verticalGap of [undefined, 0, 70, 80, 116]) {
    const file = await load({ ...blank(), verticalGap })
    assert.equal(file.next.verticalGap, verticalGap ?? 70)
  }
  for (const verticalGap of [70, 80]) {
    const data = { ...project(), project: { ...blank(), verticalGap }, firstCanvas: null }
    const archive = cloud(data)
    assert.equal((await load(archive)).firstCanvas, null)
  }
  const invalid = { ...project(), project: { ...blank(), verticalGap: 123 }, firstCanvas: null }
  assert.throws(() => cloud(invalid))
  await assert.rejects(load(invalid))
})

test('Block guides default off and retain each canvas mode across cloud backups and local imports', async () => {
  assert.equal(blank().showBlocks, false)
  const versions = [undefined, false, true, 'auto'].map((showBlocks, i) => ({
    name: 'Canvas ' + i,
    time: i,
    starred: false,
    doc: { ...blank(), showBlocks },
  }))
  for (const showBlocks of [undefined, false, true]) {
    const data = { ...project(), project: { ...blank(), showBlocks }, firstCanvas: null, active: 4, versions }
    for (const source of [data, cloud(data)]) {
      const loaded = await load(source)
      assert.deepEqual(
        loaded.versions.map((v) => v.doc.showBlocks),
        [false, false, true, 'auto'],
      )
    }
  }
  versions[0].doc.showBlocks = 'sometimes'
  const invalid = { ...project(), versions }
  assert.throws(() => cloud(invalid))
  await assert.rejects(load(invalid))
})

test('Removing the first canvas keeps the selected version, old counters and independent IDs', async () => {
  const versions = [
    { name: 'V01', time: 1, starred: false, doc: blank('Older') },
    { name: 'V07', time: 2, starred: true, doc: fixture },
  ]
  const archive = cloud({ ...project(), versions, firstCanvas: null, active: 2 })
  const imported = await load(archive)
  assert.equal(imported.firstCanvas, null)
  assert.equal(imported.active, 2)
  assert.equal(imported.counter, 9)
  assert.equal(imported.next.states.length, 0)
  assert.equal(imported.versions[1].doc.states.length, fixture.states.length)
  assert.equal(imported.versions[1].starred, true)
  assert.ok(imported.versions.every((v) => v.doc.projectId === imported.next.projectId))
  assert.notEqual((await load(archive)).next.projectId, imported.next.projectId)
  const legacy = await load({ format: HISTORY_FORMAT, project: fixture, versions })
  assert.equal(legacy.active, 0)
  assert.equal(legacy.firstCanvas, undefined)
  assert.equal(legacy.counter, 7)
})

test('A missing canvas cannot hide a design or be active when a version survives', async () => {
  const gone = { ...project(), firstCanvas: null }
  for (const data of [
    { ...gone, project: fixture },
    { ...gone, project: { ...blank(), signals: fixture.signals } },
    { ...gone, versions: [{ name: 'Kept', time: 3, starred: false, doc: fixture }] },
    { ...gone, active: 1 },
    { ...gone, active: -1 },
    { ...gone, active: null },
  ]) {
    assert.throws(() => cloud(data))
    await assert.rejects(load(data))
  }
  await assert.rejects(load({ ...fixture, canvas: null }))
})

test('First canvas metadata accepts only a bounded single-line name and star flag', async () => {
  for (const invalid of [
    1,
    [],
    { name: 'Missing star' },
    { ...firstCanvas, starred: 'yes' },
    { ...firstCanvas, owner: 'unrelated' },
    ...['  ', 'two\nlines', 'x'.repeat(129), '\ud800'].map((name) => ({ ...firstCanvas, name })),
  ]) {
    assert.throws(() => readFirstCanvas(invalid))
    assert.throws(() => cloud({ ...project(), firstCanvas: invalid }))
    await assert.rejects(load({ ...blank(), canvas: invalid }))
    await assert.rejects(load({ ...project(), firstCanvas: invalid }))
  }
})

test('Tab order is separate from history and only rearranges surviving canvases', () => {
  const entries = [81, 70, 55, 48].map((id) => ({ id, name: String(id) }))
  const ids = (tabs) => tabs.map((t) => t.id)
  const initial = orderedTabs(entries)
  assert.deepEqual(ids(initial), [81, 70, 55, 48, 0])
  assert.equal(initial.at(-1).name, 'Working draft')
  const order = [48, 0, 12, 55]
  const arranged = orderedTabs(entries, firstCanvas, order)
  assert.deepEqual(ids(arranged), [81, 70, 48, 0, 55])
  assert.deepEqual(arranged[3], { id: 0, ...firstCanvas })
  assert.deepEqual(ids(orderedTabs(entries, null, order)), [81, 70, 48, 55])
  assert.deepEqual(orderedTabs([], null, order), [])
  assert.deepEqual(ids(orderedTabs([], firstCanvas, order)), [0])
  assert.deepEqual(ids(entries), [81, 70, 55, 48])
  assert.deepEqual(order, [48, 0, 12, 55])
})

const rows = [
  { name: 'V02', starred: true, time: 1, doc: blank('First saved') },
  { name: 'V03', starred: false, time: 2, doc: blank('Latest') },
]

test('Local and cloud archives keep a manual order and active canvas without reordering versions', async () => {
  for (const first of [undefined, null, firstCanvas]) {
    const tabOrder = first === null ? [1, 2] : [1, 0, 2]
    const data = { ...project(), firstCanvas: first, versions: rows, active: 2, tabOrder }
    const archive = cloud(data)
    assert.deepEqual(archive.tabOrder, tabOrder)
    const imported = await load(archive)
    assert.deepEqual(imported.tabOrder, tabOrder)
    assert.equal(imported.versions[imported.active - 1].doc.name, 'Latest')
    assert.deepEqual(
      imported.versions.map((v) => v.name),
      ['V02', 'V03'],
    )
  }
  assert.deepEqual(cloud({ ...project(), firstCanvas: null, tabOrder: [] }).tabOrder, [])
  assert.deepEqual(cloud({ ...project(), tabOrder: [0] }).tabOrder, [0])
  assert.equal((await load(project())).tabOrder, undefined)
})

test('A supplied order must address each available tab exactly once', async () => {
  for (const [first, tabOrder] of [
    [undefined, [1, 2]],
    [firstCanvas, [2, 1, 0, 3]],
    [firstCanvas, [2, 2, 0]],
    [firstCanvas, [55, 81, 0]],
    [firstCanvas, [0, -1, 2]],
    [firstCanvas, [0, 1, 1.5]],
    [firstCanvas, [0, 1, '2']],
    [firstCanvas, [0, 1, null]],
    [firstCanvas, null],
    [null, [0, 1]],
    [null, { 1: 1, 2: 2 }],
  ]) {
    const data = { ...project(), versions: rows, active: 1, firstCanvas: first, tabOrder }
    assert.throws(() => cloud(data), /canvas order/)
    await assert.rejects(load(data), /canvas order/)
  }
  assert.throws(() => cloud({ ...project(), tabOrder: [0], unrelated: true }))
})

test('The original canvas can raise but never lower the next version number on import', async () => {
  for (const [name, n] of [
    ['V01', 1],
    ['v12 2027-01-03', 12],
    ['V4b', 0],
    ['other', 0],
  ]) {
    assert.equal(versionNumber(name), n)
    const loaded = await load({ ...project(), firstCanvas: { name, starred: false } })
    assert.equal(loaded.counter, Math.max(9, n))
  }
})
