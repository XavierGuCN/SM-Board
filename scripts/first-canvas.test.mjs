import assert from 'node:assert/strict'
import test from 'node:test'
import { validatePrivateBundle } from '../cloudflare/privateValidation.mjs'
import { blank } from '../src/model.js'
import { HISTORY_FORMAT, readFirstCanvas, readProjectFile } from '../src/versionStore.js'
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
