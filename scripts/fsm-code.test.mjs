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
  assert.equal(outputs.split('\n')[1], '// FSM Part 3 - Output logic (Beta) (reserved)')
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
  assert.match(seq, /else if \(fault\) begin\s+cur_state <= IDLE;\s+end\s+else if \(pause\)/)
  assert.match(comb, /if \(skip\) begin\s+nxt_state = DONE;\s+end\s+else if \(start\)/)
  assert.doesNotMatch(comb, /\b(fault|pause)\b/)
  assert.doesNotMatch(seq, /start|skip/)
})

test('a fixed list of every state stays explicit while From all states needs no register test', () => {
  const doc = project(['IDLE', 'WORK'])
  doc.states.forEach((state, i) => (state.code = 'S' + i))
  doc.texts = [
    { id: 'g', text: 'fault || timeout' },
    { id: 'm', text: 'retry', sourceIds: ['s1', 's0'] },
  ]
  doc.transitions = [edge('g', 's0', 'enabled'), edge('m', 's1')]
  const seq = generateFsmCode(doc, { current: 'state_q' }).parts[1]
  assert.ok(seq.includes('else if ((fault || timeout) && (enabled)) begin'))
  assert.ok(seq.includes('else if ((retry) && ((state_q == IDLE) || (state_q == WORK))) begin'))
})

test('following includes each destination for a free box, or its own anchor when pinned', () => {
  const doc = project(['IDLE', 'WORK', 'DONE', 'STOP'])
  doc.states.forEach((state, i) => (state.code = 'S' + i))
  doc.texts = [{ id: 'g', text: 'error || timeout', sourceMode: 'following' }]
  doc.transitions = [edge('g', 's3', 'enabled'), edge('g', 's2')]
  const register = () => generateFsmCode(doc, { current: 'state_q' }).parts[1]
  const free = register()
  assert.ok(free.includes('else if ((error || timeout) && (enabled) && (state_q >= STOP))'))
  assert.ok(free.includes('else if ((error || timeout) && (state_q >= DONE))'))
  doc.texts[0].anchor = { id: 's1', ax: -1, ay: 0, dx: 0, dy: 0 }
  const pinned = register()
  assert.match(pinned, /\(enabled\) && \(state_q >= WORK\)\) begin\s+state_q <= STOP;/)
  assert.match(pinned, /\(error \|\| timeout\) && \(state_q >= WORK\)\) begin\s+state_q <= DONE;/)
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
   else if (fault)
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

