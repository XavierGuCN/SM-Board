import { sourceSet } from './conditionSources.js'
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

function symbols(states, warnings) {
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
    if (name !== original) warnings.push(state.code + ' uses ' + name + ' as its unique Verilog identifier.')
    used.add(name)
    names.set(state.id, name)
  }
  return names
}

// Encodings are consecutive in state-list order. Ranges therefore work even
// for custom display IDs. Keep disjoint ranges separate.
function scopeExpression(doc, row, names, current) {
  const sources = sourceSet(doc, row.box, row.edge.to)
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

function condition(row, scope, warnings, state) {
  const expressions = [row.box?.text, row.edge.label].filter((v) => v?.trim())
  const terms = expressions.map((value) => {
    if (/(^|[^=!<>])=(?!=)/.test(value))
      warnings.push(
        (state ? state.code + ' ' : '') +
          row.priority +
          ' contains a single "=". Check the condition before synthesis.',
      )
    return singleLineCondition(value)
  })
  if (scope) terms.push(scope)
  if (!terms.length) return "1'b1"
  return terms.length === 1 ? terms[0] : terms.map((term) => '(' + term + ')').join(' && ')
}

function branch(unit, depth, keyword, expr, assignment) {
  const indent = unit.repeat(depth)
  return [
    indent + keyword + (expr ? ' (' + expr + ')' : '') + ' begin',
    indent + unit + assignment + ';',
    indent + 'end',
  ].join('\n')
}

function stateLogic(section, names, next, warnings, unit) {
  const indent = unit.repeat(3)
  const { state, outgoing } = section
  const hold = next + ' = ' + names.get(state.id)
  if (!outgoing.length) return indent + hold + ';'
  const lines = []
  for (const [i, row] of outgoing.entries()) {
    const assign = next + ' = ' + names.get(row.edge.to)
    if (row.oneClock && i === outgoing.length - 1) {
      // One Clock is unconditional. It is a direct assignment or the final else.
      lines.push(i ? branch(unit, 3, 'else', '', assign) : indent + assign + ';')
      return lines.join('\n')
    }
    if (row.oneClock)
      warnings.push(state.code + ' ' + row.priority + ' is unconditional. Later branches cannot run.')
    lines.push(branch(unit, 3, i ? 'else if' : 'if', condition(row, '', warnings, state), assign))
  }
  lines.push(branch(unit, 3, 'else', '', hold))
  return lines.join('\n')
}

export function generateFsmCode(doc, options = {}) {
  const warnings = []
  const invalid = (error) => ({ code: '', parts: [], warnings: [], error })
  if (!doc.states.length) return invalid('Add a state to generate FSM code.')
  const unit = ' '.repeat(normalizeIndentSize(options.indentSize))
  const names = symbols(doc.states, warnings)
  const used = new Set(names.values())
  const inputs = {}
  for (const [key, fallback] of Object.entries(fsmDefaults)) {
    const value = options[key]?.trim() || fallback
    if (!identifier(value)) return invalid('Use a valid, non-reserved Verilog identifier for ' + key + '.')
    if (used.has(value)) return invalid('“' + value + '” is already in use. Choose a different name.')
    used.add(value)
    inputs[key] = value
  }
  const { current, next, clock, reset } = inputs
  const { globals, sections } = transitionRows(doc)
  const initial = names.get(doc.initial) ?? names.get(doc.states[0].id)
  const bits = Math.max(1, Math.ceil(Math.log2(names.size)))
  const width = Array.from(names.values()).reduce((n, name) => Math.max(n, name.length), 7)
  const encoding = Array.from(
    names.values(),
    (name, index) =>
      'parameter ' +
      name.padEnd(Math.max(25, width)) +
      ' = ' +
      bits +
      "'h" +
      index.toString(16).toUpperCase() +
      ';',
  )
  const reg = 'reg  [' + (bits - 1) + ':0]'
  const declarations = [
    '// ================ State parameters',
    ...encoding,
    '',
    reg.padEnd(28) + current.padEnd(32) + ';',
    reg.padEnd(28) + next.padEnd(32) + ';',
  ]

  const resetTest = reset + " == 1'b0"
  const sequential = [
    header('FSM Part 1 - State register and global conditions'),
    'always @(posedge ' + clock + ' or negedge ' + reset + ') begin',
    branch(unit, 1, 'if', resetTest, current + ' <= ' + initial),
  ]
  for (const row of globals) {
    if (!row.edge) {
      warnings.push('A global condition has no destination and was omitted.')
      continue
    }
    const scope = scopeExpression(doc, row, names, current)
    if (scope === null) {
      warnings.push(row.priority + ' has no source states and was omitted.')
      continue
    }
    const test = condition(row, scope, warnings)
    const target = names.get(row.edge.to)
    // A diagram may already express the asynchronous reset as G1.
    if (row.priority === 'G1' && test === resetTest && target === initial) continue
    if (row.oneClock && !scope)
      warnings.push(row.priority + ' is unconditional and overrides all lower priorities.')
    sequential.push(branch(unit, 1, 'else if', test, current + ' <= ' + target))
  }
  sequential.push(branch(unit, 1, 'else', '', current + ' <= ' + next), 'end')

  const combinational = [
    header('FSM Part 2 - Next-state logic'),
    'always @(*) begin',
    unit + 'case (' + current + ')',
  ]
  for (const section of sections) {
    combinational.push(
      unit.repeat(2) + names.get(section.state.id).padEnd(width) + ': begin',
      stateLogic(section, names, next, warnings, unit),
      unit.repeat(2) + 'end',
    )
  }
  combinational.push(
    unit.repeat(2) + 'default'.padEnd(width) + ': begin',
    unit.repeat(3) + next + ' = ' + initial + ';',
    unit.repeat(2) + 'end',
    unit + 'endcase',
    'end',
  )
  const outputs = [header('FSM Part 3 - Output logic (reserved)')]
  const parts = [declarations, sequential, combinational, outputs].map((lines) => lines.join('\n'))
  return { code: parts.join('\n\n') + '\n', parts, warnings, error: '' }
}
