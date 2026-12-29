import assert from 'node:assert/strict'
import test from 'node:test'
import { blank } from '../src/model.js'
import { binaryValue, outputAction, outputActions } from '../src/outputAction.js'

function sequence(values, reset = '0') {
  const states = values.map((value, i) => ({ id: 's' + i, values: { q: value } }))
  return {
    ...blank(),
    initial: states[0].id,
    states,
    signals: [{ id: 'q', width: 1, defaultValue: reset }],
    transitions: states.slice(1).map(({ id }, i) => edge('s' + i, id)),
  }
}
const edge = (from, to) => ({ from, to, label: 'go' })
const actions = (doc) => doc.states.map((state) => outputAction(doc, state, doc.signals[0]))

test('Actions use incoming edges, not list order. A return edge also contributes to the initial state', () => {
  const doc = sequence(['0', '0', '1', '1'])
  const original = structuredClone(doc)
  assert.deepEqual(actions(doc), ['keep', 'keep', 'set', 'keep'])
  assert.deepEqual(actions({ ...doc, states: doc.states.toReversed() }), ['keep', 'set', 'keep', 'keep'])
  const loop = { ...doc, transitions: [...doc.transitions, edge('s3', 's0')] }
  assert.deepEqual(actions(loop), ['set', 'keep', 'set', 'keep'])
  assert.deepEqual(actions({ ...doc, signals: [{ ...doc.signals[0], defaultValue: '1' }] }), [
    'set',
    'keep',
    'set',
    'keep',
  ])
  assert.deepEqual(doc, original)
})

test('Hold, empty values and feedback carry alternatives to a merge, even across several cycles', () => {
  const doc = sequence(['1', 'Hold', '', '1', '0'])
  doc.transitions.push(edge('s2', 's1'), edge('s3', 's3'))
  assert.deepEqual(actions(doc), ['set', '', '', 'keep', 'set'])
  const loop = { ...doc, transitions: [...doc.transitions, edge('s4', 's2')] }
  assert.deepEqual(actions(loop), ['set', '', '', 'set', 'set'])
  const detached = sequence(['0', '1', '1', '0'])
  detached.transitions = [edge('s1', 's2'), edge('s2', 's1'), edge('s3', 's3')]
  assert.deepEqual(actions(detached), ['keep', 'set', 'set', 'set'])
})

test('A shared condition contributes only its actual sources, including the dynamic following scope', () => {
  const doc = sequence(['0', '0', '0', '1'])
  doc.transitions.push(edge('g', 's1'))
  const global = { id: 'g', role: 'global', text: 'fault' }
  const scope = (props) => ({ ...doc, texts: [{ ...global, ...props }] })
  assert.equal(actions(scope({ sourceIds: ['s0', 's2'] }))[1], 'keep')
  assert.equal(actions(scope({ sourceIds: ['s2', 's3'] }))[1], 'set')
  assert.equal(actions(scope({}))[1], 'set')
  const following = scope({ sourceMode: 'following' })
  assert.equal(actions(following)[1], 'set')
  const moved = { ...following, states: [doc.states[3], ...doc.states.slice(0, 3)] }
  assert.equal(actions(moved)[2], 'keep')
})

test('An anchored following source can change a destination output from keep to set', () => {
  const doc = sequence(['0', '0', '1', '0'])
  doc.transitions.push(edge('g', 's1'))
  const at = (id) => ({
    ...doc,
    texts: [{ id: 'g', role: 'global', text: 'fault', sourceMode: 'following', anchor: { id } }],
  })
  assert.equal(actions(at('s3'))[1], 'keep')
  assert.equal(actions(at('s2'))[1], 'set')
})

test('Counter actions, expressions and user branches cannot justify removing assignments', () => {
  for (const value of ['X', 'Z', 'Complex Behav', 'enable && ready', '2', 'invalid value']) {
    const doc = sequence([value, '0', '0'])
    doc.signals.push({ ...doc.signals[0], id: 'count', kind: 'counter' })
    for (const state of doc.states) state.values.count = '0'
    assert.deepEqual(actions(doc), ['', 'set', 'keep'])
    assert.equal(outputAction(doc, doc.states[2], doc.signals[1]), '')
  }
  assert.deepEqual(actions(sequence(['Hold', '0'], 'reset_value')), ['', 'set'])
})

test('Equivalent HDL constants agree, while vector fills, other numbers and truncation stay distinct', () => {
  assert.equal(binaryValue("'1", 1), 1)
  assert.equal(binaryValue("'1", 8), undefined)
  assert.equal(binaryValue("1'b10"), undefined)
  assert.equal(binaryValue("8'h02", 8), undefined)
  const doc = sequence(["1'b0", "'0", "8'h01", ' 1 ', "8'd1", "1'b0"])
  doc.signals[0].width = 8
  assert.deepEqual(actions(doc), ['keep', 'keep', 'set', 'keep', 'keep', 'set'])
})

test('All three-state graphs preserve the requested output on every reachable cycle', () => {
  // Independent oracle enumerating actual (state, register) pairs for both
  // reset levels, all 27 output tables and every subset of six directed edges.
  const links = [
    [0, 1],
    [0, 2],
    [1, 0],
    [1, 2],
    [2, 0],
    [2, 1],
  ]
  for (let edges = 0; edges < 64; edges++) {
    const selected = links.filter((_, i) => edges & (1 << i))
    for (let table = 0; table < 27; table++) {
      const values = [1, 3, 9].map((div) => ['0', '1', 'Hold'][Math.floor(table / div) % 3])
      for (const reset of ['0', '1']) {
        const doc = sequence(values, reset)
        doc.transitions = selected.map(([i, j]) => edge('s' + i, 's' + j))
        const action = outputActions(doc)
        const seen = new Set()
        const todo = [[0, reset]]
        while (todo.length) {
          const [i, input] = todo.pop()
          if (seen.has(i + input)) continue
          seen.add(i + input)
          const requested = values[i] === 'Hold' ? input : values[i]
          const after = action(doc.states[i], doc.signals[0]) === 'set' ? values[i] : input
          assert.equal(after, requested)
          for (const [from, to] of selected) if (i === from) todo.push([to, requested])
        }
      }
    }
  }
})
