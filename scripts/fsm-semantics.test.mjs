import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../tests/fixtures.js'
import { blank } from '../src/model.js'
import { parseProject } from '../src/files.js'
import { semanticRules, normalizeCondition } from '../src/fsmSemantics.js'
import { resolveEncoding } from '../src/stateEncoding.js'
import { analyzeFsm } from '../src/fsmLint.js'
import { issueKey, pruneStateCodes } from '../src/lintSettings.js'
import { readProjectFile, HISTORY_FORMAT } from '../src/versionStore.js'
import { validateProject } from '../cloudflare/validate-project.mjs'
import { validatePrivateBundle } from '../cloudflare/privateValidation.mjs'

test('Effective operands retain their actual fields. Unpinned following starts at each target', () => {
  const doc = structuredClone(fixture)
  const box = doc.texts[0]
  box.sourceMode = 'following'
  box.rtlCondition = ' fault '
  doc.transitions = [
    { id: 'a', from: 'n0', to: 'n1', label: 'One Clock' },
    { id: 'b', from: box.id, to: 'n0', label: '', rtlCondition: 'ready' },
    { id: 'c', from: box.id, to: 'n6', label: 'One Clock' },
    { id: 'd', from: 'n0', to: 'n1', label: '' },
  ]
  const [g1, g2, p1, p2] = semanticRules(doc)
  assert.deepEqual(
    g1.fields.map((f) => [f.kind, f.field, f.value]),
    [
      ['text', 'rtlCondition', ' fault '],
      ['edge', 'rtlCondition', 'ready'],
    ],
  )
  assert.deepEqual(
    [...g1.sourceIds],
    doc.states.map((state) => state.id),
  )
  assert.deepEqual([...g2.sourceIds], ['n6', 'n7'])
  assert.deepEqual(g2.terms, [' fault '])
  assert.deepEqual([p1.oneClock, p1.unconfirmed, p2.oneClock, p2.unconfirmed], [true, false, true, true])
  doc.transitions[3].label = 'One Clock && active'
  assert.equal(semanticRules(doc)[3].oneClock, false)
})

test('A following rule includes the anchor itself, even when its destinations differ', () => {
  const doc = structuredClone(fixture)
  const box = doc.texts[0]
  box.sourceMode = 'following'
  box.anchor = { id: 'n5', ax: -1, ay: 0, dx: -120, dy: 0 }
  doc.transitions = [
    { id: 'a', from: box.id, to: 'n1', label: 'early' },
    { id: 'b', from: box.id, to: 'n7', label: 'late' },
  ]
  const scopes = () => semanticRules(doc).map((row) => [...row.sourceIds])
  assert.deepEqual(scopes(), [
    ['n5', 'n6', 'n7'],
    ['n5', 'n6', 'n7'],
  ])
  box.anchor = null
  assert.deepEqual(scopes(), [doc.states.slice(1).map((state) => state.id), ['n7']])
})

test('Only an equivalent G1 can be merged with hardware reset', () => {
  const doc = structuredClone(fixture)
  const box = doc.texts[0],
    edge = doc.transitions.at(-1)
  edge.to = doc.initial
  box.text = "i_rstn_sync /* comment */ ==\n 1'b0"
  assert.equal(semanticRules(doc)[0].reset, true)
  box.sourceIds = []
  assert.equal(semanticRules(doc)[0].reset, false)
  box.sourceIds = doc.states.map((s) => s.id)
  assert.equal(semanticRules(doc)[0].reset, true)
  edge.label = 'ready'
  assert.equal(semanticRules(doc)[0].reset, false)
  assert.equal(normalizeCondition('ready/*ignore*/ && next'), normalizeCondition('ready &&\n next'))
  for (const [a, b] of [
    ['a&&b', 'a & &b'],
    ['a b', 'ab'],
    ['"a b"', '"ab"'],
    ["4'd1", "8'd1"],
    ['\\a.b ', 'a.b'],
  ])
    assert.notEqual(normalizeCondition(a), normalizeCondition(b))
})

