import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../tests/fixtures.js'
import { compareVersions } from '../src/versionDiff.js'

const copy = () => structuredClone(fixture)
function compare(a, edit) {
  const b = structuredClone(a)
  edit(b)
  const original = JSON.stringify([a, b])
  const result = compareVersions(a, b)
  assert.equal(JSON.stringify([a, b]), original)
  assert.doesNotThrow(() => JSON.stringify(result))
  for (const item of result.behavior) {
    assert.equal(item.category, 'behavior')
    assert.ok(result.all.some((other) => other.key === item.key))
  }
  return result
}

test('layout, notes, formatting, fixed scope order, confirmed One Clock and ignores stay in All changes', () => {
  const a = copy()
  a.transitions[0].label = ''
  a.texts[0].sourceIds = ['n4', 'n5']
  const { behavior, all } = compare(a, (b) => {
    Object.assign(b.states[0], { x: 120, y: 25, tint: '#909090', name: 'state', note: 'before' })
    Object.assign(b.transitions[0], {
      oneClockConfirmed: true,
      note: 'mark',
      style: 'polyline',
      bends: [{ x: 27, y: 45 }],
    })
    b.texts[0].sourceIds.reverse()
    b.states.reverse()
    b.signals.reverse()
    b.visible = []
    b.priorityMode = 'off'
    b.groups.push({ id: 'group', name: 'Added', ids: ['n1', 'n2'] })
    b.lintIgnores = [{ rule: 'ST01', fingerprint: 'a'.repeat(32) }]
  })
  assert.deepEqual(behavior, [])
  assert.ok(all.some((x) => x.id === 'e0' && x.fields.some((f) => f.after === 'One Clock')))
  assert.ok(all.some((x) => x.fields.some((f) => f.label === 'Ignored diagnostics')))
  assert.ok(all.every((x) => x.id !== 'global0'))
})

test('Block guides distinguish Auto from On and Off without changing FSM behavior', () => {
  const a = copy()
  delete a.showBlocks
  assert.deepEqual(compare(a, (b) => (b.showBlocks = false)).all, [])
  for (const [mode, before] of [
    [false, 'Off'],
    [true, 'On'],
  ]) {
    a.showBlocks = mode
    const { all, behavior } = compare(a, (b) => (b.showBlocks = 'auto'))
    assert.deepEqual(behavior, [])
    assert.deepEqual(all[0].fields, [{ label: 'Block guides', before, after: 'Auto' }])
  }
})

test('dynamic G5 tracks each target independently, even with identical following fields', () => {
  const a = copy()
  for (let i = 8; i < 16; i++) a.states.push({ ...a.states[0], id: 'n' + i, code: 'S' + i })
  a.texts[0].sourceMode = 'following'
  a.transitions = a.transitions.slice(0, -1)
  for (let i = 0; i < 4; i++) {
    a.texts.push({ ...a.texts[0], id: 'box' + i, sourceMode: undefined, sourceIds: ['n1'] })
    a.transitions.push({ id: 'common' + i, from: 'box' + i, to: 'n0', label: '' })
  }
  a.transitions.push(
    { id: 'g5', from: 'global0', to: 'n4', label: '' },
    { id: 'g6', from: 'global0', to: 'n9', label: '' },
  )
  const { behavior, all } = compare(a, (b) => b.states.splice(4, 0, b.states.splice(5, 1)[0]))
  assert.equal(behavior.length, 1)
  const [row] = behavior
  assert.equal(row.id, 'g5')
  assert.match(row.title, /^G5/)
  assert.deepEqual(row.removedSources, ['n5'])
  assert.deepEqual(row.addedSources, [])
  assert.deepEqual(row.fields[0], {
    key: 'sources',
    label: 'Effective sources',
    before: '12',
    after: '11',
    detail: 'Removed S5',
  })
  assert.ok(all.some((x) => x.id === 'g5'))
})

