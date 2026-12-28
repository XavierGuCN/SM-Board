import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateFsmCode } from '../src/fsmCode.js'
import { movePriority, transitionPriorities } from '../src/priorities.js'

function project(names = ['IDLE', 'WORK', 'DONE']) {
  return {
    states: names.map((name, i) => ({ id: 's' + i, code: 'S' + (10 - i), name })),
    initial: 's0',
    texts: [],
    transitions: [],
    priorityMode: 'off',
  }
}

const edge = (from, to, label = '') => ({ id: from + '-' + to, from, to, label })

test('generate a reset, explicit hold, initial-state recovery and a reserved output section', () => {
  const doc = project()
  doc.initial = 's1'
  doc.transitions.push(edge('s0', 's1', 'go'))
  const { code, parts, warnings } = generateFsmCode(doc, { current: '  ', next: '' })
  assert.deepEqual(warnings, [])
  const [decl, seq, comb, outputs] = parts
  assert.equal(code, parts.join('\n\n') + '\n')
  assert.match(decl, /parameter DONE + = 4'h8;/)
  assert.ok(decl.endsWith('reg [3:0] cur_state;\nreg [3:0] nxt_state;'))
  for (const [i, part] of [seq, comb, outputs].entries()) {
    const [top, title, bottom] = part.split('\n')
    assert.equal(top, bottom)
    assert.match(top, /^\/\/ ={10,}$/)
    assert.ok(title.startsWith('// FSM Part ' + (i + 1)))
  }
  assert.match(seq, /always @\(posedge i_clk_int or negedge i_rstn_sync\) begin/)
  assert.match(seq, /if \(i_rstn_sync == 1'b0\) begin\s+cur_state <= WORK;/)
  assert.match(seq, /else begin\s+cur_state <= nxt_state;\s+end\s+end$/)
  assert.match(comb, /always @\(\*\) begin\s+case \(cur_state\)/)
  assert.match(comb, /if \(go\) begin\s+nxt_state = WORK;\s+end\s+else begin\s+nxt_state = IDLE;/)
  assert.match(comb, /DONE *: begin\s+nxt_state = DONE;/)
  assert.match(comb, /default *: begin\s+nxt_state = WORK;/)
  assert.ok(outputs.split('\n').every((line) => line.startsWith('//')))
})

test('an equivalent G1 reset appears once, with custom identifiers used throughout', () => {
  const doc = project()
  doc.texts = [{ id: 'g', text: "rst_n == 1'b0", sourceIds: ['s2', 's0', 's1'] }]
  doc.transitions = [edge('g', 's0')]
  const { code, lines } = generateFsmCode(doc, { current: ' q ', next: 'd', clock: 'clk', reset: 'rst_n' })
  const reset = lines.find((line) => line.text.includes("rst_n == 1'b0"))
  assert.deepEqual(reset.target, { kind: 'edge', id: 'g-s0', boxId: 'g' })
  const assignment = lines[reset.number]
  assert.deepEqual(assignment.target, reset.target)
  assert.equal(assignment.reference.id, 's0')
  assert.equal(assignment.text.slice(assignment.reference.start, assignment.reference.end), 'IDLE')
  assert.equal(code.match(/rst_n == 1'b0/g)?.length, 1)
  assert.match(code, /posedge clk or negedge rst_n/)
  assert.match(code, /q <= d;/)
  assert.match(code, /case \(q\)/)
  assert.match(code, /d = WORK;/)
  assert.doesNotMatch(code, /cur_state|nxt_state|i_clk_int|i_rstn_sync/)
})

test('hidden G and P ranks update independently when transitions are reordered', () => {
  const doc = project()
  doc.texts = [
    { id: 'a', text: 'fault' },
    { id: 'b', text: 'pause' },
  ]
  doc.transitions = [edge('b', 's1'), edge('s0', 's1', 'start'), edge('a', 's0'), edge('s0', 's2', 'skip')]
  const shift = (doc, id) => movePriority(doc, transitionPriorities(doc).get(id), 1)
  const reordered = shift(shift(doc, 'a-s0'), 's0-s2')
  const [, seq, comb] = generateFsmCode(reordered).parts
  assert.match(seq, /else if \(\(fault\).* begin\s+cur_state <= IDLE;\s+end\s+else if \(\(pause\)/)
  assert.match(comb, /if \(skip\) begin\s+nxt_state = DONE;\s+end\s+else if \(start\)/)
  assert.doesNotMatch(comb, /\b(fault|pause)\b/)
  assert.doesNotMatch(seq, /start|skip/)
})

test('global sources follow state-list order per target and retain the edge condition', () => {
  const doc = project(['IDLE', 'WORK', 'DONE', 'STOP'])
  doc.texts = [{ id: 'g', text: 'error || timeout', sourceMode: 'following' }]
  doc.transitions = [edge('g', 's0', 'enabled'), edge('g', 's2')]
  const seq = generateFsmCode(doc).parts[1]
  assert.ok(
    seq.includes(
      'else if ((error || timeout) && (enabled) && ((cur_state == WORK) || (cur_state == DONE) || (cur_state == STOP)))',
    ),
  )
  assert.ok(seq.includes('else if ((error || timeout) && (cur_state == STOP))'))
  doc.states.reverse()
  const { parts, warnings } = generateFsmCode(doc)
  assert.match(warnings.join(' '), /G1 has no source states/)
  assert.doesNotMatch(parts[1], /enabled/)
  assert.ok(parts[1].includes('((error || timeout) && ((cur_state == WORK) || (cur_state == IDLE)))'))
})

test('only actual source symbols are tested and unconnected boxes are omitted', () => {
  const doc = project(['IDLE', 'START', 'WORK', 'DONE', 'STOP'])
  doc.texts = [
    { id: 'g', text: 'abort_req', sourceIds: ['s4', 's2', 's1'] },
    { id: 'unused', text: 'unused_req' },
  ]
  doc.transitions = [edge('g', 's0')]
  const { code, warnings } = generateFsmCode(doc)
  assert.ok(code.includes('(cur_state == START) || (cur_state == WORK) || (cur_state == STOP)'))
  assert.doesNotMatch(code, /unused_req/)
  assert.match(warnings.join(' '), /no destination/)
})

test('One Clock becomes a direct assignment or final else, with a warning if it masks a later branch', () => {
  const doc = project()
  doc.transitions = [edge('s0', 's1'), edge('s1', 's0', 'cancel'), edge('s1', 's2', '  ')]
  const { code, warnings } = generateFsmCode(doc)
  assert.equal(warnings.length, 2)
  assert.ok(warnings.every((w) => w.includes('Unconfirmed One Clock')))
  assert.match(code, /IDLE *: begin\s+nxt_state = WORK;/)
  assert.match(code, /if \(cancel\) begin\s+nxt_state = IDLE;\s+end\s+else begin\s+nxt_state = DONE;/)
  assert.doesNotMatch(code, /One Clock|if \(1'b1\)/)
  doc.transitions.reverse()
  const result = generateFsmCode(doc)
  assert.match(result.warnings.join(' '), /S9 P1 is unconditional/)
  assert.match(result.code, /if \(1'b1\) begin\s+nxt_state = DONE;\s+end\s+else if \(cancel\)/)
})

test('inline trailing comments safely and leave non-HDL conditions intact', () => {
  const doc = project()
  const expr = "  req &&\n  (value < 8'h10) // 条件"
  doc.transitions = [edge('s0', 's1', expr), edge('s0', 's2', 'ready = <text>')]
  const snapshot = structuredClone(doc)
  const { code, warnings } = generateFsmCode(doc)
  assert.ok(code.includes("if (req && (value < 8'h10) /* 条件 */) begin"))
  assert.ok(code.includes('else if (ready = <text>) begin'))
  assert.match(warnings.join(' '), /P2.*single "="/)
  assert.deepEqual(doc, snapshot)
})

test('empty projects and invalid signal names block generation, while one state needs only one bit', () => {
  const doc = project(['IDLE'])
  doc.states[0].code = 'S0'
  assert.match(generateFsmCode(doc).code, /reg +\[0:0\] +cur_state/)
  assert.ok(generateFsmCode(project([])).error)
  for (const options of [{ next: 'case' }, { current: '3q' }, { clock: 'nxt_state' }, { reset: 'IDLE' }]) {
    const result = generateFsmCode(doc, options)
    assert.ok(result.error)
    assert.equal(result.code, '')
  }
})

test('renamed and duplicate state symbols stay unique in declarations and assignments', () => {
  const doc = project(['', '状态', 'case', 'A B', 'A_B'])
  doc.transitions = [edge('s0', 's4', 'One Clock')]
  const { code, warnings } = generateFsmCode(doc)
  assert.equal(warnings.length, 5)
  assert.deepEqual(
    [...code.matchAll(/^parameter (\w+)/gm)].map((m) => m[1]),
    ['STATE_0', 'STATE_1', 'STATE_case', 'A_B', 'A_B_2'],
  )
  assert.match(code, /STATE_0 *: begin\s+nxt_state = A_B_2;/)
})

test('use two spaces by default and fall back to two for unsupported indent sizes', () => {
  const doc = project()
  const { code } = generateFsmCode(doc)
  assert.match(code, /^  case \(cur_state\)$/m)
  for (const indentSize of [2, 0, -1, 9, 1.5, NaN, Infinity, null, 'invalid']) {
    assert.equal(generateFsmCode(doc, { indentSize }).code, code)
  }
})

test('one to eight spaces per level for G and P branches, One Clock, hold and default', () => {
  const doc = project()
  doc.texts = [{ id: 'g', text: 'fault' }]
  doc.transitions = [edge('g', 's0'), edge('s0', 's1', 'go'), edge('s0', 's2', 'skip'), edge('s1', 's2')]
  const declarations = generateFsmCode(doc).parts[0]
  const indents = (part) =>
    part
      .split('\n')
      .filter((line) => !line.startsWith('//'))
      .map((line) => line.length - line.trimStart().length)
  for (let indentSize = 1; indentSize <= 8; indentSize++) {
    const {
      code,
      parts: [decl, seq, comb],
    } = generateFsmCode(doc, { indentSize })
    const widths = (levels) => levels.map((level) => level * indentSize)
    assert.doesNotMatch(code, /\t/)
    assert.equal(decl, declarations)
    const registerBranch = [1, 2, 1]
    const localBranch = [3, 4, 3]
    const singleAssignment = [2, 3, 2]
    assert.deepEqual(indents(seq), widths([0, ...registerBranch, ...registerBranch, ...registerBranch, 0]))
    assert.deepEqual(
      indents(comb),
      widths([
        0,
        1,
        2,
        ...localBranch,
        ...localBranch,
        ...localBranch,
        2,
        ...singleAssignment, // One Clock
        ...singleAssignment, // Hold
        ...singleAssignment, // Default
        1,
        0,
      ]),
    )
  }
})

test('join diagram lines for global and local branches independently of code indentation', () => {
  const doc = project()
  doc.texts = [{ id: 'g', text: '  error ||  \r\n\turgent  \r', sourceIds: ['s1'] }]
  doc.transitions = [
    edge('g', 's0', '  enabled && \n \r\n  !masked   '),
    edge('s0', 's1', "  go &&   \n\t\t(count  <  4'd7) &&\n   ready\t "),
    edge('s0', 's2', ' \n mode\u2028inside\u2029{A, B}   \n'),
  ]
  const snapshot = structuredClone(doc)
  for (const indentSize of [1, 2, 4, 8]) {
    const { code } = generateFsmCode(doc, { indentSize })
    assert.doesNotMatch(code, /[\r\t\u2028\u2029]/)
    assert.ok(code.includes('else if ((error || urgent) && (enabled && !masked) && (cur_state == WORK)) begin'))
    assert.ok(code.includes("if (go && (count  <  4'd7) && ready) begin"))
    assert.ok(code.includes('else if (mode inside {A, B}) begin'))
  }
  assert.deepEqual(doc, snapshot)
})

test('keep strings, escaped identifiers and comment boundaries valid when joining lines', () => {
  const doc = project()
  doc.transitions = [
    edge('s0', 's1', 'tag == "x  //  y" && // first */ test\n ok /* block\n // text */ &&\n \\ready.pin  '),
    edge('s0', 's2', 'name == "ab\\\ncd" &&\nflag'),
  ]
  const { code } = generateFsmCode(doc)
  assert.ok(
    code.includes(
      'if (tag == "x  //  y" && /* first * / test */ ok /* block // text */ && \\ready.pin ) begin',
    ),
  )
  assert.ok(code.includes('else if (name == "abcd" && flag) begin'))
})

test('multiline reset is recognized and blank transitions still mean One Clock', () => {
  const doc = project()
  doc.texts = [{ id: 'g', text: " i_rstn_sync ==  \n 1'b0 \n" }]
  doc.transitions = [edge('g', 's0'), edge('s0', 's1', ' \n\t\r\n ')]
  const { code } = generateFsmCode(doc)
  assert.equal(code.match(/i_rstn_sync == 1'b0/g)?.length, 1)
  assert.match(code, /IDLE *: begin\n +nxt_state = WORK;/)
})

test('compact branches retain assignment indentation and always and case blocks', () => {
  const doc = project()
  doc.texts = [{ id: 'g', text: 'fault' }]
  doc.transitions = [
    edge('g', 's0'),
    edge('s0', 's1', 'go'),
    edge('s0', 's2', 'skip'),
    edge('s1', 's0', 'cancel'),
    edge('s1', 's2'),
  ]
  const {
    parts: [, seq, comb],
    lines,
    code,
  } = generateFsmCode(doc, { beginEnd: false, indentSize: 3 })
  assert.equal(lines.map((line) => line.text).join('\n') + '\n', code)
  assert.equal(
    seq.slice(seq.indexOf('always')),
    `always @(posedge i_clk_int or negedge i_rstn_sync) begin
   if (i_rstn_sync == 1'b0)
      cur_state <= IDLE;
   else if ((fault) && ((cur_state == IDLE) || (cur_state == WORK) || (cur_state == DONE)))
      cur_state <= IDLE;
   else
      cur_state <= nxt_state;
end`,
  )
  assert.ok(
    comb.includes(`always @(*) begin
   case (cur_state)
      IDLE   : begin
         if (go)
            nxt_state = WORK;
         else if (skip)
            nxt_state = DONE;
         else
            nxt_state = IDLE;
      end
      WORK   : begin
         if (cancel)
            nxt_state = IDLE;
         else
            nxt_state = DONE;
      end`),
  )
  assert.ok(comb.endsWith('      end\n   endcase\nend'))
})

test('diagnostic ranges select the right token inside scoped global terms and local else-if branches', () => {
  const doc = project()
  doc.texts = [{ id: 'g', text: "  urgent &&\n  mode = 1'b1 ", sourceIds: ['s2'] }]
  doc.transitions = [
    edge('g', 's0', "tag ==\n 4'b10x2"),
    edge('s0', 's1', 'ok'),
    edge('s0', 's2', 'busy ||\n   done &&'),
  ]
  for (const options of [{}, { beginEnd: false, indentSize: 8 }]) {
    const { diagnostics, lines, code } = generateFsmCode(doc, options)
    const expected = [
      ['G1', 'g-s0', 'g', 'warning', 'mode ', '='],
      ['G1', 'g-s0', 'g', 'error', "4'b10x", '2'],
      ['S10 P2', 's0-s2', undefined, 'error', 'done ', '&&'],
    ]
    assert.equal(diagnostics.length, expected.length)
    assert.equal(diagnostics[0].line, diagnostics[1].line)
    for (const [index, issue] of diagnostics.entries()) {
      const [label, id, boxId, severity, prefix, token] = expected[index]
      const line = lines[issue.line - 1]
      assert.equal(line.number, issue.line)
      assert.equal(line.text, code.split('\n')[issue.line - 1])
      assert.equal(line.role, 'branch')
      assert.equal(issue.index, index)
      assert.ok(line.issues.includes(issue))
      assert.equal(issue.target.kind, 'edge')
      assert.equal(issue.target.id, id)
      assert.equal(issue.target.boxId, boxId)
      assert.ok(issue.message.startsWith(label + ' '))
      assert.equal(issue.severity, severity)
      assert.equal(issue.start, line.text.indexOf(prefix) + prefix.length)
      assert.equal(line.text.slice(issue.start, issue.end), token)
    }
  }
})

test('identical condition strings map to distinct graph edges and destination references', () => {
  const doc = project()
  doc.transitions = [edge('s0', 's1', 'a = b'), edge('s1', 's2', 'a = b')]
  const { diagnostics, lines } = generateFsmCode(doc)
  const branches = lines.filter((line) => line.text.includes('if (a = b)'))
  assert.equal(branches.length, 2)
  assert.equal(branches[0].text, branches[1].text)
  for (const [i, branch] of branches.entries()) {
    const assignment = lines[branch.number]
    const transition = doc.transitions[i]
    assert.equal(branch.target.id, transition.id)
    assert.equal(assignment.target.id, transition.id)
    assert.equal(diagnostics[i].target.id, transition.id)
    assert.equal(diagnostics[i].line, branch.number)
    const { id, start, end } = assignment.reference
    assert.equal(id, transition.to)
    assert.equal(assignment.text.slice(start, end), doc.states[i + 1].name)
  }
})

test('omitted globals provide graph targets even though no preview line exists', () => {
  const doc = project()
  doc.texts = [
    { id: 'disabled', text: 'no_source', sourceIds: [] },
    { id: 'unconnected', text: 'no_destination' },
  ]
  doc.transitions = [edge('disabled', 's0')]
  const { code, diagnostics } = generateFsmCode(doc)
  assert.doesNotMatch(code, /no_source|no_destination/)
  assert.deepEqual(
    diagnostics.map((issue) => issue.target),
    [
      { kind: 'edge', id: 'disabled-s0', boxId: 'disabled' },
      { kind: 'text', id: 'unconnected' },
    ],
  )
  for (const issue of diagnostics) {
    assert.equal(issue.line, undefined)
    assert.equal(issue.severity, 'warning')
    assert.match(issue.message, /omitted/)
  }
})

test('confirming or typing One Clock preserves single, fallback, masked and scoped global semantics', () => {
  const doc = project()
  doc.texts = [{ id: 'g', text: 'fault', sourceIds: ['s1'] }]
  doc.transitions = [
    edge('s0', 's1'),
    edge('s1', 's0', 'cancel'),
    edge('s1', 's2'),
    edge('s2', 's0'),
    edge('s2', 's1', 'later'),
    edge('g', 's0'),
  ]
  for (const beginEnd of [true, false]) {
    const before = generateFsmCode(doc, { beginEnd })
    const pending = before.diagnostics.filter((d) => d.message.includes('Unconfirmed One Clock'))
    assert.deepEqual(
      pending.map((d) => d.target.id),
      ['s0-s1', 's1-s2', 's2-s0'],
    )
    for (const issue of pending) assert.equal(before.lines[issue.line - 1].target.id, issue.target.id)
    for (const confirmed of [{ oneClockConfirmed: true }, { label: ' One Clock ' }]) {
      const transitions = doc.transitions.map((e) => (e.label ? e : { ...e, ...confirmed }))
      const { code, diagnostics } = generateFsmCode({ ...doc, transitions }, { beginEnd })
      assert.equal(code, before.code)
      assert.doesNotMatch(code, /One Clock/)
      assert.match(code, /else if \(\(fault\) && \(cur_state == WORK\)\)/)
      assert.equal(diagnostics.length, 1)
      assert.match(diagnostics[0].message, /Later branches cannot run/)
      assert.equal(diagnostics[0].target.id, 's2-s0')
    }
  }
})

test('an RTL override replaces only its own term, preserving descriptions and all global guards', () => {
  const doc = project()
  doc.texts = [{ id: 'g', text: 'when fault arrives', rtlCondition: 'fault', sourceIds: ['s2'] }]
  doc.transitions = [
    { ...edge('s0', 's1', 'fetch next word'), rtlCondition: 'req &&\n !busy' },
    { ...edge('g', 's0', 'Guard: enabled'), rtlCondition: 'enabled' },
    edge('s1', 's2', 'tag == "One Clock"'),
  ]
  const original = structuredClone(doc)
  const { code, warnings } = generateFsmCode(doc)
  assert.deepEqual(warnings, [])
  assert.deepEqual(doc, original)
  assert.match(code, /if \(req && !busy\)/)
  assert.ok(code.includes('else if ((fault) && (enabled) && (cur_state == DONE))'))
  assert.ok(code.includes('if (tag == "One Clock")'))
  assert.doesNotMatch(code, /when fault|Guard:|fetch next/)
  delete doc.transitions[0].rtlCondition
  const draft = generateFsmCode(doc)
  const issue = draft.diagnostics[0]
  assert.equal(issue.target.id, 's0-s1')
  assert.ok(issue.draft)
  assert.match(draft.lines[issue.line - 1].text, /if \(fetch next word\)/)
})

test('Invalid snapshots never silently replace the reset state or emit broken destinations', () => {
  const doc = project()
  const missing = generateFsmCode({ ...doc, initial: 'missing' })
  assert.equal(missing.code, '')
  assert.match(missing.error, /ST01/)
  for (const broken of [edge('s0', 'unknown'), edge('unknown', 's1')]) {
    const result = generateFsmCode({ ...doc, transitions: [broken] })
    assert.equal(result.code, '')
    assert.match(result.error, /ST04/)
  }
})

test('ST03 is an error even when RTL can show a disambiguated parameter', () => {
  const { code, diagnostics } = generateFsmCode(project(['IDLE', ' IDLE ']))
  assert.match(code, /parameter IDLE_2 /)
  assert.equal(diagnostics[0].severity, 'error')
  assert.match(diagnostics[0].message, /ST03.*IDLE_2/)
  assert.equal(diagnostics[0].target.id, 's1')
})
