import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkCondition } from '../src/fsmDiagnostics.js'

function issue(text, problem, pattern, severity = 'error') {
  const items = checkCondition(text)
  assert.equal(items.length, 1, text)
  const [item] = items
  assert.equal(item.severity, severity, text)
  assert.equal(text.slice(item.start, item.end), problem, text)
  assert.match(item.message, pattern, text)
}

test('warn only on a single equals sign and preserve JS offsets', () => {
  const text = '/* 注释 🙂 */ (tag == "=") && ready = 1'
  issue(text, '=', /single "="/, 'warning')
  assert.equal(checkCondition(text)[0].start, text.lastIndexOf('='))
  assert.deepEqual(
    checkCondition('valid = x && done = y').map(({ start, end }) => [start, end]),
    [
      [6, 7],
      [18, 19],
    ],
  )
})

test('detect mismatched, missing and extra brackets, including grouped subexpressions', () => {
  issue('(go && data[0]', '(', /Missing closing/)
  issue('go && data[0}', '}', /Expected "\]"/)
  issue('state inside {A, B', '{', /Missing closing/)
  issue('done)', ')', /Unexpected closing/)
  issue('x || ( )', '( )', /Empty/)
})

test('missing operand locations point at the operator before a closing bracket, comment or end', () => {
  issue('a && (ok || )', '||', /operand after/)
  issue('ready && /* not yet */', '&&', /operand after/)
  issue('a ==', '==', /operand after/)
  issue('a && || b', '||', /operand before/)
  issue('>= 3', '>=', /operand before/)
  issue('a && ||', '||', /operand before/)
  issue('mask[3] >>', '>>', /operand after/)
})

test('bad based literals identify the offending digit even across lexer token boundaries', () => {
  for (const [token, digit] of [
    ["1'b2", '2'],
    ["4'sB10_21", '2'],
    ["8'o78", '8'],
    ["'d1A", 'A'],
    ["8'hAFG", 'G'],
    ["'hJ", 'J'],
  ])
    issue('value == ' + token, digit, /Invalid digit/)
  issue("x == 4'sh", "'sh", /digits/)
})

test('unclosed comments and strings, escaped quotes and comments without a condition', () => {
  issue('a == "value', '"', /Unclosed string/)
  issue('a == /* missing', '/*', /Unclosed block comment/)
  issue('/*/', '/*', /Unclosed block comment/)
  issue('/* no condition */', '/* no condition */', /comment alone/)
  issue('a == "escaped ' + '\\' + '"', '"', /Unclosed string/)
})

test('accept common SystemVerilog without interpreting comments, macros or escaped identifiers', () => {
  for (const text of [
    '',
    '  ',
    'start && ready',
    "start == 1'b1 /* ) == = */ && done",
    'state inside {IDLE, RUN, [LOW:HIGH]}',
    'a ? b[7:0] : data[i +: 8]',
    "packed_data[i -: 8] ==? 8'b10??_00xz",
    "foo === 'x && bar !== 'z && bus !=? 'hAF",
    'a >= b && b <= c && c != d && x < y && y > z',
    '!(a && &b) || ~^mask || !$isunknown(x)',
    "fn() && $signed(a) == int'(3) && ($countones(x) + 1 < 10)",
    'v == {2{a, ~b}} && q == {<<8{p}}',
    'counter++ < 4 && (--count > 0)',
    "a && `READY(data) && mask == `WIDTH'hA5",
    "v == 8'h`VAL",
    "value == 16'sh AA_BB",
    'x == "/* a = ) */" && other == "//" // ignored =',
    '\\flag)=[  && \\id=~|| ',
    'x == "ESC' + '\\' + '"=" && ready',
    "q == pkg::state_t'(index)",
    "data == '{default: '0}",
    '(a + b) ** 2 > 1.0e-9',
  ])
    assert.deepEqual(checkCondition(text), [], text)
})

test('recognize prose in condition text while allowing HDL punctuation, comments and ternaries', () => {
  for (const [text, token] of [
    ["count == 12'd600 (wait 6us)", '('],
    ['Mode: !ready', ':'],
    ['after FIRST STATE', 'FIRST'],
    ['CHECKING ADDRESS', 'ADDRESS'],
    ['等待数据', '等待数据'],
  ])
    issue(text, token, /diagram text/, 'warning')
  for (const text of [
    'req ? mode ? a : b : c',
    'req ? (cond ? addr[3:2] : 0) : {a, b}',
    'data[i +: 8] == {pkt.high, low[2:0]}',
    "pkg::valid ? pkg::state_t'(state[2:1]) : IDLE",
    "ok && (counter == 12'd600 /* wait 6us */)",
    'flag && ready // after FIRST STATE',
    'label == "CHECKING ADDRESS"',
    'mode inside {[4:6], 2, 8}',
  ])
    assert.deepEqual(checkCondition(text), [], text)
})
