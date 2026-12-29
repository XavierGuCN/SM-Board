import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyzeFsm } from '../src/fsmLint.js'
import { checkCondition } from '../src/fsmDiagnostics.js'
import { comparePriorities, predicate } from '../src/fsmPredicates.js'

function design(n = 3) {
  return {
    states: Array.from({ length: n }, (_, i) => ({
      id: 's' + i,
      code: 'S' + i,
      name: 'STATE_' + i,
      values: {},
    })),
    signals: [],
    initial: n ? 's0' : '',
    texts: [],
    transitions: [],
  }
}
const edge = (id, from, to, label = 'One Clock') => ({ id, from, to, label })
const signal = (name, width = 8) => ({ id: name, name, width, defaultValue: '0' })
const select = (doc, rule, before) => analyzeFsm(doc, before).filter((item) => item.rule === rule)
const ids = (issue) => issue.targets.map((t) => t.id)
const codes = (doc) => analyzeFsm(doc).map((item) => item.rule)

test('empty and single-state designs start clean, real initial ID controls reachability', () => {
  assert.deepEqual(analyzeFsm(design(0)), [])
  assert.deepEqual(analyzeFsm(design(1)), [])
  const doc = design()
  doc.transitions = [edge('a', 's2', 's1'), edge('b', 's0', 's1')]
  doc.initial = 's2'
  assert.deepEqual(ids(select(doc, 'ST05')[0]), ['s0'])
  assert.deepEqual(ids(select(doc, 'ST07')[0]), ['s1'])
  doc.initial = 'missing'
  assert.deepEqual(codes(doc), ['ST01'])
  doc.initial = 's0'
  doc.states.push({ ...doc.states[0] })
  assert.deepEqual(codes(doc).sort(), ['ST01', 'ST02'])
})

test('ST02/ST03 group exact codes and trimmed names, keep distinct S01/S1 encoding conflicts separate', () => {
  const doc = design(4)
  doc.states.forEach((s, i) => (s.name = [' DUP', 'DUP ', 'DUP', 'dup'][i]))
  doc.states[0].code = 'S1'
  const duplicates = select(doc, 'ST03')
  assert.equal(duplicates.length, 1)
  assert.equal(duplicates[0].severity, 'error')
  assert.deepEqual(ids(duplicates[0]), ['s0', 's1', 's2'])
  assert.equal(select(doc, 'RT04').length, 0)
  assert.equal(select(doc, 'ST02').length, 1)
  assert.equal(select(doc, 'EN02').length, 0)
  doc.states[0].code = 'S01'
  assert.equal(select(doc, 'ST02').length, 0)
  const item = select(doc, 'EN02')[0]
  assert.equal(item.severity, 'error')
  assert.deepEqual(item.targets, [
    { kind: 'encoding', id: 's0' },
    { kind: 'encoding', id: 's1' },
  ])
  assert.match(item.message, /Binary.*1/)
})

test('ST04 rejects stale references, wrong endpoint types and distinguishes unattached GL02 boxes', () => {
  const doc = design()
  doc.texts = [
    { id: 'g', text: 'fault', sourceIds: ['gone'] },
    { id: 'h', text: 'x' },
    { id: 'n', role: 'note' },
  ]
  doc.states[0].values.orphan = '1'
  doc.transitions = [edge('a', 'g', 'gone'), edge('b', 'n', 's0'), edge('c', 's1', 'g'), edge('d', 's1', null)]
  const invalid = select(doc, 'ST04')
  assert.equal(invalid.length, 6)
  assert.ok(invalid.every((item) => item.severity === 'error'))
  assert.deepEqual(select(doc, 'GL02').map(ids), [['h']])
})