test('Rebinding a following rule changes its effective sources while adjusting its offset does not', () => {
  const doc = copy()
  doc.texts[0].sourceMode = 'following'
  doc.texts[0].anchor = { id: 'n5', ax: -1, ay: 0, dx: -120, dy: 0 }
  const { behavior } = compare(doc, (b) => {
    b.texts[0].anchor.id = 'n7'
  })
  assert.equal(behavior.length, 1)
  assert.equal(behavior[0].id, 'e10')
  assert.deepEqual(behavior[0].removedSources, ['n5', 'n6'])
  assert.equal(behavior[0].fields[0].after, '1')
  const moved = compare(doc, (b) => {
    b.texts[0].anchor.dx += 25
  })
  assert.deepEqual(moved.behavior, [])
})

test('inactive global and guard edits are silent, activation and extra guards are detected', () => {
  const a = copy()
  a.texts[0].sourceIds = []
  assert.deepEqual(
    compare(a, (b) => {
      b.texts[0].text = 'new'
      b.transitions.at(-1).label = 'extra'
    }).behavior,
    [],
  )
  const enabled = compare(a, (b) => b.texts[0].sourceIds.push('n1')).behavior
  assert.deepEqual(
    enabled.map((row) => row.id),
    ['global0', 'e10'],
  )
  assert.deepEqual(enabled[1].addedSources, ['n1'])
  a.texts[0].sourceIds = ['n1']
  const changed = compare(a, (b) => {
    b.texts[0].text = 'error'
    b.transitions.at(-1).label = 'abort'
  }).behavior
  assert.deepEqual(
    changed.map((row) => row.fields[0].after),
    ['error', 'abort'],
  )
  const legacy = copy()
  const rows = compare(legacy, (b) => b.states.push({ ...b.states[0], id: 'inserted', code: 'S8' })).behavior
  assert.deepEqual(rows.find((x) => x.id === 'e10').addedSources, ['inserted'])
})

test('compare effective expressions lexically, keep original spellings and distinguish literals', () => {
  const a = copy()
  const edge = a.transitions[0]
  edge.rtlCondition = 'flag && name == "a // b"'
  const transition = (rtlCondition) =>
    compare(a, (b) => Object.assign(b.transitions[0], { label: 'changed', rtlCondition })).behavior
  assert.deepEqual(transition(' flag /* note */ &&\n name=="a // b" // tail'), [])
  const [row] = transition('flag && name=="a //b"')
  assert.equal(row.fields[0].before, edge.rtlCondition)
  assert.match(row.fields[0].detail, /review/)
  edge.rtlCondition = 'a && b'
  assert.equal(transition('a & & b').length, 1)
  edge.rtlCondition = String.raw`\escaped.foo == 8'hc0`
  assert.equal(transition(String.raw`\escaped.foo == 8'hc1`).length, 1)
})

test('P and G order compare surviving applicable rules, ignoring insertions and disjoint scopes', () => {
  const a = copy()
  const add = { id: 'new', from: 'n3', to: 'n7', label: 'abort' }
  const inserted = compare(a, (b) => b.transitions.unshift(add)).behavior
  assert.deepEqual(
    inserted.map((x) => x.id),
    ['new'],
  )
  const swapped = compare(a, (b) => b.transitions.splice(3, 2, ...b.transitions.slice(3, 5).reverse())).behavior
  assert.deepEqual(
    swapped.map((x) => x.affectedSources),
    [['n3'], ['n3']],
  )
  a.texts[0].sourceIds = ['n1', 'n2']
  a.texts.push({ ...a.texts[0], id: 'g2', sourceIds: ['n3', 'n4'] })
  a.transitions.push({ ...a.transitions.at(-1), id: 'second', from: 'g2' })
  const swap = () => compare(a, (b) => b.transitions.unshift(b.transitions.pop())).behavior
  assert.deepEqual(swap(), [])
  a.texts[1].sourceIds.push('n2')
  assert.deepEqual(
    swap().map((x) => x.affectedSources),
    [['n2'], ['n2']],
  )
})

