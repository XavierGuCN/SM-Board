import { checkCondition } from './fsmDiagnostics.js'
import { outputLogic } from './fsmOutputs.js'
import { transitionRows } from './transitionRows.js'
import {
  defaultReset,
  identifier,
  symbols,
  mergedReset,
  resetExpression,
  singleLineCondition,
} from './fsmSemantics.js'
import { formatCode, resolveEncoding } from './stateEncoding.js'

export const fsmDefaults = {
  current: 'cur_state',
  next: 'nxt_state',
  clock: 'i_clk_int',
  reset: defaultReset,
}

export const indentSizes = [1, 2, 3, 4, 5, 6, 7, 8]
export const normalizeIndentSize = (value) => (indentSizes.includes(value) ? value : 2)

const separator = '// ' + '='.repeat(76)
const header = (text) => [separator, '// ' + text, separator].join('\n')

// Binary and One-hot use the designer's encoded threshold even with manual IDs.
// Gray, Custom and fixed selections use the exact list of source states.
function scopeExpression(row, names, current, mode) {
  if (row.sourceIds === null) return ''
  if (!row.sourceIds.size) return null
  if (row.box.sourceMode === 'following' && (mode === 'binary' || mode === 'one-hot')) {
    const start = row.box.anchor?.id ?? row.edge.to
    return current + ' >= ' + names.get(start)
  }
  const tests = []
  for (const [id, name] of names) {
    if (row.sourceIds.has(id)) tests.push(current + ' == ' + name)
  }
  if (!tests.length) return null
  return tests.length === 1 ? tests[0] : tests.map((test) => '(' + test + ')').join(' || ')
}

// Offsets are relative to the generated expression, including parens around
// each global term. Identical expressions may belong to different edges.
function condition(row, scope, label) {
  const terms = row.terms.map(singleLineCondition)
  const wrap = terms.length + Number(!!scope) > 1
  const issues = []
  let text = ''
  let todo = ''
  for (const term of terms) {
    if (text) text += ' && '
    if (wrap) text += '('
    for (const issue of checkCondition(term)) {
      // A global box and its guard can both contain prose. Keep each
      // diagnostic location, but add only one reminder to the branch.
      if (issue.rule === 'RT03') todo = issue.message
      issues.push({
        ...issue,
        draft: true,
        message: label + ' · ' + issue.message,
        start: text.length + issue.start,
        end: text.length + issue.end,
      })
    }
    text += term
    if (wrap) text += ')'
  }
  if (scope) text += text ? ' && (' + scope + ')' : scope
  return { text: text || "1'b1", issues, todo }
}

const stateTarget = (id) => ({ kind: 'state', id })
const edgeTarget = (row) => ({ kind: 'edge', id: row.edge.id, boxId: row.box?.id })