test('possible paths include unknown exits and global exits. ST06 isolated states have no ST05 or ST07', () => {
  const doc = design(4)
  doc.transitions = [edge('a', 's0', 's1'), edge('b', 's1', 's2', 'rdy'), edge('c', 's2', 's1')]
  assert.deepEqual(codes(doc), ['ST09', 'ST06'])
  assert.deepEqual(ids(select(doc, 'ST09')[0]).sort(), ['s1', 's2'])
  doc.texts = [{ id: 'g', text: 'fault', sourceIds: ['s2'] }]
  doc.transitions.push(edge('g0', 'g', 's0', ''))
  assert.equal(select(doc, 'ST09').length, 0)
  doc.texts[0].text = '`UNKNOWN_EXIT(x)'
  assert.equal(select(doc, 'ST09').length, 0)
  doc.texts[0].text = "1'b0"
  assert.equal(select(doc, 'ST09').length, 1)
  doc.texts[0].text = 'fault'
  doc.texts[0].sourceIds = []
  assert.equal(select(doc, 'ST09').length, 1)
  assert.deepEqual(select(doc, 'GL01').map((item) => item.message), ['No source states · inactive'])
})

test('ST08 lexical duplicates are redundant, not a second PR02. Whole-machine loops are not traps', () => {
  const doc = design(2)
  doc.transitions = [
    edge('a', 's0', 's1', 'ready && en'),
    edge('b', 's0', 's1', 'ready /* ok */ &&\nen'),
    edge('c', 's1', 's0'),
  ]
  assert.deepEqual(codes(doc), ['ST08'])
  assert.deepEqual(ids(select(doc, 'ST08')[0]), ['b', 'a'])
  doc.transitions[1].to = 's0'
  assert.deepEqual(codes(doc), ['PR02'])
})

test('hardware reset is separate. A hold can block a later exit without shadowing it completely', () => {
  const doc = design(6)
  doc.texts = [
    { id: 'reset', text: "i_rstn_sync == 1'b0" },
    { id: 'x', text: 'fault', sourceIds: ['s5'] },
    { id: 'g', text: 'test_mode', sourceIds: ['s4'] },
    { id: 'h', text: 'reset_en', sourceMode: 'following' },
  ]
  doc.transitions = [
    edge('r', 'reset', 's0', ''),
    edge('f', 'x', 's0', ''),
    edge('g3', 'g', 's4', ''),
    edge('g4', 'h', 's5', ''),
    edge('a', 's0', 's4'),
    edge('b', 's4', 's5'),
  ]
  assert.equal(select(doc, 'GL01').length, 0)
  assert.deepEqual(select(doc, 'GL03').map(ids), [['g3', 'g', 'b', 's4']])
  for (const rule of ['GL04', 'PR02', 'RT06']) assert.equal(select(doc, rule).length, 0)
  doc.transitions[5].label = '!test_mode'
  assert.equal(select(doc, 'GL03').length, 0)
})

test('GL04 and PR01 each report the first unconditional cause and only affected branches', () => {
  const doc = design(4)
  doc.texts = [{ id: 'g', text: "1'b1", sourceIds: ['s2'] }]
  doc.transitions = [
    edge('g1', 'g', 's1', ''),
    edge('a', 's0', 's1', ''),
    edge('b', 's0', 's2', 'foo'),
    edge('c', 's0', 's3', 'bar'),
    edge('d', 's2', 's3', 'flag'),
  ]
  assert.deepEqual(select(doc, 'GL04').map(ids), [['g1', 'g', 'd']])
  assert.deepEqual(select(doc, 'PR01').map(ids), [['a', 'b', 'c']])
  assert.equal(select(doc, 'PR02').length, 0)
  assert.deepEqual(select(doc, 'RT06').map(ids), [['a']])
  doc.transitions[1].oneClockConfirmed = true
  assert.equal(select(doc, 'RT06').length, 0)
  assert.deepEqual(select(doc, 'PR01').map(ids), [['a', 'b', 'c']])
})

test('GL05 is transient and target-specific when following scopes change', () => {
  const before = design(4)
  before.texts = [{ id: 'g', text: 'fault', sourceMode: 'following' }]
  before.transitions = [edge('a', 'g', 's1', ''), edge('b', 'g', 's0', '')]
  const doc = structuredClone(before)
  doc.states.splice(1, 2, doc.states[2], doc.states[1])
  assert.equal(select(doc, 'GL05').length, 0)
  assert.equal(select(doc, 'GL05', doc).length, 0)
  const changes = select(doc, 'GL05', before)
  assert.equal(changes.length, 1)
  assert.equal(changes[0].targets[0].id, 'a')
  assert.match(changes[0].detail, /Removed S2/)
  assert.match(select(before, 'GL05', doc)[0].detail, /Added S2/)
})