test('same-name replacement, initial state, transition endpoints and reset are ID-based', () => {
  const a = copy()
  a.texts[0].text = "i_rstn_sync == 1'b0"
  a.transitions.at(-1).to = a.initial
  const initial = compare(a, (b) => (b.initial = 'n1')).behavior
  assert.equal(initial[0].beforeStateId, 'n0')
  assert.equal(initial[0].afterStateId, 'n1')
  assert.ok(initial.some((x) => x.fields.some((f) => f.key === 'reset')))
  const rows = compare(a, (b) => {
    b.states[2].id = 'new'
    b.transitions[1].to = 'new'
    b.transitions[2].from = 'new'
  }).behavior
  assert.deepEqual(
    rows.filter((x) => x.type === 'state').map((x) => [x.beforeId, x.afterId]),
    [
      [null, 'new'],
      ['n2', null],
    ],
  )
  assert.ok(rows.some((x) => x.id === 'e1' && x.fields[0].key === 'to'))
  assert.ok(rows.some((x) => x.id === 'e2' && x.fields[0].key === 'from'))
})

test('encoding compares precise values and width, ignoring mode aliases and inactive drafts', () => {
  const a = copy()
  delete a.encoding
  const customByStateId = Object.fromEntries(a.states.map((s, i) => [s.id, String(i)]))
  const same = compare(a, (b) => (b.encoding = { mode: 'custom', width: 3, customByStateId }))
  assert.deepEqual(same.behavior, [])
  assert.ok(same.all.length)
  const high = (2n ** 110n + 1n).toString()
  const encoding = { mode: 'custom', width: 111, customByStateId: { ...customByStateId, n5: high } }
  const rows = compare(a, (b) => (b.encoding = encoding)).behavior
  assert.deepEqual(
    rows.map((x) => x.section),
    ['Encoding', 'Encoding'],
  )
  assert.equal(rows[0].fields[0].after, '111')
  assert.equal(rows[1].fields[0].after, "111'h" + BigInt(high).toString(16).toUpperCase())
  assert.deepEqual(compare(a, (b) => (b.encoding = { ...encoding, mode: 'binary' })).behavior, [])
  assert.equal(compare(a, (b) => (b.states[0].code = 'S00')).behavior.length, 0)
  assert.equal(compare(a, (b) => (b.states[0].code = 'S12')).behavior.length, 2)
})

test('hidden outputs and defaults compare by signal ID, descriptions and colors excluded', () => {
  const a = copy()
  delete a.states[2].values.sig_2
  const rows = compare(a, (b) => {
    b.signals[2].defaultValue = '9'
    b.signals[0].description = 'renamed'
    b.signals[0].color = '#98af9f'
    b.signals.reverse()
  }).behavior
  assert.deepEqual(
    rows.map((x) => [x.id, x.signalIds, x.fields[0].before, x.fields[0].after]),
    [
      ['n2', ['sig_2'], '0', '9'],
      ['sig_2', ['sig_2'], '0', '9'],
    ],
  )
  const iface = compare(a, (b) => {
    b.signals[1].width = 7
    b.signals[2].name = 'data'
    b.signals[3].id = 'another'
  }).behavior
  assert.deepEqual(
    iface.map((x) => [x.id, x.kind]),
    [
      ['sig_1', 'changed'],
      ['sig_2', 'changed'],
      ['another', 'added'],
      ['sig_3', 'removed'],
    ],
  )
})

test('a G target need not be a different source set, and P2 can move relative to a surviving rule', () => {
  const a = copy()
  a.texts[0].sourceIds = ['n7']
  const changed = compare(a, (b) => (b.transitions.at(-1).to = 'n6'))
  assert.deepEqual(
    changed.behavior.map((x) => [x.id, x.beforeTargetId, x.afterTargetId]),
    [['e10', 'n7', 'n6']],
  )
  assert.equal(changed.behavior[0].fields.length, 1)
  a.transitions.splice(5, 0, { id: 'p3', from: 'n3', to: 'n0', label: 'clear' })
  const reverse = compare(a, (b) => b.transitions.splice(3, 3, ...b.transitions.slice(3, 6).reverse())).behavior
  assert.equal(reverse.length, 3)
  assert.ok(reverse.every((row) => row.fields[0].before !== row.fields[0].after))
})
