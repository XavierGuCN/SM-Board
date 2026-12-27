import { test } from 'node:test'
import assert from 'node:assert/strict'
import { highlightVerilog, isVerilogKeyword } from '../src/verilogHighlight.js'

function tokenize(code) {
  const lines = highlightVerilog(code)
  assert.deepEqual(
    lines.map((line) => line.map((token) => token.text).join('')),
    code.split('\n'),
  )
  return (kind) =>
    lines
      .flat()
      .filter((token) => token.kind === kind)
      .map((token) => token.text)
}

test('Verilog declarations, procedural keywords, symbolic constants and literals', () => {
  const tokens = tokenize(`parameter WAITING = 4'hA;
reg [3:0] cur_state;
always @(posedge clk) begin
    if (start && (count >= 16'd32)) begin
        cur_state <= WAITING;
    end
end
`)
  assert.deepEqual(tokens('type'), ['parameter', 'reg'])
  assert.deepEqual(tokens('statement'), ['always', 'posedge', 'begin', 'if', 'begin', 'end', 'end'])
  assert.deepEqual(tokens('constant'), ['WAITING', 'WAITING'])
  assert.deepEqual(tokens('number'), ["4'hA", '3', '0', "16'd32"])
  assert.deepEqual(tokens('operator'), ['=', '@', '&&', '>=', '<='])
  for (const id of ['clk', 'reset', 'start', 'done', 'Case', 'IF', 'nxt_state'])
    assert.ok(!isVerilogKeyword(id))
  for (const id of ['reg', 'case', 'default', 'logic', 'unique', 'endcase', 'always_ff'])
    assert.ok(isVerilogKeyword(id))
})

test('SystemVerilog expressions preserve signed and unsized literals, macros and escaped identifiers', () => {
  const expr = "assert (\\begin === 8'shA_z && `READY || $signed(data) != '0 && data ==? 'b1x?); #2.5e-3ns"
  const tokens = tokenize(expr)
  assert.deepEqual(tokens('preproc'), ['`READY', '$signed'])
  assert.deepEqual(tokens('number'), ["8'shA_z", "'0", "'b1x?", '2.5e-3ns'])
  assert.deepEqual(tokens('statement'), ['assert'])
  assert.deepEqual(tokens('operator'), ['===', '&&', '||', '!=', '&&', '==?', '#'])
})

test('Comments and strings span lines correctly, including escaped quotes, CRLF and adjacent operators', () => {
  const text = 'x=/* inline */"// \\"/*"; // if\r\n/* if\n\nend */ if ("a\\\n//b") begin'
  const tokens = tokenize(text)
  assert.deepEqual(tokens('comment'), ['/* inline */', '// if\r', '/* if', 'end */'])
  assert.deepEqual(tokens('string'), ['"// \\"/*"', '"a\\', '//b"'])
  assert.deepEqual(tokens('statement'), ['if', 'begin'])
})

test('Unfinished input is lossless and does not affect the next preview', () => {
  for (const code of [
    '',
    '\n\n',
    '/*/',
    '/* never closes\n\n',
    '"open\\',
    'x\t&& 完成 😃\r\n',
    '<img src=x onerror="alert(1)">',
    '9'.repeat(10000) + ' '.repeat(10000) + "'s",
  ])
    tokenize(code)
  assert.deepEqual(tokenize('if (done)')('statement'), ['if'])
})
