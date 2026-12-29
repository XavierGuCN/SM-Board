import { initialOutput } from './outputBehavior.js'
import { highlightVerilog, isVerilogKeyword } from './verilogHighlight.js'
import { conditionFields, isUnconfirmedClock } from './conditionText.js'
import { orderedRules } from './priorities.js'

export const identifier = (name) => /^[A-Za-z_][A-Za-z0-9_$]*$/.test(name) && !isVerilogKeyword(name)

export function symbols(states) {
  const used = new Set()
  const names = new Map()
  for (const [index, state] of states.entries()) {
    const original = (state.name ?? '').trim()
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

// Layout breaks belong to the diagram. Retain a token separator at each
// break, but leave spacing within an expression (including strings) alone.
export function singleLineCondition(value) {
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

// Use the same lexical boundaries as the preview. Never interpret a user's
// expression. In particular a quoted "//" and a real line comment differ.
export function normalizeCondition(value) {
  const parts = []
  for (const line of highlightVerilog(value)) {
    for (const token of line) {
      if (token.kind === 'comment') continue
      if (token.kind === 'plain') {
        for (const match of token.text.matchAll(/\\\S+|[a-zA-Z_][a-zA-Z_$0-9]*|::|[^\s]/gu))
          parts.push(match[0])
      } else parts.push(token.text)
    }
  }
  return parts.join(' ')
}

export const effectiveOutput = (state, signal) => state.values?.[signal.id] ?? initialOutput(signal)

export const defaultReset = 'i_rstn_sync'
export const resetExpression = (name = defaultReset) => name + " == 1'b0"

// Only the leading global in the reset state, for all sources, can be
// represented by the very same active-low reset branch in the register.
export function mergedReset(doc, row, resetName = defaultReset) {
  if (!row?.box || !row.edge || row.priority !== 'G1' || row.edge.to !== doc.initial) return false
  if (row.sourceIds != null && !doc.states.every((state) => row.sourceIds.has(state.id))) return false
  const fields = row.fields ?? conditionFields(row.edge, row.box)
  return fields.length === 1 && normalizeCondition(fields[0].value) === resetExpression(resetName)
}

// Keep effective expressions tied to their raw input fields. No expanded
// per-state copies of global rules are needed for lint or version comparison.
export function semanticRules(doc) {
  const states = new Map(doc.states.map((state) => [state.id, state]))
  return orderedRules(doc).map((row) => {
    const { edge, box } = row
    row.fields = conditionFields(edge, box)
    row.terms = row.fields.map((field) => field.value)
    row.oneClock = !row.fields.length
    row.unconfirmed = isUnconfirmedClock(edge, box)
    row.source = states.get(edge.from)
    row.target = states.get(edge.to)
    row.reset = mergedReset(doc, row)
    return row
  })
}
