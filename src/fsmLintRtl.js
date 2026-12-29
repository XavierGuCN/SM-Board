import { checkCondition } from './fsmDiagnostics.js'
import { effectiveOutput, identifier, symbols } from './fsmSemantics.js'
import { unsignedLiteral } from './fsmPredicates.js'
import { highlightVerilog } from './verilogHighlight.js'

function widthIssue(value, width) {
  const n = unsignedLiteral(value)
  if (n?.overflow) return 'The literal exceeds its own ' + n.width + '-bit width.'
  if (n && width && n.value.toString(2).length > width)
    return 'This value does not fit in the ' + width + '-bit output.'
}

function scanWidth(text, widths, report) {
  let start = 0
  for (const line of highlightVerilog(text.replace(/\r(?!\n)|[\u2028\u2029]/g, '\n'))) {
    let source = ''
    for (const token of line) {
      if (token.kind === 'number') {
        const problem = widthIssue(token.text)
        if (problem) report(start + source.length, token.text, problem)
      }
      // Do not read signal references inside comments, strings, escaped
      // identifiers or macro names. Preserve character positions.
      if (['comment', 'string', 'preproc'].includes(token.kind)) source += ' '.repeat(token.text.length)
      else source += token.text.replace(/\\\S+/g, (m) => ' '.repeat(m.length))
    }
    if (widths.size) {
      for (const m of source.matchAll(/(?<![\w$.])([a-zA-Z_][\w$]*)\s*\[\s*(\d+)(?:\s*:\s*(\d+))?\s*\]/g)) {
        const width = widths.get(m[1])
        if (width && (Number(m[2]) >= width || Number(m[3]) >= width))
          report(start + m.index, m[0], m[1] + ' has only ' + width + ' bits. Check this select.')
      }
    }
    start += line.reduce((sum, t) => sum + t.text.length, 0) + 1
  }
}

// SM Board has a declared output interface, but no complete dictionary of
// input ports. Only diagnose facts known from the declarations on hand.
export function checkInterface(doc, add) {
  const widths = new Map()
  const names = symbols(doc.states)
  const normalized = new Map()
  for (const state of doc.states) {
    const name = (state.name ?? '').trim()
    const actual = names.get(state.id)
    const target = { kind: 'state', id: state.id }
    const prior = normalized.get(symbols([state]).get(state.id))
    if (!identifier(actual))
      add('RT04', [target], 'Unable to generate a valid state symbol.', name, [name, actual], {
        severity: 'error',
      })
    else if (name !== actual && prior?.name !== name) {
      add(
        'RT04',
        prior ? [target, prior.target] : [target],
        'State name needs an RTL alias',
        name + ' → ' + actual,
        [name, actual],
      )
    }
    normalized.set(actual, { target, name })
  }

  for (const signal of doc.signals) {
    const name = (signal.name ?? '').trim()
    const target = { kind: 'signal', id: signal.id }
    const prior = normalized.get(name)
    if (!identifier(name) || prior)
      add(
        'RT04',
        prior ? [target, prior.target] : [target],
        prior ? 'Conflicting RTL symbol' : 'Invalid RTL output name',
        prior
          ? name + ' is also used by ' + prior.name + '.'
          : name + ' is reserved or not a valid Verilog identifier.',
        [name, prior?.name],
      )
    else if (!signal.signed && Number.isInteger(signal.width) && signal.width > 0 && signal.width <= 64)
      widths.set(name, signal.width)
    if (prior) widths.delete(name)
    normalized.set(name, { target, name })

    const missing = []
    const truncated = new Map()
    const cache = new Map()
    for (const state of doc.states) {
      const cell = { kind: 'output', id: state.id, signalId: signal.id }
      const value = String(effectiveOutput(state, signal) ?? '').trim()
      if (!value && !String(signal.defaultValue ?? '').trim()) missing.push(cell)
      else if (value) {
        if (!cache.has(value)) cache.set(value, widthIssue(value, signal.width))
        if (!cache.get(value)) continue
        if (!truncated.has(value)) truncated.set(value, [])
        truncated.get(value).push(cell)
      }
    }
    if (missing.length)
      add(
        'RT07',
        missing,
        'Undefined output · ' + name,
        'Neither the state nor the output default supplies a value.',
        [signal.width, signal.defaultValue],
      )
    for (const [value, cells] of truncated)
      add('RT05', cells, 'Output value is truncated · ' + name, value + ' · ' + cache.get(value), [
        signal.width,
        value,
      ])
  }
  for (const signal of doc.signals) {
    const { id, name, defaultValue, width, resetCondition } = signal
    const target = { kind: 'signal', id }
    const issue = widthIssue(defaultValue || '', width)
    if (issue)
      add('RT05', [target], 'Reset value is truncated · ' + name, defaultValue + ' · ' + issue, [
        width,
        defaultValue,
      ])
    if (signal.kind === 'counter' && resetCondition?.trim())
      checkField(
        { ...target, field: 'resetCondition', value: resetCondition },
        widths,
        add,
        [target],
        [name, width],
      )
  }
  return widths
}

export function checkField(field, widths, add, targets, dependencies) {
  const { kind, id, value } = field
  const issues = checkCondition(value)
  if (!issues.some((issue) => issue.severity === 'error')) {
    scanWidth(value, widths, (start, token, message) =>
      issues.push({ rule: 'RT05', start, end: start + token.length, message }),
    )
  }
  for (const issue of issues) {
    const { rule, start, end, message } = issue
    const lines = value.slice(0, start).split(/\r\n?|[\n\u2028\u2029]/)
    const position = {
      kind,
      id,
      field: field.field,
      start,
      end,
      line: lines.length,
      column: lines.at(-1).length + 1,
    }
    const detail = 'Line ' + position.line + ', column ' + position.column + ' · ' + value.slice(start, end)
    add(rule, targets, message, detail, [field.field, value, start, end, dependencies], {
      location: position,
    })
  }
  if (issues.some((i) => i.severity === 'error')) return 'invalid'
  if (issues.length) return 'unknown'
}
