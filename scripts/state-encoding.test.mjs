import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateFsmCode } from '../src/fsmCode.js'
import { moveState } from '../src/order.js'
import {
  formatCode,
  legacyEncoding,
  maxStateBits,
  parseCustomValue,
  resolveEncoding,
  validateEncoding,
} from '../src/stateEncoding.js'

function project(codes, encoding) {
  const states = codes.map((code, i) => ({ id: 'id' + i, name: 'STATE_' + i, code }))
  return { states, initial: states[0]?.id, texts: [], transitions: [], ...(encoding && { encoding }) }
}

function literals(result) {
  return Object.fromEntries(Array.from(result.values, ([id, n]) => [id, formatCode(n, result.width)]))
}

test('A08: sparse Binary and One-hot follow visible decimal IDs, including zero; legacy migration is explicit', () => {
  const doc = project(['S15', 'S2', '0', 'S01'])
  const copy = structuredClone(doc)
  const binary = resolveEncoding(doc)
  const legacy = legacyEncoding(doc, binary)
  assert.deepEqual(literals(binary), { id0: "4'hF", id1: "4'h2", id2: "4'h0", id3: "4'h1" })
  assert.deepEqual(literals(legacy), { id0: "2'h0", id1: "2'h1", id2: "2'h2", id3: "2'h3" })
  assert.deepEqual(legacy.changed, doc.states)
  assert.deepEqual(doc, copy)
  assert.equal(legacyEncoding(project(['S0', 'S1'])), null)
  assert.equal(legacyEncoding({ ...doc, encoding: { mode: 'binary' } }), null)
  doc.encoding = { mode: 'one-hot' }
  const hot = resolveEncoding(doc)
  assert.deepEqual(literals(hot), { id0: "16'h8000", id1: "16'h0004", id2: "16'h0001", id3: "16'h0002" })
  doc.states.reverse()
  assert.deepEqual(resolveEncoding(doc).values, hot.values)
  assert.deepEqual(resolveEncoding({ ...doc, encoding: { mode: 'binary' } }).values, binary.values)
  for (const [mode, width, values] of [
    ['one-hot', 3, [2n, 4n]],
    ['binary', 2, [1n, 2n]],
  ]) {
    assert.equal(resolveEncoding(project(['S0'], { mode })).width, 1)
    const pair = resolveEncoding(project(['S1', 'S2'], { mode }))
    assert.equal(pair.width, width)
    assert.deepEqual([...pair.values.values()], values)
  }
})

test('A08: precision is independent of JS number and shift sizes; input length and width are bounded', () => {
  const n = 9007199254740993027n
  assert.equal(resolveEncoding(project(['S' + n])).values.get('id0'), n)
  const hot = resolveEncoding(project(['41', 'S' + (maxStateBits - 1)], { mode: 'one-hot' }))
  assert.equal(hot.width, maxStateBits)
  assert.equal(hot.values.get('id0'), 1n << 41n)
  assert.equal(hot.values.get('id1'), 1n << BigInt(maxStateBits - 1))
  for (const code of ['S' + maxStateBits, 'S' + n, 'S' + '9'.repeat(100000), 'START', 'S-1', '1.2']) {
    const doc = project([code], { mode: 'one-hot' })
    assert.equal(resolveEncoding(doc).issues[0].rule, 'EN01')
    assert.equal(generateFsmCode(doc).code, '')
  }
  assert.equal(formatCode(4n, 6, 'bin'), "6'b000100")
  assert.equal(formatCode(n, 64, 'dec'), "64'd" + n)
  assert.equal(formatCode(4n, 1e20), '—')
})

test('A08: collisions include all affected internal IDs; invalid encoding blocks generation with a repair target', () => {
  for (const mode of ['binary', 'one-hot', 'custom']) {
    const encoding =
      mode === 'custom' ? { mode, width: 3, customByStateId: { id0: '1', id1: '1', id2: '1' } } : { mode }
    const doc = project(['S1', 'S01', '1'], encoding)
    const { issues, valid } = resolveEncoding(doc)
    assert.equal(valid, false)
    assert.equal(issues.length, 1)
    assert.equal(issues[0].rule, 'EN02')
    assert.deepEqual(issues[0].ids, ['id0', 'id1', 'id2'])
    const rtl = generateFsmCode(doc)
    assert.equal(rtl.code, '')
    assert.equal(rtl.errorField, 'encoding')
    assert.equal(rtl.encodingTarget, 'id0')
    assert.match(rtl.error, /S1, S01, 1/)
  }
})

