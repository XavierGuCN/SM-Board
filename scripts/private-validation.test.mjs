import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { join } from 'node:path'
import { validatePrivateBundle } from '../cloudflare/privateValidation.mjs'
import { blank } from '../src/model.js'
import { parseProject } from '../src/files.js'
import { HISTORY_FORMAT, readProjectFile } from '../src/versionStore.js'
import { fixture } from '../tests/fixtures.js'

function history() {
  return {
    format: HISTORY_FORMAT,
    project: blank('Draft · 草稿'),
    versions: [
      { name: 'V01', time: 100, starred: true, doc: { ...structuredClone(fixture), name: '激活的副本' } },
      { name: 'V02 · Later', time: 100, starred: false, doc: blank('Not active') },
    ],
    active: 1,
    counter: 8,
  }
}

const validate = (bundle) => validatePrivateBundle(JSON.stringify(bundle))

test('canonical private backup preserves draft, active tab, equal timestamps, stars and version counter', async () => {
  const bundle = history()
  const { json, name } = validate(bundle)
  assert.equal(name, '激活的副本')
  const stored = JSON.parse(json)
  assert.deepEqual(stored, {
    ...bundle,
    project: parseProject(JSON.stringify(bundle.project)),
    versions: bundle.versions.map((v) => ({ ...v, doc: parseProject(JSON.stringify(v.doc)) })),
  })
  assert.equal(validatePrivateBundle(json).json, json)
  const uploaded = new File([json], 'history.json')
  const { next, versions } = await readProjectFile(uploaded)
  assert.equal(next.name, bundle.project.name)
  assert.equal(versions.at(-1).counter, 8)
  assert.equal(versions[0].starred, true)
  assert.equal(versions[0].doc.name, name)
  assert.ok(versions.every((v) => v.doc.projectId === next.projectId))
  assert.notEqual(next.projectId, (await readProjectFile(uploaded)).next.projectId)
})

test('a draft with all versions deleted keeps its numbering high-water mark', () => {
  const bundle = { ...history(), active: 0, versions: [] }
  const { json, name } = validate(bundle)
  assert.equal(name, bundle.project.name)
  assert.equal(JSON.parse(json).counter, 8)
})

test('private uploads reject unrelated browser data and broken references in every version', () => {
  for (const mutate of [
    (b) => (b.token = 'local'),
    (b) => (b.project.projectId = 'local'),
    (b) => (b.project._fileToken = 'browser-file'),
    (b) => (b.versions[0]._cloud = { sync: true }),
    (b) => (b.versions[1].doc.projectId = 'leaked'),
    (b) => (b.versions[1].doc.managementToken = 'secret'),
    (b) => (b.versions[0].doc.transitions[0].to = 'unknown'),
    (b) => (b.versions[0].doc.states[0].note = '<script>upload()</script>'),
  ]) {
    const bundle = history()
    mutate(bundle)
    assert.throws(() => validate(bundle))
  }
})

test('unrecognized backup formats and invalid version metadata are rejected', () => {
  for (const mutate of [
    (b) => (b.format = 'v2'),
    (b) => (b.active = 3),
    (b) => (b.active = 0.5),
    (b) => (b.versions[0].starred = 'yes'),
    (b) => (b.versions[0].time = -1),
    (b) => (b.versions[0].name = '\n'),
    (b) => (b.versions[0].name = 'V100'),
    (b) => (b.counter = 0),
    (b) => (b.counter = Number.MAX_SAFE_INTEGER),
    (b) => {
      b.counter = 1025
      b.versions = new Array(1025).fill(b.versions[0])
    },
  ]) {
    const bundle = history()
    mutate(bundle)
    assert.throws(() => validate(bundle))
  }
})

test('private size check considers the aggregate UTF-8 byte count', () => {
  const bundle = history()
  bundle.project.large = '测'.repeat(3 * 1024 * 1024)
  assert.throws(() => validate(bundle), /exceeds 8 MB/)
})

if (process.env.SM_BOARD_FIXTURE_DIR) {
  test('A and B can be restored as independent versions of one private history', async () => {
    const bundle = history()
    for (const [index, name] of ['A.json', 'B.json'].entries()) {
      const doc = parseProject(await readFile(join(process.env.SM_BOARD_FIXTURE_DIR, name), 'utf8'))
      delete doc.projectId
      bundle.versions[index].doc = doc
    }
    const { json } = validate(bundle)
    assert.ok(isDeepStrictEqual(JSON.parse(json).versions, bundle.versions), 'Snapshot mismatch')
  })
}