// Record the source object as each line is emitted. No name or condition
// matching is needed when the user changes indentation or removes blocks.
function emitter(unit, beginEnd, names) {
  const lines = []
  const diagnostics = []
  const sections = [0]
  function write(text, target, role) {
    const line = { number: lines.length + 1, text, target, role }
    lines.push(line)
    return line
  }
  function report(issue, line, target = line?.target) {
    const diagnostic = {
      severity: 'warning',
      ...issue,
      line: line?.number,
      target,
      index: diagnostics.length,
    }
    diagnostics.push(diagnostic)
    if (line) (line.issues ??= []).push(diagnostic)
  }
  function startPart(title) {
    write('')
    sections.push(lines.length)
    for (const text of header(title).split('\n')) write(text)
  }
  function assign(depth, lhs, dest, target) {
    const prefix = unit.repeat(depth) + lhs
    const name = names.get(dest)
    const line = write(prefix + name + ';', target, 'assignment')
    line.reference = { id: dest, start: prefix.length, end: prefix.length + name.length }
    return line
  }
  function branch(depth, keyword, expr, lhs, dest, target) {
    const indent = unit.repeat(depth)
    const prefix = indent + keyword + (expr ? ' (' : '')
    let suffix = (expr ? ')' : '') + (beginEnd ? ' begin' : '')
    if (expr?.todo) suffix += ' // SM-Board-Todo: ' + expr.todo
    const rows = expr?.rows ?? [{ text: expr?.text ?? '' }]
    let line
    for (const [i, row] of rows.entries()) {
      const lead = i ? ' '.repeat(prefix.length) : prefix
      const tail = i === rows.length - 1 ? suffix : ' ||'
      const emitted = write(lead + row.text + tail, target, 'branch')
      if (row.references) {
        emitted.references = row.references.map(({ id, start, end }) => ({
          id,
          start: lead.length + start,
          end: lead.length + end,
        }))
      }
      line ??= emitted
    }
    for (const issue of expr?.issues ?? []) {
      report({ ...issue, start: prefix.length + issue.start, end: prefix.length + issue.end }, line)
    }
    if (dest) assign(depth + 1, lhs, dest, target)
    else write(indent + unit + lhs + ';', target)
    if (beginEnd) write(indent + 'end', target)
    return line
  }
  // The code viewer builds a highlighted DOM for every line. If a matrix
  // expands beyond the preview budget, omit Part 3 as a whole and explicitly
  // flag it. Never leave partial assignments or discard Parts 1 and 2.
  function outputBudget() {
    const start = lines.length
    const before = diagnostics.length
    let cursor = start
    let remaining = 2 * 1024 * 1024
    return () => {
      while (cursor < lines.length) remaining -= lines[cursor++].text.length + 1
      if (lines.length - start <= 40000 && remaining >= 0) return true
      lines.length = start
      diagnostics.length = before
      const message = 'Output logic omitted. This project exceeds the Part 3 preview limit.'
      report({ severity: 'error', message }, write('// ' + message))
      return false
    }
  }
  function result() {
    const parts = sections.map((start, i) =>
      lines
        .slice(start, sections[i + 1] === undefined ? lines.length : sections[i + 1] - 1)
        .map((line) => line.text)
        .join('\n'),
    )
    return {
      code: parts.join('\n\n') + '\n',
      parts,
      sections,
      lines,
      diagnostics,
      warnings: diagnostics.map((item) => item.message),
      error: '',
    }
  }
  return { write, report, startPart, assign, branch, outputBudget, result }
}

function checkClock(out, row, label, line) {
  if (row.unconfirmed) {
    out.report(
      { message: label + ' · Unconfirmed One Clock. Verify that no additional condition is needed.' },
      line,
    )
  }
}

function stateLogic(out, { state, outgoing }, next) {
  const lhs = next + ' = '
  const hold = stateTarget(state.id)
  if (!outgoing.length) return out.assign(3, lhs, state.id, hold)
  for (const [i, row] of outgoing.entries()) {
    const target = edgeTarget(row)
    const label = state.code + ' ' + row.priority
    if (row.oneClock && i === outgoing.length - 1) {
      const line = i
        ? out.branch(3, 'else', null, lhs, row.edge.to, target)
        : out.assign(3, lhs, row.edge.to, target)
      checkClock(out, row, label, line)
      return
    }
    const expr = condition(row, '', label)
    const line = out.branch(3, i ? 'else if' : 'if', expr, lhs, row.edge.to, target)
    checkClock(out, row, label, line)
    if (row.oneClock) out.report({ message: label + ' is unconditional. Later branches cannot run.' }, line)
  }
  out.branch(3, 'else', null, lhs, state.id, hold)
}

