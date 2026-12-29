import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../tests/fixtures.js'
import { parseProject } from '../src/files.js'
import { makeState } from '../src/model.js'
import { validateProject } from '../cloudflare/validate-project.mjs'
import { validatePrivateBundle } from '../cloudflare/privateValidation.mjs'
import { analyzeFsm } from '../src/fsmLint.js'
import { compareVersions } from '../src/versionDiff.js'
import { generateFsmCode } from '../src/fsmCode.js'
import { setOutputValue, setOutputNote, removeOutput, presetOptions } from '../src/outputBehavior.js'

function design() {
  const doc = structuredClone(fixture)
  Object.assign(doc.signals[0], {
    kind: 'counter',
    name: 'watchdogtimer',
    width: 16,
    defaultValue: '3',
    resetCondition: 'restart &&\n enable',
  })
  doc.states[0].values.sig_0 = 'Increment'
  doc.states[1].values.sig_0 = 'Reset'
  doc.states[2].values.sig_0 = 'Complex Behav'
  doc.states[2].outputNotes = { sig_0: '等待采样\nCapture & reload' }
  doc.states[3].values.sig_0 = ''
  doc.states[4].values.sig_0 = 'Unused'
  return doc
}

test('New states hold shared counters, legacy outputs keep their defaults, empty values round trip', () => {
  const doc = design()
  const fresh = makeState(doc, { x: 0, y: 0 })
  assert.equal(fresh.values.sig_0, 'Hold')
  assert.equal(fresh.values.sig_1, '0')
  delete doc.states[4].values.sig_0
  const restored = parseProject(JSON.stringify(doc))
  assert.equal(restored.states[4].values.sig_0, 'Hold')
  assert.equal(restored.states[3].values.sig_0, '')
  assert.deepEqual(
    presetOptions(restored.signals[0]).map((x) => x.value),
    ['Increment', 'Reset', 'Hold', 'Unused', 'Complex Behav'],
  )
  assert.deepEqual(
    presetOptions(restored.signals[1]).map((x) => x.value),
    ['0', '1', 'Hold', 'Complex Behav'],
  )
  assert.equal(parseProject(JSON.stringify(fixture)).signals[0].kind, undefined)
})
test('Unused counters retain their reset rules without a state assignment or placeholder', () => {
  const doc = design()
  const counter = doc.signals[0]
  doc.signals = [counter]
  doc.states = doc.states.map((s) => setOutputValue(s, counter.id, 'Unused'))
  const { parts, diagnostics } = generateFsmCode(doc)
  assert.match(parts[3], /else if \(restart && enable\)/)
  assert.equal(parts[3].match(/watchdogtimer <= 16'd3;/g).length, 2)
  assert.match(parts[3], /watchdogtimer <= watchdogtimer;/)
  assert.doesNotMatch(parts[3], /Unused|TODO|cur_state/)
  assert.ok(!diagnostics.some((d) => d.target?.signalId === counter.id))
  assert.ok(!analyzeFsm(doc).some((i) => i.targets.some((t) => t.signalId === counter.id)))

  counter.kind = 'output'
  delete counter.resetCondition
  // Existing ordinary outputs may use this valid identifier as a hand-written expression.
  assert.match(generateFsmCode(doc).parts[3], /watchdogtimer <= Unused;/)
})
test('X and Z still round trip in free-form output values and reset values', () => {
  const doc = design()
  doc.signals[1].defaultValue = 'X'
  doc.states[0].values.sig_1 = 'Z'
  doc.states[1].values.sig_1 = 'X'
  const copy = parseProject(JSON.stringify(doc))
  assert.equal(copy.signals[1].defaultValue, 'X')
  assert.deepEqual(
    copy.states.slice(0, 2).map((s) => s.values.sig_1),
    ['Z', 'X'],
  )
})
test('Counter definitions and notes survive public shares and all canvases of private projects', () => {
  const doc = design()
  const shared = JSON.parse(validateProject(JSON.stringify(doc)))
  const bundle = JSON.parse(
    validatePrivateBundle(
      JSON.stringify({
        format: 'StateFlow.history.v1',
        project: doc,
        versions: [{ name: 'V01', time: 100, starred: false, doc }],
        active: 1,
        counter: 1,
      }),
    ).json,
  )
  const expected = generateFsmCode(doc).code
  for (const copy of [shared, bundle.project, bundle.versions[0].doc]) {
    assert.equal(copy.signals[0].kind, 'counter')
    assert.equal(copy.signals[0].resetCondition, doc.signals[0].resetCondition)
    assert.deepEqual(copy.states[2].outputNotes, doc.states[2].outputNotes)
    assert.equal(copy.states[4].values.sig_0, 'Unused')
    assert.equal(generateFsmCode(copy).code, expected)
  }
})
test('Imports and shares reject invalid signal types, reset conditions and dangling behavior notes', () => {
  for (const mutate of [
    (doc) => (doc.signals[0].kind = 'unknown'),
    (doc) => (doc.signals[1].resetCondition = 'unrelated'),
    (doc) => (doc.signals[0].resetCondition = 'x'.repeat(4097)),
    (doc) => (doc.states[2].outputNotes.sig_0 = 'x'.repeat(4097)),
    (doc) => (doc.states[2].outputNotes.sig_0 = { data: 'unknown' }),
    (doc) => (doc.states[2].outputNotes.unknown = 'missing'),
    (doc) => (doc.states[2].outputNotes.sig_1 = 'not complex'),
  ]) {
    const doc = design()
    mutate(doc)
    const raw = JSON.stringify(doc)
    assert.throws(() => parseProject(raw))
    assert.throws(() => validateProject(raw))
  }
})
test('Notes stay on their own cell and disappear when its signal or behavior is removed', () => {
  const s = design().states[2]
  const both = setOutputNote(setOutputValue(s, 'sig_1', 'Complex Behav'), 'sig_1', 'Second note')
  const updated = setOutputValue(both, 'sig_0', 'Reset')
  assert.deepEqual(updated.outputNotes, { sig_1: 'Second note' })
  const removed = removeOutput(updated, 'sig_1')
  assert.ok(!('outputNotes' in removed))
  assert.ok(!('sig_1' in removed.values))
  assert.ok(both.outputNotes.sig_0)
})
test('Diff notices reset and behavior edits. Lint targets the actual reset expression', () => {
  const doc = design()
  const next = structuredClone(doc)
  next.signals[0].resetCondition = 'restart &&'
  next.states[2].outputNotes.sig_0 = 'Changed'
  const diff = compareVersions(doc, next)
  for (const list of [diff.all, diff.behavior]) {
    assert.ok(list.some((x) => x.type === 'signal' && x.fields.some((f) => f.label === 'Reset condition')))
    assert.ok(list.some((x) => x.type === 'output' && x.signalIds.includes('sig_0')))
  }
  assert.ok(
    analyzeFsm(next).some(
      (i) => i.rule === 'RT01' && i.location?.field === 'resetCondition' && i.targets[0].id === 'sig_0',
    ),
  )
  next.signals[0].defaultValue = '65536'
  assert.ok(analyzeFsm(next).some((i) => i.rule === 'RT05' && i.targets[0].id === 'sig_0'))
})
