import { numberByPosition } from './numbering.js'

// Reorder descriptors only. Output values, visibility overrides and transitions
// are all keyed by ID and remain attached to the same state and signal.
function reordered(list, id, index) {
  const from = list.findIndex((item) => item.id === id)
  if (from < 0 || from === index || !Number.isInteger(index) || index < 0 || index >= list.length) return list
  const result = list.slice()
  result.splice(index, 0, ...result.splice(from, 1))
  return result
}

// Search only changes which slots participate. Reorder the current records
// in those slots before numbering the full list, including hidden states.
function reorderedVisible(list, id, index, ids) {
  if (!ids) return reordered(list, id, index)
  const visible = list.filter((item) => ids.has(item.id))
  const next = reordered(visible, id, index)
  if (next === visible) return list
  let i = 0
  return list.map((item) => (ids.has(item.id) ? next[i++] : item))
}

export function movedStates(list, id, index, visibleIds) {
  const states = reorderedVisible(list, id, index, visibleIds)
  return states === list ? list : numberByPosition(states)
}

export function moveState(doc, id, index, visibleIds) {
  const states = movedStates(doc.states, id, index, visibleIds)
  return states === doc.states ? doc : { ...doc, states, useStateOrder: true }
}

export function moveSignal(doc, id, index) {
  const signals = reordered(doc.signals, id, index)
  return signals === doc.signals ? doc : { ...doc, signals }
}

// A filter changes which slots participate, not the positions of hidden signals.
// Take descriptors from the current draft so a reorder never undoes a recent edit.
export function moveVisibleSignal(doc, visibleSignals, id, index) {
  if (visibleSignals === doc.signals) return moveSignal(doc, id, index)
  const ids = new Set(visibleSignals.map((s) => s.id))
  const signals = reorderedVisible(doc.signals, id, index, ids)
  return signals === doc.signals ? doc : { ...doc, signals }
}