test('GL05 includes the new anchor and GL03 recognizes a global hold on the last state', () => {
  const before = design()
  before.texts = [{ id: 'g', text: 'fault', sourceMode: 'following', anchor: { id: 's2' } }]
  before.transitions = [edge('g1', 'g', 's2', ''), edge('exit', 's2', 's0', 'done')]
  assert.deepEqual(select(before, 'GL03').map(ids), [['g1', 'g', 'exit', 's2']])
  const doc = structuredClone(before)
  doc.texts[0].anchor.id = 's1'
  const changes = select(doc, 'GL05', before)
  assert.deepEqual(changes.map(ids), [['g1', 'g', 's1']])
  assert.equal(changes[0].detail, 'Added S1')
  assert.equal(select(before, 'GL05', doc)[0].detail, 'Removed S1')
})

test('PR02 detects G/G, G/P, P/P containment, exact sources, extra guards and RTL overrides', () => {
  const doc = design(4)
  doc.texts = [
    { id: 'g', text: 'fault', sourceIds: ['s2'] },
    { id: 'h', text: 'fault', sourceIds: ['s2', 's3'] },
  ]
  doc.transitions = [
    edge('one', 'g', 's1', ''),
    edge('two', 'h', 's0', 'emergency'),
    edge('s2p', 's2', 's0', 'fault && retry_en'),
    edge('s3p', 's3', 's0', 'fault && retry_en'),
    edge('a', 's0', 's1', 'enable'),
    edge('b', 's0', 's2', 'enable && mode'),
  ]
  const findings = select(doc, 'PR02')
  assert.equal(findings.length, 3)
  assert.deepEqual(
    findings.map((i) => i.targets[0].id),
    ['b', 'two', 's2p'],
  )
  assert.match(findings[1].detail, /From S2 ·/)
  assert.match(findings[1].message, /some sources/)
  doc.transitions.at(-1).rtlCondition = '!enable && mode'
  assert.equal(select(doc, 'PR02').length, 2)
})

test('PR03 skips global preemption on each source while PR02 still warns about fully covered exits', () => {
  const doc = design(4)
  doc.texts = [{ id: 'fault', text: 'fault', sourceIds: ['s0', 's1', 's2'] }]
  doc.transitions = [
    edge('g', 'fault', 's3', ''),
    edge('a', 's0', 's1', 'ready'),
    edge('b', 's1', 's2', 'done'),
    edge('c', 's2', 's0', 'fault && retry'),
  ]
  assert.deepEqual(select(doc, 'PR03'), [])
  const warnings = select(doc, 'PR02')
  assert.deepEqual(warnings.map(ids), [['c', 'g']])
  assert.equal(warnings[0].severity, 'warning')
  assert.equal(warnings[0].message, 'P1 is shadowed by G1')
})

test('PR03 retains G/G and P/P evidence only in the range left by higher priorities', () => {
  const doc = design(5)
  doc.signals = [signal('cnt')]
  doc.texts = [
    { id: 'x', text: 'cnt >= 200', sourceIds: ['s0'] },
    { id: 'y', text: 'cnt >= 160', sourceIds: ['s0'] },
  ]
  doc.transitions = [
    edge('g1', 'x', 's1', ''),
    edge('g2', 'y', 's2', ''),
    edge('a', 's0', 's3', 'cnt >= 100'),
    edge('b', 's0', 's4', 'cnt >= 50'),
  ]
  const overlaps = select(doc, 'PR03')
  assert.deepEqual(overlaps.map(ids), [['g2', 'y', 'g1'], ['b', 'a']])
  assert.deepEqual(overlaps.map((i) => i.message), ['G2 overlaps G1', 'P2 overlaps P1'])
  assert.ok(overlaps.every((i) => i.severity === 'info'))
  assert.match(overlaps[0].detail, /Shared with G1 · cnt=200–255.*160–199/)
  assert.match(overlaps[1].detail, /Shared with P1 · cnt=100–159.*50–99/)
})

