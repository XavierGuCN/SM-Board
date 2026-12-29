import { checkCondition } from './fsmDiagnostics.js'
import { unsignedLiteral } from './fsmPredicates.js'
import { effectiveOutput, identifier, singleLineCondition } from './fsmSemantics.js'
import { isComplex, isCounter } from './outputBehavior.js'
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
  if (!value || /^hold$/i.test(value) || isComplex(value) || value === 'Increment' || value === 'Reset')
    return null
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

function register(out, doc, signal, { clock, reset, current }, unit, names, withinBudget) {
  const counter = isCounter(signal)
  const name = signal.name.trim()
  const lhs = name + ' <= '
  const resetValue = assignmentValue(signal, signal.defaultValue?.trim() ?? '0')
  const target = { kind: 'signal', id: signal.id }
  out.write('// ' + (counter ? 'FSM Counter' : 'FSM Output') + ' - ' + name, target)
  out.write('always @(posedge ' + clock + ' or negedge ' + reset + ') begin', target)
  function assign(keyword, test, value, source = target) {
    return out.branch(1, keyword, test ? { text: test } : null, lhs + value, null, source)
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

  // Retain per-state navigation for normal designs. For large matrices,
  // combine adjacent identical values in small groups to keep lines readable.
  const groupSize = doc.states.length * doc.signals.length > 4096 ? 8 : 1
  for (let i = 0; i < doc.states.length; i++) {
    if (!withinBudget()) return false
    const state = doc.states[i]
    const raw = effectiveOutput(state, signal)
    const value = raw?.trim()
    if (!value || /^hold$/i.test(value)) continue
    const source = { kind: 'state', id: state.id, signalId: signal.id }
    const compare = (s) => current + ' == ' + names.get(s.id)
    const terms = [compare(state)]
    if (isComplex(value)) {
      placeholder(
        out,
        unit,
        'else if (' + terms[0] + ')',
        source,
        'Complex Behav for ' + name + ' in ' + names.get(state.id) + '.',
        state.outputNotes?.[signal.id],
      )
      continue
    }
    while (
      terms.length < groupSize &&
      doc.states[i + 1] &&
      effectiveOutput(doc.states[i + 1], signal) === raw
    )
      terms.push(compare(doc.states[++i]))
    if (terms.length > 1) source.stateIds = doc.states.slice(i + 1 - terms.length, i + 1).map((s) => s.id)
    const test = terms.length === 1 ? terms[0] : '(' + terms.join(') || (') + ')'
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
  assign('else', null, name).role = 'output-hold'
  out.write('end', target)
  return withinBudget()
}

export function outputLogic(out, doc, inputs, unit, names, used) {
  if (!doc.signals?.length) return out.startPart('FSM Part 3 - Output logic (reserved)')
  out.startPart('FSM Part 3 - Output logic')
  const withinBudget = out.outputBudget()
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
    if (!register(out, doc, signal, inputs, unit, names, withinBudget)) return
  }
}