test('Custom input accepts exact unsigned decimal, hex and binary literals without truncation', () => {
  for (const raw of [' 0015 ', '0xF', '0b11_11', "4'd15", "4'hf", "'b1111"])
    assert.equal(parseCustomValue(raw), '15')
  assert.equal(parseCustomValue("64'hffff_ffff_ffff_ffff"), '18446744073709551615')
  for (const raw of [
    '',
    '0b2',
    '0b',
    '0xFZ',
    '9.3',
    '-1',
    '+1',
    '1e2',
    '10x3',
    '1__0',
    "4'h10",
    "3'b10x",
    "8'hZ",
    "0'd0",
    '1'.repeat(100000),
  ]) {
    assert.equal(parseCustomValue(raw), undefined, raw)
  }
})

test('Custom mapping survives ordering, renaming, and numbering. Missing values and overflow are errors.', () => {
  const encoding = { mode: 'custom', width: 4, customByStateId: { id0: '7', id1: '0' } }
  const doc = project(['INIT', 'S2'], encoding)
  const result = resolveEncoding(doc)
  assert.equal(result.valid, true)
  doc.states[0].name = 'START'
  doc.states[0].code = 'S0'
  doc.states.reverse()
  assert.deepEqual(result.values, resolveEncoding(doc).values)
  doc.states.push({ id: 'new', code: 'S2', name: 'NEW' })
  assert.deepEqual(
    resolveEncoding(doc).issues.map((i) => i.ids),
    [['new']],
  )
  for (const value of ['16', '-1', 'X', 'Z', '1.2', null, 1]) {
    encoding.customByStateId.new = value
    const issues = resolveEncoding(doc).issues
    assert.equal(issues.length, 1)
    assert.equal(issues[0].rule, 'EN03')
  }
  for (const width of [0, 1.5, '4', maxStateBits + 1]) {
    assert.equal(resolveEncoding({ ...doc, encoding: { ...encoding, width } }).issues[0].rule, 'EN03')
  }
})

test('Encoding validation accepts exact JSON and incomplete maps but rejects unsafe strings, stale IDs, bad widths and extra keys', () => {
  const ids = new Set(['id0', 'id1'])
  const custom = { mode: 'custom', width: 3, customByStateId: { id0: '4' } }
  for (const config of [custom, { ...custom, mode: 'binary' }, { mode: 'one-hot' }])
    assert.deepEqual(validateEncoding(config, ids), config)
  for (const config of [
    null,
    {},
    [],
    { mode: 'constructor' },
    { mode: 'custom' },
    { ...custom, locked: true },
    { ...custom, width: 1 },
    { ...custom, width: 0 },
    { ...custom, width: '4' },
    { ...custom, width: maxStateBits + 1 },
  ])
    assert.throws(() => validateEncoding(config, ids))
  for (const customByStateId of [
    { stale: '0' },
    JSON.parse('{"__proto__":"0"}'),
    { id0: -1 },
    { id0: '0xA' },
    { id0: '01' },
    { id0: '-1' },
    { id0: '9'.repeat(50000) },
  ])
    assert.throws(() => validateEncoding({ ...custom, customByStateId }, ids))
})

test('Reordering updates automatic S numbers and retains the binary comparison at the same anchor', () => {
  const doc = project(['S0', 'S1', 'S2'], { mode: 'binary' })
  doc.states[1].name = 'RUN'
  doc.texts = [{ id: 'g', text: 'fault', sourceMode: 'following', anchor: { id: 'id1' } }]
  doc.transitions = [{ id: 'e', from: 'g', to: 'id0', label: '' }]
  const reordered = moveState(doc, 'id1', 2)
  assert.deepEqual(
    reordered.states.map((s) => s.code),
    ['S0', 'S1', 'S2'],
  )
  for (const [board, number] of [
    [doc, 1n],
    [reordered, 2n],
  ]) {
    const encoding = resolveEncoding(board)
    assert.equal(encoding.mode, 'binary')
    assert.equal(encoding.values.get('id1'), number)
    const { parts } = generateFsmCode(board)
    assert.ok(parts[1].includes('else if ((fault) && (cur_state >= RUN))'))
  }
})