test('PR02 keeps all blockers when G and P together leave no reachable input', () => {
  const doc = design(4)
  doc.signals = [signal('cnt')]
  doc.texts = [{ id: 'x', text: 'cnt >= 100', sourceIds: ['s0'] }]
  doc.transitions = [
    edge('g', 'x', 's1', ''),
    edge('a', 's0', 's2', 'cnt < 100'),
    edge('b', 's0', 's3', 'cnt >= 50'),
  ]
  assert.deepEqual(select(doc, 'PR03'), [])
  assert.deepEqual(select(doc, 'PR02').map(ids), [['b', 'g', 'a']])

  // The same union of two globals must still block the local branch.
  doc.texts.push({ id: 'y', text: 'cnt < 100', sourceIds: ['s0'] })
  doc.transitions[1] = edge('g2', 'y', 's2', '')
  const warnings = select(doc, 'PR02')
  assert.deepEqual(warnings.map(ids), [['b', 'g', 'g2']])
  assert.equal(warnings[0].severity, 'warning')
})

test('PR03 reports overlap and an independent interval, PR04 detects contradictions and constants', () => {
  const doc = design(4)
  doc.signals = [signal('cnt')]
  doc.transitions = [
    edge('a', 's0', 's1', 'cnt >= 100'),
    edge('b', 's0', 's2', 'cnt >= 50'),
    edge('default', 's0', 's0'),
    edge('c', 's1', 's2', 'cnt == 2 && cnt == 3'),
    edge('d', 's2', 's3', 'cnt > 255'),
    edge('e', 's3', 's0', 'go && !go'),
  ]
  assert.equal(select(doc, 'PR03').length, 1)
  assert.match(select(doc, 'PR03')[0].detail, /100–255.*50–99/)
  assert.equal(select(doc, 'PR02').length, 0)
  assert.deepEqual(select(doc, 'PR04').map(ids), [['c'], ['d'], ['e']])
  doc.signals = []
  assert.equal(select(doc, 'PR03').length, 0)
  assert.equal(select(doc, 'AL01').length, 1)
  assert.equal(select(doc, 'PR04').length, 2)
})

test('the union of earlier conditions can fully cover a rule. A low proof budget never proves exclusion', () => {
  const doc = design()
  doc.signals = [signal('cnt')]
  doc.transitions = [
    edge('a', 's0', 's0', 'cnt < 64'),
    edge('b', 's0', 's1', 'cnt >= 64'),
    edge('c', 's0', 's2', 'cnt > 20'),
  ]
  assert.deepEqual(select(doc, 'PR02').map(ids), [['c', 'a', 'b']])
  const widths = new Map([['cnt', 8]])
  const p = predicate(['cnt >= 64'], widths)
  assert.deepEqual(comparePriorities(p, [{ predicate: p }], widths, { work: 0 }), { limited: true })
  for (const term of [
    "x === 1'bx",
    'a < 3',
    'do_check()',
    "1'bz",
    '`X(a)',
    'cnt == -2',
    "cnt == 8'sd1",
    'x || !x',
  ])
    assert.equal(predicate([term], widths), null, term)
})

test('RT01-03 multiline offsets, prose, valid comments, one diagnosis per shared global field', () => {
  const doc = design()
  doc.texts = [{ id: 'g', text: 'ready /* ) */ &&\r\n  ok = 1' }]
  doc.transitions = [
    edge('ga', 'g', 's1', ''),
    edge('gb', 'g', 's2', ''),
    edge('a', 's0', 's1', "ok &&\nval == 4'b2"),
    edge('b', 's1', 's2', 'L0: !porb'),
  ]
  const [equal] = select(doc, 'RT02')
  assert.deepEqual(ids(equal), ['g', 'ga', 'gb'])
  assert.equal(equal.location.line, 2)
  assert.equal(equal.location.column, 6)
  assert.equal(equal.location.start, doc.texts[0].text.indexOf('='))
  const [bad] = select(doc, 'RT01')
  assert.equal(bad.location.line, 2)
  assert.equal(bad.severity, 'error')
  assert.deepEqual(select(doc, 'RT03').map(ids), [['b']])
  for (const text of ['/* foo = */\nready && "==" == "="', 'x /* \n\n */ <= 4', 'a >= 4 && b !== 0'])
    assert.deepEqual(checkCondition(text), [], text)
  for (const text of ['after LOAD_FUSE STATE', "cnt == 16'd32000 (wait 32us)"])
    assert.equal(checkCondition(text)[0].rule, 'RT03')
})

