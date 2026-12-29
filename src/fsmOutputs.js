import { checkCondition } from './fsmDiagnostics.js'
import { unsignedLiteral } from './fsmPredicates.js'
import { effectiveOutput, identifier, singleLineCondition } from './fsmSemantics.js'
import { isComplex, isCounter, skipsAssignment } from './outputBehavior.js'
import { binaryValue, outputActions } from './outputAction.js'
import { highlightVerilog } from './verilogHighlight.js'

// Legacy cells can contain design notes as well as hand-written expressions.
// Decline obvious prose, statements and directives, while preserving strings,
// ordinary macros and comments in an expression. This is not a full HDL parser.
function expression(value) {
  const text = singleLineCondition(value)
  if (!text || checkCondition(text).length) return null
  for (const token of highlightVerilog(text)[0]) {
    if (token.kind === 'plain' && /[;@#]/.test(token.text.replace(/\\\S+/g, ''))) return null
    if (token.kind === 'statement' && token.text !== 'inside') return null
    if (
      token.kind === 'preproc' &&
      /^`(include|define|undef|ifdef|ifndef|endif|else|elsif|pragma|timescale)$/.test(token.text)
    )
      return null
  }
  return text
}

function assignmentValue(signal, value) {
  const { width } = signal
  if (skipsAssignment(value, signal) || isComplex(value) || value === 'Increment' || value === 'Reset') return null
  const literal = unsignedLiteral(value)
  if (literal?.overflow || (literal && literal.value.toString(2).length > width)) return null
  if (/^[XZ]$/.test(value)) return width + "'b" + value.toLowerCase()
  if (/^\d[\d_]*$/.test(value)) {
    if (!literal) return null
    return width + (width === 1 && !isCounter(signal) ? "'b" : "'d") + value
  }
  return expression(value)
}

// Keep every physical line of untrusted design notes within a line comment.
// A TODO is an empty sequential branch, so it cannot execute the fallback.
function placeholder(out, unit, test, target, message, note) {
  out.write(unit + test + ' begin', target, 'branch')
  const prefix = unit.repeat(2) + '// '
  const line = out.write(prefix + 'TODO: ' + message, target)
  out.report({ message }, line)
  if (note) {
    for (const part of note.split(/\r\n?|[\n\u0085\u2028\u2029]/)) {
      out.write(prefix + part.replace(/[\x00-\x1f]/g, ' ').replace(/\\$/, '\\ '), target)
    }
  }
  out.write(unit + 'end', target)
}

// Equal set actions can share one assignment even when their states are
// separated in the table. Keep the branch at the first contributing row.
// Counter programs, expressions and TODOs keep their independent semantics.
function branches(doc, signal, action) {
  const byValue = new Map()
  const result = []
  const batch = doc.states.length * doc.signals.length > 4096
  for (let i = 0; i < doc.states.length; i++) {
    const state = doc.states[i]
    const raw = effectiveOutput(state, signal)
    const value = raw?.trim()
    if (skipsAssignment(value, signal)) continue
    const mode = isCounter(signal) ? '' : action(state, signal)
    if (mode === 'keep') continue
    const bit = mode === 'set' ? binaryValue(value, signal.width) : undefined
    const prior = byValue.get(bit)
    if (prior) {
      prior.ids.push(state.id)
      continue
    }
    const item = { state, raw, value, bit, ids: [state.id] }
    result.push(item)
    if (bit !== undefined) byValue.set(bit, item)
    else if (batch && !isComplex(value)) {
      // Preserve the large-matrix compaction for adjacent counter or RTL cells.
      while (item.ids.length < 8 && doc.states[i + 1] && effectiveOutput(doc.states[i + 1], signal) === raw)
        item.ids.push(doc.states[++i].id)
    }
  }
  return result
}

// Wrap *between* comparisons, never inside an identifier. Each physical row
// keeps source ranges so both directions can locate an individual state.
function groupedTest(ids, current, names) {
  const rows = []
  const prefix = '(' + current + ' == '
  let row
  for (const id of ids) {
    const name = names.get(id)
    if (!row || row.text.length + 4 + prefix.length + name.length + 1 > 80) {
      row = { text: '', references: [] }
      rows.push(row)
    } else row.text += ' || '
    row.text += prefix
    row.references.push({ id, start: row.text.length, end: row.text.length + name.length })
    row.text += name + ')'
  }
  return { rows }
}

function register(out, doc, signal, { clock, reset, current }, unit, names, withinBudget, action) {
  const counter = isCounter(signal)
  const name = signal.name.trim()
  const lhs = name + ' <= '
  const resetValue = assignmentValue(signal, signal.defaultValue?.trim() ?? '0')
  const target = { kind: 'signal', id: signal.id }
  out.write('// ' + (counter ? 'FSM Counter' : 'FSM Output') + ' - ' + name, target)
  // Ordinary outputs hold implicitly. The always header is the navigation
  // anchor for their Hold, empty and proven-redundant cells.
  out.write(
    'always @(posedge ' + clock + ' or negedge ' + reset + ') begin',
    target,
    counter ? undefined : 'output-hold',
  )
  function assign(keyword, test, value, source = target) {
    return out.branch(1, keyword, typeof test === 'string' ? { text: test } : test, lhs + value, null, source)
  }
  function resetBranch(keyword, test, source = target) {
    if (resetValue) assign(keyword, test, resetValue, source)
    else
      placeholder(
        out,
        unit,
        keyword + ' (' + test + ')',
        source,
        name + ' needs a valid reset value.',
        signal.defaultValue,
      )
  }
  resetBranch('if', reset + " == 1'b0")
  if (counter && signal.resetCondition?.trim()) {
    const test = expression(signal.resetCondition)
    if (test) resetBranch('else if', test)
    else
      placeholder(
        out,
        unit,
        "else if (1'b0)",
        target,
        name + ' needs a valid reset condition.',
        signal.resetCondition,
      )
  }

  for (const { state, raw, value, ids, bit } of branches(doc, signal, action)) {
    if (!withinBudget()) return false
    const source = { kind: 'state', id: state.id, signalId: signal.id }
    if (ids.length > 1) source.stateIds = ids
    if (ids.length > 1 && bit !== undefined) {
      assign('else if', groupedTest(ids, current, names), assignmentValue(signal, String(bit)), source)
      continue
    }
    const terms = ids.map((id) => current + ' == ' + names.get(id))
    const test = terms.length === 1 ? terms[0] : '(' + terms.join(') || (') + ')'
    if (isComplex(value)) {
      placeholder(
        out,
        unit,
        'else if (' + test + ')',
        source,
        'Complex Behav for ' + name + ' in ' + names.get(state.id) + '.',
        state.outputNotes?.[signal.id],
      )
      continue
    }
    if (counter && value === 'Reset') {
      resetBranch('else if', test, source)
      continue
    }
    const rhs =
      counter && value === 'Increment' ? name + ' + ' + signal.width + "'d1" : assignmentValue(signal, value)
    if (rhs) assign('else if', test, rhs, source)
    else
      placeholder(
        out,
        unit,
        'else if (' + test + ')',
        source,
        name + ' needs an RTL value or Complex Behav.',
        raw,
      )
  }
  if (counter) assign('else', null, name).role = 'output-hold'
  out.write('end', target)
  return withinBudget()
}

export function outputLogic(out, doc, inputs, unit, names, used) {
  const title = 'FSM Part 3 - Output logic (Beta)'
  if (!doc.signals?.length) return out.startPart(title + ' (reserved)')
  out.startPart(title)
  const withinBudget = out.outputBudget()
  const action = outputActions(doc)
  const registers = []
  for (const signal of doc.signals) {
    const name = signal.name.trim()
    const target = { kind: 'signal', id: signal.id }
    if (!identifier(name) || used.has(name)) {
      const message = 'Invalid or conflicting RTL signal name: ' + name.replace(/[\r\n\u2028\u2029]/g, ' ')
      out.report({ message }, out.write('// TODO: ' + message, target, 'output-declaration'))
    } else {
      used.add(name)
      registers.push(signal)
      const size = signal.width > 1 ? '[' + (signal.width - 1) + ':0] ' : ''
      out.write('reg ' + size + name + ';', target, 'output-declaration')
    }
    if (!withinBudget()) return
  }
  for (const signal of registers) {
    out.write('')
    if (!register(out, doc, signal, inputs, unit, names, withinBudget, action)) return
  }
}