test('diagram text gets one trailing TODO per branch without shifting diagnostic targets', () => {
  const doc = project()
  doc.texts = [{ id: 'g', text: '等待复位', sourceIds: ['s1'] }]
  doc.transitions = [
    edge('g', 's0', 'When abort requested'),
    edge('s0', 's1', 'ok'),
    edge('s0', 's2', '(ready | retry) &\n  wait_2ms after (req == 0)'),
    edge('s1', 's0', 'ready = 1'),
    edge('s1', 's2', 'a ||'),
    edge('s2', 's0', 'flag && tag == "after data fetch" // 等待复位'),
  ]
  const original = structuredClone(doc)
  for (const beginEnd of [true, false]) {
    const { code, lines, diagnostics } = generateFsmCode(doc, { beginEnd })
    const reminder = ' // SM-Board-Todo: Looks like diagram text. Enter an RTL condition in the inspector.'
    const suffix = (beginEnd ? ' begin' : '') + reminder
    assert.deepEqual(
      code
        .split('\n')
        .filter((s) => s.includes('SM-Board-Todo'))
        .map((s) => s.trim()),
      [
        'else if ((等待复位) && (When abort requested) && (cur_state == WORK))' + suffix,
        'else if ((ready | retry) & wait_2ms after (req == 0))' + suffix,
      ],
    )
    const issues = diagnostics.filter((d) => d.rule === 'RT03')
    assert.deepEqual(
      issues.map((d) => d.target.id),
      ['g-s0', 'g-s0', 's0-s2'],
    )
    assert.deepEqual(
      issues.map((d) => lines[d.line - 1].text.slice(d.start, d.end)),
      ['等待复位', 'abort', 'after'],
    )
    assert.equal(lines.map((line) => line.text).join('\n') + '\n', code)
    assert.deepEqual(doc, original)
  }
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

function withOutputs() {
  const doc = project(['IDLE', 'STANDBY', 'WAIT_ACK', 'FAULT'])
  doc.signals = [
    {
      id: 'w',
      kind: 'counter',
      name: 'watchdogtimer',
      width: 16,
      defaultValue: '7',
      resetCondition: 'reset_counter &&\n ready',
    },
    { id: 'e', name: 'o_ena', width: 1, defaultValue: '0' },
  ]
  doc.states.forEach((state, i) => {
    state.values = { w: ['Reset', 'Increment', 'Hold', 'Complex Behav'][i], e: ['0', '1', '', 'Hold'][i] }
  })
  doc.states[3].outputNotes = { w: '等待应答\r\nend // unfinished\u2028`include "test.sv"\n*/ output = 1;' }
  return doc
}

test('Part 3 emits synchronous counters and registered outputs with reset priority and safe TODO branches', () => {
  const doc = withOutputs()
  const original = structuredClone(doc)
  for (const beginEnd of [true, false]) {
    const result = generateFsmCode(doc, {
      current: 'state_q',
      clock: 'clk_ref',
      reset: 'por_n',
      indentSize: 3,
      beginEnd,
    })
    const { code, parts, lines, diagnostics } = result
    const logic = parts[3]
    assert.equal(logic.split('\n')[1], '// FSM Part 3 - Output logic (Beta)')
    assert.equal(result.error, '')
    assert.equal(lines.map((line) => line.text).join('\n') + '\n', code)
    assert.equal(logic.match(/always @\(posedge clk_ref or negedge por_n\) begin/g).length, 2)
    assert.match(logic, /reg \[15:0\] watchdogtimer;\nreg o_ena;/)
    const block = beginEnd ? ' begin' : ''
    const reset = logic.indexOf("if (por_n == 1'b0)" + block + "\n      watchdogtimer <= 16'd7;")
    const clear = logic.indexOf(
      'else if (reset_counter && ready)' + block + "\n      watchdogtimer <= 16'd7;",
    )
    const count = logic.indexOf(
      'else if (state_q == STANDBY)' + block + "\n      watchdogtimer <= watchdogtimer + 16'd1;",
    )
    assert.ok(reset > 0 && clear > reset && count > clear)
    assert.ok(logic.includes('else if (state_q == IDLE)' + block + "\n      watchdogtimer <= 16'd7;"))
    assert.ok(logic.includes('else if (state_q == STANDBY)' + block + "\n      o_ena <= 1'b1;"))
    const simple = logic.slice(logic.indexOf('// FSM Output - o_ena'))
    assert.doesNotMatch(simple, /state_q == IDLE|o_ena <= o_ena;/)
    assert.equal(simple.match(/o_ena <= 1'b0;/g).length, 1)
    assert.ok(logic.includes('else' + block + '\n      watchdogtimer <= watchdogtimer;'))
    assert.doesNotMatch(logic, /state_q == WAIT_ACK|\t|\r|\u2028/)
    const placeholder = logic.slice(
      logic.indexOf('else if (state_q == FAULT)'),
      logic.indexOf('   else' + block + '\n      watchdogtimer <= watchdogtimer;'),
    )
    assert.match(placeholder, /^else if \(state_q == FAULT\) begin\n +\/\/ TODO:/)
    assert.match(
      placeholder,
      /\/\/ 等待应答\n +\/\/ end \/\/ unfinished\n +\/\/ `include "test.sv"\n +\/\/ \*\/ output = 1;/,
    )
    assert.doesNotMatch(placeholder, /watchdogtimer <=/)
    assert.equal(diagnostics.length, 1)
    assert.deepEqual(diagnostics[0].target, { kind: 'state', id: 's3', signalId: 'w' })
    assert.match(lines[diagnostics[0].line - 1].text, /TODO/)
    assert.deepEqual(lines.find((l) => l.text.includes('watchdogtimer +')).target, {
      kind: 'state',
      id: 's1',
      signalId: 'w',
    })
  }
  assert.deepEqual(doc, original)
})

test('Legacy expressions and explicit literals are preserved, prose and unsafe statements are only comments', () => {
  const doc = withOutputs()
  doc.signals[0].resetCondition = 'reset counter now'
  doc.signals[0].defaultValue = "16'h00CA"
  doc.states[0].values = { w: "amount +\n16'd1 // note", e: 'X' }
  doc.states[1].values = { w: 'count from zero', e: 'Z' }
  doc.states[2].values = { w: '1; force watchdogtimer = 7', e: 'Complex Behav' }
  doc.states[2].outputNotes = { e: "determine output\r\no_ena <= 1'b1;" }
  doc.states[3].values = { w: "16'h0001", e: 'Hold' }
  const { parts, diagnostics } = generateFsmCode(doc)
  const logic = parts[3]
  assert.ok(logic.includes("watchdogtimer <= amount + 16'd1 /* note */;"))
  assert.ok(logic.includes("watchdogtimer <= 16'h00CA;"))
  assert.ok(logic.includes("watchdogtimer <= 16'h0001;"))
  assert.ok(logic.includes("o_ena <= 1'bx;"))
  assert.ok(logic.includes("o_ena <= 1'bz;"))
  const executable = logic
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n')
  assert.doesNotMatch(executable, /reset counter now|count from zero|force|determine output|o_ena <= 1'b1/)
  assert.equal(diagnostics.length, 4)
})

test('Output names cannot shadow state, clock or sibling registers, even with custom settings', () => {
  const doc = withOutputs()
  for (const name of ['IDLE', 'o_ena', 'clk_sys', 'invalid name', 'always']) {
    doc.signals.push({ id: name, name, width: 1, defaultValue: '0' })
  }
  const { parts, warnings } = generateFsmCode(doc, { clock: 'clk_sys' })
  assert.equal(warnings.filter((w) => /signal name/.test(w)).length, 5)
  assert.equal(parts[3].match(/reg o_ena;/g).length, 1)
  assert.doesNotMatch(parts[3], /reg (?:IDLE|clk_sys|invalid name|always);/)
})

test('Large matrices keep compact consecutive values and never expose partial output logic', () => {
  const doc = project(Array.from({ length: 400 }, (_, i) => 'STATE_' + i))
  doc.states.forEach((s, i) => {
    s.code = 'S' + i
  })
  doc.signals = Array.from({ length: 50 }, (_, i) => ({
    id: 'o' + i,
    name: 'o_' + i,
    width: 1,
    defaultValue: '0',
  }))
  const grouped = generateFsmCode(doc)
  assert.ok(grouped.parts[3].includes('(cur_state == STATE_1) || (cur_state == STATE_2)'))
  assert.equal(grouped.parts[3].match(/o_49 <= 1'b0;/g).length, 2)
  assert.doesNotMatch(grouped.parts[3], /o_49 <= o_49;/)
  const firstGroup = grouped.lines.find((line) => line.target?.stateIds)
  assert.equal(firstGroup.target.signalId, 'o0')
  const ids = doc.states.slice(1).map((state) => state.id)
  assert.deepEqual(firstGroup.target.stateIds, ids)
  const rows = grouped.lines.filter((l) => l.target === firstGroup.target && l.role === 'branch')
  assert.deepEqual(
    rows.flatMap((l) => l.references.map((r) => r.id)),
    ids,
  )
  for (const row of rows) {
    assert.ok(row.text.length <= 100)
    for (const ref of row.references) {
      assert.equal(row.text.slice(ref.start, ref.end), 'STATE_' + ref.id.slice(1))
    }
  }
  for (const s of doc.states)
    s.values = Object.fromEntries(doc.signals.map(({ id }) => [id, 'Complex Behav']))
  const huge = generateFsmCode(doc)
  assert.deepEqual(huge.parts.slice(0, 3), grouped.parts.slice(0, 3))
  assert.equal(huge.diagnostics.length, 1)
  assert.match(huge.parts[3], /Output logic omitted/)
  assert.doesNotMatch(huge.parts[3], /always|reg o_/)
})

test('Counter-only presets cannot leak identifiers into a converted output. Lowercase hold keeps the register.', () => {
  const doc = withOutputs()
  doc.signals[0].kind = 'output'
  doc.states[3].values.w = 'hold'
  const { lines, parts, diagnostics } = generateFsmCode(doc)
  assert.doesNotMatch(parts[3], /<= (?:Increment|Reset|hold)|reset_counter/)
  assert.equal(diagnostics.length, 2)
  assert.equal(lines.find((l) => l.role === 'output-declaration').target.id, 'w')
  const hold = lines.find((l) => l.role === 'output-hold' && l.target.id === 'w')
  assert.equal(hold.target.kind, 'signal')
  assert.match(hold.text, /^always @/)
  assert.doesNotMatch(parts[3], /watchdogtimer <= watchdogtimer;/)
})

test('Part 3 skips proven 0/1 holds and reacts to new paths even if doc is edited in place', () => {
  const doc = project(['IDLE', 'READY', 'ACTIVE', 'DONE'])
  doc.signals = [{ id: 'q', name: 'o_en', width: 1, defaultValue: '0' }]
  doc.states.forEach((s, i) => {
    s.values = { q: i < 2 ? '0' : '1' }
    if (i) doc.transitions.push(edge(doc.states[i - 1].id, s.id, 'One Clock'))
  })
  const first = generateFsmCode(doc).parts[3]
  assert.match(first, /else if \(cur_state == ACTIVE\) begin\s+o_en <= 1'b1;/)
  assert.doesNotMatch(first, /IDLE|READY|DONE|o_en <= o_en/)
  doc.transitions.push(edge('s3', 's0', 'One Clock'))
  const second = generateFsmCode(doc).parts[3]
  assert.match(second, /else if \(cur_state == IDLE\) begin\s+o_en <= 1'b0;/)
  assert.doesNotMatch(second, /READY|DONE|o_en <= o_en/)
})

test('Part 3 groups set actions by bit across other values and keeps unrelated actions intact', () => {
  const values = ['0', '1', '0', 'Hold', "8'h01", 'X', 'Z', 'data[3]', 'Complex Behav', "1'b0"]
  const doc = project(values.map((_, i) => 'STEP_' + i))
  doc.signals = [{ id: 'q', name: 'o_q', width: 8, defaultValue: '1' }]
  doc.states.forEach((s, i) => {
    s.values = { q: values[i] }
  })
  doc.states[8].outputNotes = { q: 'Await grant' }
  const { parts, lines } = generateFsmCode(doc)
  const rtl = parts[3]
  assert.equal(rtl.match(/o_q <= 8'd1;/g).length, 2)
  assert.equal(rtl.match(/o_q <= 8'd0;/g).length, 1)
  const forValue = (v) => lines.find((l) => l.text.includes('o_q <= ' + v + ';') && l.target.signalId)
  assert.deepEqual(forValue("8'd1").target.stateIds, ['s1', 's4'])
  assert.deepEqual(forValue("8'd0").target.stateIds, ['s0', 's2', 's9'])
  assert.equal(forValue("8'bx").target.id, 's5')
  assert.equal(forValue("8'bz").target.id, 's6')
  assert.equal(forValue('data[3]').target.id, 's7')
  assert.match(rtl, /STEP_8\) begin\s+\/\/ TODO:.*\s+\/\/ Await grant/)
  assert.doesNotMatch(rtl, /STEP_3|o_q <= o_q/)
})