test('RT04 prints actual normalized aliases. RT05/RT07 require known data and preserve hold and don’t care', () => {
  const doc = design(4)
  doc.states[0].name = 'module'
  doc.states[1].name = 'STATE 2'
  doc.signals = [signal('cnt', 3), { ...signal('undriven'), defaultValue: '' }]
  doc.states[0].values = { cnt: '8', undriven: 'Hold' }
  doc.states[1].values = { cnt: '0', undriven: '—' }
  doc.states[2].values = { cnt: '0', undriven: "'x" }
  doc.transitions = [
    edge('a', 's0', 's1', 'cnt[3] && unknown_input[999]'),
    edge('b', 's1', 's2', 'cnt[2] /* cnt[6] */'),
  ]
  assert.ok(select(doc, 'RT04').some((i) => /STATE_2_2/.test(i.detail)))
  assert.ok(select(doc, 'RT04').some((i) => /STATE_module/.test(i.detail)))
  assert.equal(select(doc, 'RT05').length, 2)
  assert.deepEqual(select(doc, 'RT07')[0].targets, [{ kind: 'output', id: 's3', signalId: 'undriven' }])
  doc.signals[1].defaultValue = '1'
  assert.equal(select(doc, 'RT07').length, 0)
})

test('EN01/EN03 locate malformed automatic and custom codes', () => {
  const doc = design(2)
  doc.states[1].code = 'BAD'
  assert.deepEqual(select(doc, 'EN01')[0].targets, [{ kind: 'encoding', id: 's1' }])
  doc.encoding = { mode: 'custom', width: 2, customByStateId: { s0: '4' } }
  assert.equal(select(doc, 'EN01').length, 0)
  assert.deepEqual(select(doc, 'EN03').map(ids), [['s0'], ['s1']])
})

test('fingerprints are pure, stable across layout and sensitive to proof inputs', () => {
  const doc = design()
  doc.transitions = [edge('a', 's0', 's1', 'enable'), edge('b', 's0', 's2', 'enable && mode')]
  const before = structuredClone(doc)
  const key = () => select(doc, 'PR02')[0].fingerprint
  const digest = key()
  assert.match(digest, /^[a-f0-9]{32}$/)
  assert.deepEqual(doc, before)
  doc.states[0].x = 100
  doc.states[1].color = 'red'
  doc.transitions[0].route = 'other'
  doc.transitions[0].note = 'new'
  assert.equal(key(), digest)
  doc.transitions[1].label = 'enable && another'
  assert.notEqual(key(), digest)
  doc.transitions[1].label = 'enable && mode'
  doc.transitions[1].to = 's0'
  assert.notEqual(key(), digest)
  doc.transitions[1].to = 's2'
  doc.transitions[1].id = 'recreated'
  assert.notEqual(key(), digest)
})

test('PR02 prefers one sufficient blocker to incidental earlier overlaps. Relevant priorities change fingerprints', () => {
  const doc = design(4)
  doc.texts = [{ id: 'g', text: 'fault', sourceIds: ['s0'] }]
  doc.transitions = [
    edge('g1', 'g', 's1', ''),
    edge('a', 's0', 's2', 'enable'),
    edge('b', 's0', 's3', 'enable && mode'),
  ]
  const get = () => select(doc, 'PR02')[0]
  assert.deepEqual(ids(get()), ['b', 'a'])
  const first = get().fingerprint
  doc.signals.push(signal('unrelated'))
  assert.equal(get().fingerprint, first)
  doc.transitions.unshift(edge('early', 's0', 's0', '!enable'))
  assert.notEqual(get().fingerprint, first)
})