export function generateFsmCode(doc, options = {}) {
  const invalid = (error, errorField) => ({
    code: '',
    parts: [],
    sections: [],
    lines: [],
    diagnostics: [],
    warnings: [],
    error,
    errorField,
  })
  if (!doc.states.length) return invalid('Add a state to generate FSM code.')
  const { width: bits, values, issues, mode } = resolveEncoding(doc)
  if (issues.length) {
    const { ids, rule, message } = issues[0]
    const codes = new Map(doc.states.map((state) => [state.id, state.code]))
    const detail = ids.length ? ' ' + ids.map((id) => codes.get(id)).join(', ') : ''
    return { ...invalid(rule + detail + ' · ' + message, 'encoding'), encodingTarget: ids[0] }
  }
  // Restored browser snapshots can predate strict project validation.
  // Never silently replace a broken reset reference with the first row.
  const initial = doc.initial
  if (!values.has(initial)) return invalid('ST01 · Select a valid initial state.')
  if (values.size !== doc.states.length) return invalid('ST02 · Duplicate internal state ID.')
  const boxes = new Set(doc.texts.filter((box) => box.role !== 'note').map((box) => box.id))
  if (doc.transitions.some(({ from, to }) => !values.has(to) || (!values.has(from) && !boxes.has(from))))
    return invalid('ST04 · Invalid transition endpoint. Check the connected states.')

  const unit = ' '.repeat(normalizeIndentSize(options.indentSize))
  const names = symbols(doc.states)
  const used = new Set(names.values())
  const inputs = {}
  for (const [key, fallback] of Object.entries(fsmDefaults)) {
    const value = options[key]?.trim() || fallback
    if (!identifier(value))
      return invalid('Use a valid, non-reserved Verilog identifier for ' + key + '.', key)
    if (used.has(value)) return invalid('“' + value + '” is already in use. Choose a different name.', key)
    used.add(value)
    inputs[key] = value
  }
  const { current, next, clock, reset } = inputs
  const { globals, sections } = transitionRows(doc)
  const width = Array.from(names.values()).reduce((n, name) => Math.max(n, name.length), 7)
  const out = emitter(unit, options.beginEnd !== false, names)
  const declared = new Set()
  const radix = mode === 'gray' ? 'bin' : 'hex'
  out.write('// ================ State parameters')
  for (const state of doc.states) {
    const name = names.get(state.id)
    const prefix = 'parameter '
    const line = out.write(
      prefix + name.padEnd(Math.max(25, width)) + ' = ' + formatCode(values.get(state.id), bits, radix) + ';',
      stateTarget(state.id),
      'parameter',
    )
    const original = state.name.trim()
    const duplicate = declared.has(original)
    declared.add(original)
    if (name !== original) {
      const alias = state.code + ' uses ' + name + ' as its unique Verilog identifier.'
      out.report(
        {
          severity: duplicate ? 'error' : 'warning',
          message: duplicate ? 'ST03 · Duplicate state name. ' + alias : alias,
          start: prefix.length,
          end: prefix.length + name.length,
        },
        line,
      )
    }
  }
  const reg = 'reg [' + (bits - 1) + ':0] '
  out.write('')
  out.write(reg + current + ';')
  out.write(reg + next + ';')

  out.startPart('FSM Part 1 - State register and global conditions')
  out.write('always @(posedge ' + clock + ' or negedge ' + reset + ') begin')
  const resetTest = resetExpression(reset)
  const lhs = current + ' <= '
  const first = globals[0]
  const resetRow = mergedReset(doc, first, reset) ? first : null
  out.branch(
    1,
    'if',
    { text: resetTest },
    lhs,
    initial,
    resetRow ? edgeTarget(resetRow) : stateTarget(initial),
  )
  for (const row of globals) {
    if (row === resetRow) continue
    if (!row.edge) {
      out.report({ message: 'A global condition has no destination and was omitted.' }, null, {
        kind: 'text',
        id: row.box.id,
      })
      continue
    }
    const scope = scopeExpression(row, names, current, mode)
    const target = edgeTarget(row)
    if (scope === null) {
      out.report({ message: row.priority + ' has no source states and was omitted.' }, null, target)
      continue
    }
    const expr = condition(row, scope, row.priority)
    const line = out.branch(1, 'else if', expr, lhs, row.edge.to, target)
    checkClock(out, row, row.priority, line)
    if (row.oneClock && (row.sourceIds == null || doc.states.every((state) => row.sourceIds.has(state.id))))
      out.report({ message: row.priority + ' is unconditional and overrides all lower priorities.' }, line)
  }
  out.branch(1, 'else', null, lhs + next)
  out.write('end')
  out.startPart('FSM Part 2 - Next-state logic')
  out.write('always @(*) begin')
  out.write(unit + 'case (' + current + ')')
  for (const section of sections) {
    const target = stateTarget(section.state.id)
    out.write(unit.repeat(2) + names.get(target.id).padEnd(width) + ': begin', target, 'case')
    stateLogic(out, section, next)
    out.write(unit.repeat(2) + 'end', target)
  }
  out.write(unit.repeat(2) + 'default'.padEnd(width) + ': begin', stateTarget(initial))
  out.assign(3, next + ' = ', initial, stateTarget(initial))
  out.write(unit.repeat(2) + 'end', stateTarget(initial))
  out.write(unit + 'endcase')
  out.write('end')
  outputLogic(out, doc, inputs, unit, names, used)
  return out.result()
}