test('A09: Binary and One-hot always use >= for following, even for out-of-order manual IDs', () => {
  for (const encoding of [
    { mode: 'binary' },
    { mode: 'one-hot' },
    { mode: 'custom', width: 3, customByStateId: { id0: '6', id1: '1', id2: '5' } },
  ]) {
    const doc = project(['S0', 'S7', 'S2'], encoding)
    doc.states.forEach((s) => (s.manualCode = true))
    doc.initial = 'id1'
    doc.texts = [
      { id: 'g1', text: 'retry', sourceIds: ['id0', 'id1'] },
      { id: 'g2', text: 'fault', sourceMode: 'following' },
      { id: 'g3', text: 'restart' },
      { id: 'g4', text: 'masked', sourceIds: [] },
    ]
    doc.transitions = [
      ['g1', 'id0', 'enabled'],
      ['g2', 'id1', 'skip'],
      ['g2', 'id0', 'One Clock'],
      ['g3', 'id2', ''],
      ['g4', 'id0', ''],
    ].map(([from, to, label], i) => ({ id: 'e' + i, from, to, label }))
    const {
      parts: [decl, seq, comb],
      warnings,
    } = generateFsmCode(doc)
    const { width, values } = resolveEncoding(doc)
    for (const state of doc.states) {
      assert.ok(decl.includes(state.name.padEnd(25) + ' = ' + formatCode(values.get(state.id), width) + ';'))
    }
    assert.ok(decl.includes('reg [' + (width - 1) + ':0] cur_state;'))
    assert.ok(seq.includes('(retry) && (enabled) && ((cur_state == STATE_0) || (cur_state == STATE_1))'))
    const fromSecond =
      encoding.mode !== 'custom' ? 'cur_state >= STATE_1' : '(cur_state == STATE_1) || (cur_state == STATE_2)'
    assert.ok(seq.includes('else if ((fault) && (skip) && (' + fromSecond + '))'))
    const fromFirst =
      encoding.mode !== 'custom'
        ? 'cur_state >= STATE_0'
        : '(cur_state == STATE_0) || (cur_state == STATE_1) || (cur_state == STATE_2)'
    assert.ok(seq.includes('else if ((fault) && (' + fromFirst + '))'))
    assert.ok(seq.includes('else if (restart) begin'))
    assert.doesNotMatch(seq, /One Clock|masked/)
    assert.match(warnings.join(' '), /G5 has no source/)
    assert.match(comb, /default *: begin\s+nxt_state = STATE_1;/)
  }
})

test('Gray and Custom enumerate following states even when their codes happen to be increasing', () => {
  for (const encoding of [
    { mode: 'binary' },
    { mode: 'one-hot' },
    { mode: 'gray' },
    { mode: 'custom', width: 3, customByStateId: { id0: '1', id1: '3', id2: '7' } },
  ]) {
    const doc = project(['S0', 'S3', 'S7'], encoding)
    doc.texts = [
      { id: 'g', text: 'retry', sourceMode: 'following' },
      { id: 'all', text: 'restart' },
    ]
    doc.transitions = [
      { id: 'e', from: 'g', to: 'id1', label: '' },
      { id: 'r', from: 'all', to: 'id0', label: '' },
    ]
    const seq = generateFsmCode(doc).parts[1]
    const guard =
      encoding.mode === 'binary' || encoding.mode === 'one-hot'
        ? 'cur_state >= STATE_1'
        : '(cur_state == STATE_1) || (cur_state == STATE_2)'
    assert.ok(seq.includes('else if ((retry) && (' + guard + '))'), encoding.mode)
    assert.ok(seq.includes('else if (restart) begin'), encoding.mode)
  }
})

test('Reflected Gray code follows list order from zero, independent of sparse state IDs', () => {
  const doc = project(['S27', 'S2', 'S5', 'S0', 'S8', 'S14', 'S11', 'S1'], { mode: 'gray' })
  const encoding = resolveEncoding(doc)
  assert.equal(encoding.valid, true)
  assert.equal(encoding.width, 3)
  assert.deepEqual([...encoding.values.values()], [0n, 1n, 3n, 2n, 6n, 7n, 5n, 4n])
  const generated = generateFsmCode(doc)
  assert.equal(generated.error, '')
  assert.match(generated.code, /parameter STATE_4 += 3'b110;/)
  const swapped = resolveEncoding({ ...doc, states: [...doc.states].reverse() })
  assert.equal(swapped.values.get('id0'), 4n)
  for (const count of [0, 1, 2, 3, 4, 5, 8, 257]) {
    const result = resolveEncoding(
      project(
        Array.from({ length: count }, (_, n) => 'S' + (n + 1)),
        doc.encoding,
      ),
    )
    const codes = [...result.values.values()]
    assert.equal(result.width, Math.max(1, Math.ceil(Math.log2(count || 1))))
    assert.equal(new Set(codes).size, count)
    for (let i = 1; i < count; ++i) {
      const difference = codes[i] ^ codes[i - 1]
      assert.equal(difference & (difference - 1n), 0n)
    }
  }
})