test('global source set order is immaterial. Adding a source reopens affected findings', () => {
  const doc = design(4)
  doc.texts = [{ id: 'g', text: 'fault', sourceIds: ['s1', 's3'] }]
  doc.transitions = [edge('a', 'g', 's0', ''), edge('b', 's1', 's2', 'fault && retry')]
  const key = () => select(doc, 'PR02')[0].fingerprint
  const original = key()
  doc.texts[0].sourceIds.reverse()
  assert.equal(key(), original)
  doc.texts[0].sourceIds.push('s2')
  assert.notEqual(key(), original)
  doc.texts[0].sourceIds = ['s2', 's3']
  assert.equal(select(doc, 'PR02').length, 0)
})

test('multiline RTL override wins. Invalid radix and open block retain their original locations', () => {
  const doc = design()
  doc.transitions = [
    { ...edge('a', 's0', 's1', 'after START'), rtlCondition: "ok &&\n data == 8'g1" },
    edge('b', 's1', 's2', 'ok &&\n /* not closed'),
  ]
  const issues = select(doc, 'RT01')
  assert.equal(issues.length, 2)
  assert.equal(issues[0].location.field, 'rtlCondition')
  assert.equal(issues[0].location.line, 2)
  assert.match(issues[0].message, /base/)
  assert.equal(issues[1].location.line, 2)
  assert.equal(select(doc, 'RT03').length, 0)
})

test('bounded proof retains uncertain exits on a dense shared prefix and avoids repeated warnings', () => {
  const doc = design(64)
  for (let i = 0; i < 220; i++) {
    doc.texts.push({ id: 'g' + i, text: 'guard_' + i })
    doc.transitions.push(edge('e' + i, 'g' + i, 's' + (i % 64), ''))
  }
  const items = analyzeFsm(doc)
  assert.equal(items.filter((i) => i.rule === 'AL01').length, 1)
  assert.equal(items.filter((i) => ['ST05', 'ST06', 'ST07', 'ST09', 'PR02'].includes(i.rule)).length, 0)
})

test('only deterministic bounded pure tests support identical-condition shadowing', () => {
  const doc = design()
  const check = (term) => {
    doc.transitions = [edge('a', 's0', 's1', term), edge('b', 's0', 's2', term)]
    return codes(doc)
  }
  assert.equal(check('go || ready').includes('PR02'), true)
  for (const term of ['\u0060UNKNOWN(x)', 'test_again()', "q === 1'bx", Array(66).fill('ok').join(' && ')]) {
    const issues = check(term)
    assert.ok(issues.includes('AL01'))
    assert.equal(issues.includes('PR02'), false)
    assert.equal(issues.includes('ST06'), false)
  }
  for (const term of ['_0', '_1']) assert.equal(predicate([term], new Map()).size, 1)
})

test('invalid syntax cannot establish reachability. Effective global and local duplicate terms compare equally', () => {
  const doc = design()
  doc.transitions = [edge('a', 's0', 's1', 'x &&'), edge('b', 's1', 's2')]
  assert.deepEqual(select(doc, 'ST05').map(ids), [['s1'], ['s2']])
  doc.texts = [{ id: 'g', text: 'enable', sourceIds: ['s0'] }]
  doc.transitions = [edge('a', 'g', 's1', 'mode'), edge('b', 's0', 's1', 'enable && mode')]
  assert.deepEqual(select(doc, 'ST08').map(ids), [['b', 'a']])
  assert.equal(select(doc, 'PR02').length, 0)
})

test('a global hold cannot newly block an exit already covered by an earlier global', () => {
  const doc = design()
  doc.texts = [
    { id: 'g1', text: 'fault', sourceIds: ['s0'] },
    { id: 'g2', text: 'active', sourceIds: ['s0'] },
  ]
  doc.transitions = [
    edge('a', 'g1', 's2', ''),
    edge('b', 'g2', 's0', ''),
    edge('c', 's0', 's1', 'fault && active'),
  ]
  assert.deepEqual(select(doc, 'GL03'), [])
})
