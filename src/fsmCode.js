import { sourceSet } from './conditionSources.js'
import { transitionRows } from './transitionRows.js'
import { isVerilogKeyword } from './verilogHighlight.js'

export const fsmDefaults = {
  current: 'cur_state',
  next: 'nxt_state',
  clock: 'i_clk_int',
  reset: 'i_rstn_sync',
}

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

function condition(row, scope, warnings, state) {
  const expressions = [row.box?.text, row.edge.label].filter((v) => v?.trim())
  // Never reinterpret the author's expression, including multiline HDL.
  // End a trailing line comment before appending generated punctuation.
  const terms = expressions.map((value) => {
    if (/(^|[^=!<>])=(?!=)/.test(value))
      warnings.push(
        (state ? state.code + ' ' : '') +
          row.priority +
          ' contains a single "=". Check the condition before synthesis.',
      )
    return /\/\/[^\n]*$/.test(value) ? value + '\n' : value
  })
  if (scope) terms.push(scope)
  if (!terms.length) return "1'b1"
  return terms.length === 1 ? terms[0] : terms.map((term) => '(' + term + ')').join(' && ')
}

function branch(indent, keyword, expr, assignment) {
  return [
    indent + keyword + (expr ? ' (' + expr + ')' : '') + ' begin',
    indent + '    ' + assignment + ';',
    indent + 'end',
  ].join('\n')
}

function stateLogic(section, names, next, warnings) {
  const { state, outgoing } = section
  const hold = next + ' = ' + names.get(state.id)
  if (!outgoing.length) return '            ' + hold + ';'
  const lines = []
  for (const [i, row] of outgoing.entries()) {
    const assign = next + ' = ' + names.get(row.edge.to)
    if (row.oneClock && i === outgoing.length - 1) {
      // One Clock is unconditional. It is a direct assignment or the final else.
      lines.push(i ? branch('            ', 'else', '', assign) : '            ' + assign + ';')
      return lines.join('\n')
    }
    if (row.oneClock)
      warnings.push(state.code + ' ' + row.priority + ' is unconditional. Later branches cannot run.')
    lines.push(branch('            ', i ? 'else if' : 'if', condition(row, '', warnings, state), assign))
  }
  lines.push(branch('            ', 'else', '', hold))
  return lines.join('\n')
}

export function generateFsmCode(doc, options = {}) {
  const warnings = []
  const invalid = (error) => ({ code: '', parts: [], warnings: [], error })
  if (!doc.states.length) return invalid('Add a state to generate FSM code.')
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
    branch('    ', 'if', resetTest, current + ' <= ' + initial),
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
    sequential.push(branch('    ', 'else if', test, current + ' <= ' + target))
  }
  sequential.push(branch('    ', 'else', '', current + ' <= ' + next), 'end')

  const combinational = [
    header('FSM Part 2 - Next-state logic'),
    'always @(*) begin',
    '    case (' + current + ')',
  ]
  for (const section of sections) {
    combinational.push(
      '        ' + names.get(section.state.id).padEnd(width) + ': begin',
      stateLogic(section, names, next, warnings),
      '        end',
    )
  }
  combinational.push(
    '        ' + 'default'.padEnd(width) + ': begin',
    '            ' + next + ' = ' + initial + ';',
    '        end',
    '    endcase',
    'end',
  )
  const outputs = [header('FSM Part 3 - Output logic (reserved)')]
  const parts = [declarations, sequential, combinational, outputs].map((lines) => lines.join('\n'))
  return { code: parts.join('\n\n') + '\n', parts, warnings, error: '' }
}
