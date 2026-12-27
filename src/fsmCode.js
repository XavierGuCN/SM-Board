import { checkCondition } from './fsmDiagnostics.js'
import { conditionTerms, isUnconfirmedClock } from './conditionText.js'
import { transitionRows } from './transitionRows.js'
import { highlightVerilog, isVerilogKeyword } from './verilogHighlight.js'

export const fsmDefaults = {
  current: 'cur_state',
  next: 'nxt_state',
  clock: 'i_clk_int',
  reset: 'i_rstn_sync',
}

export const indentSizes = [1, 2, 3, 4, 5, 6, 7, 8]
export const normalizeIndentSize = (value) => (indentSizes.includes(value) ? value : 2)

const identifier = (name) => /^[A-Za-z_][A-Za-z0-9_$]*$/.test(name) && !isVerilogKeyword(name)
const separator = '// ' + '='.repeat(76)
const header = (text) => [separator, '// ' + text, separator].join('\n')

function symbols(states) {
  const used = new Set()
  const names = new Map()
  for (const [index, state] of states.entries()) {
    const original = state.name.trim()
    let base = original.replace(/[^a-zA-Z0-9_$]+/g, '_')
    if (!/[a-zA-Z0-9]/.test(base)) base = 'STATE_' + index
    if (!identifier(base)) base = 'STATE_' + base
    let name = base
    let suffix = 2
    while (used.has(name)) name = base + '_' + suffix++
    used.add(name)
    names.set(state.id, name)
  }
  return names
}

// Encodings are consecutive in state-list order. Ranges therefore work even
// for custom display IDs. Keep disjoint ranges separate.
function scopeExpression(doc, row, names, current) {
  const sources = row.sourceIds
  if (sources === null) return ''
  const states = doc.states
  const runs = []
  for (let i = 0; i < states.length; i++) {
    if (!sources.has(states[i].id)) continue
    const start = i
    while (i + 1 < states.length && sources.has(states[i + 1].id)) i++
    if (start === 0 && i === states.length - 1) return ''
    const first = names.get(states[start].id)
    const last = names.get(states[i].id)
    if (start === i) runs.push(current + ' == ' + first)
    else if (start === 0) runs.push(current + ' <= ' + last)
    else if (i === states.length - 1) runs.push(current + ' >= ' + first)
    else runs.push('(' + current + ' >= ' + first + ') && (' + current + ' <= ' + last + ')')
  }
  return runs.length === 0
    ? null
    : runs.length === 1
      ? runs[0]
      : runs.map((run) => '(' + run + ')').join(' || ')
}

// Layout breaks belong to the diagram. Retain a token separator at each
// break, but leave spacing within an expression (including strings) alone.
function singleLineCondition(value) {
  let source = value.replace(/\r\n?|[\u2028\u2029]/g, '\n')
  let terminator = ''
  if (source.includes('//') || source.includes('\\')) {
    // A real // would swallow the rest of the expression and the closing
    // parenthesis. The lexer distinguishes it from // in strings or comments.
    const lines = highlightVerilog(source.trimEnd())
    const last = lines.at(-1).at(-1)
    // A Verilog escaped identifier ends at whitespace, not at ")".
    if (last?.kind === 'plain' && /\\\S+$/.test(last.text)) terminator = ' '
    source = lines
      .map((tokens, i) => {
        const line = tokens
          .map(({ text, lineComment }) =>
            lineComment ? '/* ' + text.slice(2).trim().replaceAll('*/', '* /') + ' */' : text,
          )
          .join('')
        // A backslash-newline inside a string continues the same literal.
        if (i < lines.length - 1 && tokens.at(-1)?.kind === 'string' && line.endsWith('\\'))
          return line.slice(0, -1)
        return line + '\n'
      })
      .join('')
  }
  return (
    source
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join(' ') + terminator
  )
}

// Offsets are relative to the generated expression, including parens around
// each global term. Identical expressions may belong to different edges.
function condition(row, scope, label) {
  const terms = conditionTerms(row.edge, row.box).map(singleLineCondition)
  const wrap = terms.length + Number(!!scope) > 1
  const issues = []
  let text = ''
  for (const term of terms) {
    if (text) text += ' && '
    if (wrap) text += '('
    for (const issue of checkCondition(term)) {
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
  return { text: text || "1'b1", issues }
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
    const line = write(prefix + (expr ? expr.text + ')' : '') + (beginEnd ? ' begin' : ''), target, 'branch')
    for (const issue of expr?.issues ?? []) {
      report({ ...issue, start: prefix.length + issue.start, end: prefix.length + issue.end }, line)
    }
    if (dest) assign(depth + 1, lhs, dest, target)
    else write(indent + unit + lhs + ';', target)
    if (beginEnd) write(indent + 'end', target)
    return line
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
  return { write, report, startPart, assign, branch, result }
}

function checkClock(out, row, label, line) {
  if (isUnconfirmedClock(row.edge, row.box)) {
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
  const initial = names.has(doc.initial) ? doc.initial : doc.states[0].id
  const bits = Math.max(1, Math.ceil(Math.log2(names.size)))
  const width = Array.from(names.values()).reduce((n, name) => Math.max(n, name.length), 7)
  const out = emitter(unit, options.beginEnd !== false, names)
  out.write('// ================ State parameters')
  for (const [index, state] of doc.states.entries()) {
    const name = names.get(state.id)
    const prefix = 'parameter '
    const line = out.write(
      prefix +
        name.padEnd(Math.max(25, width)) +
        ' = ' +
        bits +
        "'h" +
        index.toString(16).toUpperCase() +
        ';',
      stateTarget(state.id),
      'parameter',
    )
    if (name !== state.name.trim()) {
      out.report(
        {
          message: state.code + ' uses ' + name + ' as its unique Verilog identifier.',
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
  const resetTest = reset + " == 1'b0"
  const lhs = current + ' <= '
  const first = globals[0]
  const resetRow =
    first?.edge?.to === initial &&
    scopeExpression(doc, first, names, current) === '' &&
    condition(first, '', first.priority).text === resetTest
      ? first
      : null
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
    const scope = scopeExpression(doc, row, names, current)
    const target = edgeTarget(row)
    if (scope === null) {
      out.report({ message: row.priority + ' has no source states and was omitted.' }, null, target)
      continue
    }
    const expr = condition(row, scope, row.priority)
    const line = out.branch(1, 'else if', expr, lhs, row.edge.to, target)
    checkClock(out, row, row.priority, line)
    if (row.oneClock && !scope)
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
  out.startPart('FSM Part 3 - Output logic (reserved)')
  return out.result()
}