const legacy = structuredClone(fixture)
delete legacy.encoding
const design = structuredClone(fixture)
design.encoding = {
  mode: 'custom',
  width: 72,
  customByStateId: Object.fromEntries(
    design.states.map(({ id }, i) => [id, String((1n << 65n) + BigInt(i))]),
  ),
}
design.transitions[0].label = ''
const { rule, fingerprint } = analyzeFsm(design).find((x) => x.rule === 'RT06')
design.lintIgnores = [{ rule, fingerprint }]
const history = (doc) => ({
  format: HISTORY_FORMAT,
  project: legacy,
  versions: [{ name: 'V01', time: 10, starred: true, doc }],
  counter: 1,
  active: 1,
})

test('Legacy remains absent through import, history, private and public storage. Explicit settings round-trip exactly', async () => {
  assert.deepEqual(blank().encoding, { mode: 'binary' })
  assert.equal(resolveEncoding(legacy).mode, 'binary')
  const archive = JSON.stringify(history(design))
  const imported = await readProjectFile(new Blob([archive]))
  const portable = JSON.parse(validatePrivateBundle(archive).json)
  for (const next of [imported.next, portable.project, JSON.parse(validateProject(JSON.stringify(legacy)))]) {
    assert.equal(Object.hasOwn(next, 'encoding'), false)
    assert.equal(Object.hasOwn(next, 'lintIgnores'), false)
  }
  for (const next of [
    imported.versions[0].doc,
    portable.versions[0].doc,
    JSON.parse(validateProject(JSON.stringify(design))),
  ]) {
    assert.deepEqual(next.encoding, design.encoding)
    assert.deepEqual(next.lintIgnores, design.lintIgnores)
    assert.ok(analyzeFsm(next).some((i) => issueKey(i) === issueKey(design.lintIgnores[0])))
  }
})

test('Remove stale custom codes on deletion even in automatic modes without mutating snapshots', () => {
  const doc = structuredClone(design)
  doc.encoding.mode = 'one-hot'
  const next = pruneStateCodes({ ...doc, states: doc.states.slice(1) })
  assert.ok(doc.encoding.customByStateId.n0)
  assert.equal(next.encoding.customByStateId.n0, undefined)
  assert.equal(next.encoding.customByStateId.n7, doc.encoding.customByStateId.n7)
  assert.equal(pruneStateCodes(next), next)
})

test('Local, shared and private project validators all reject malformed or unknown settings', () => {
  for (const patch of [
    { encoding: null },
    { encoding: { mode: 'binary', lock: true } },
    { encoding: { mode: 'toString' } },
    { encoding: { mode: 'custom', width: 4, customByStateId: { stale: '0' } } },
    { encoding: { mode: 'custom', width: 4, customByStateId: { n1: '16' } } },
    { encoding: { mode: 'one-hot', width: 1, customByStateId: { n1: 1 } } },
    { encoding: { mode: 'binary', width: 1025, customByStateId: {} } },
    { encoding: { mode: 'custom', width: 8, customByStateId: { ['__proto__']: '0' } } },
    { lintIgnores: [{ rule: 'PR02', fingerprint: 'no' }] },
    { lintIgnores: [{ rule: 'BAD', fingerprint }] },
    { lintIgnores: [{ rule, fingerprint, other: 1 }] },
    { lintIgnores: [null] },
    {
      lintIgnores: [
        { rule, fingerprint },
        { rule, fingerprint },
      ],
    },
    { lintIgnores: Array(2049).fill({ rule, fingerprint }) },
  ]) {
    const doc = { ...design, ...patch },
      raw = JSON.stringify(doc)
    assert.throws(() => parseProject(raw))
    assert.throws(() => validateProject(raw))
    assert.throws(() => validatePrivateBundle(JSON.stringify(history(doc))))
  }
})

test('Gray codes and dormant Custom values survive JSON, share and private history validation', async () => {
  const doc = structuredClone(design)
  doc.encoding.mode = 'gray'
  const data = JSON.stringify(history(doc))
  for (const roundTrip of [
    (await readProjectFile(new Blob([JSON.stringify(doc)]))).next,
    (await readProjectFile(new Blob([data]))).versions[0].doc,
    JSON.parse(validateProject(JSON.stringify(doc))),
    JSON.parse(validatePrivateBundle(data).json).versions[0].doc,
  ]) {
    assert.deepEqual(roundTrip.encoding, doc.encoding)
    assert.deepEqual(resolveEncoding(roundTrip), resolveEncoding(doc))
    assert.equal(
      analyzeFsm(roundTrip).some((issue) => issue.rule.startsWith('EN')),
      false,
    )
  }
})
