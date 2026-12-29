// Values stay strings for legacy projects, free-form RTL and rich text. Presets
// are symbolic so changing a counter's name, width or reset value stays safe.
export const isCounter = (signal) => signal.kind === 'counter'
export const isComplex = (value) => value === 'Complex Behav'
export const initialOutput = (signal) => (isCounter(signal) ? 'Hold' : signal.defaultValue)
// Only counters reserve Unused. An output expression can refer to a net with that name.
export const skipsAssignment = (value, signal) =>
  !value || /^hold$/i.test(value) || (isCounter(signal) && value === 'Unused')

const options = (names) => names.map((value) => ({ value, label: value }))
const outputOptions = options(['0', '1', 'Hold', 'Complex Behav'])
// The same immutable signal is rendered in every row. Share its options so
// editing one cell does not invalidate every other memoized cell in the column.
const counters = new WeakMap()
export function presetOptions(signal) {
  if (!isCounter(signal)) return outputOptions
  if (!counters.has(signal)) {
    const reset = signal.defaultValue.trim()
    counters.set(signal, [
      { value: 'Increment', label: 'Increment · ' + signal.name + ' + ' + signal.width + "'d1" },
      { value: 'Reset', label: 'Reset to ' + (reset && reset.length <= 32 ? reset : 'default') },
      ...options(['Hold', 'Unused', 'Complex Behav']),
    ])
  }
  return counters.get(signal)
}

export function setOutputNote(state, id, note) {
  const outputNotes = { ...state.outputNotes }
  if (note && isComplex(state.values[id])) outputNotes[id] = note
  else delete outputNotes[id]
  const next = { ...state }
  if (Object.keys(outputNotes).length) next.outputNotes = outputNotes
  else delete next.outputNotes
  return next
}

export function setOutputValue(state, id, value) {
  const next = { ...state, values: { ...state.values, [id]: value } }
  return state.outputNotes?.[id] !== undefined && !isComplex(value) ? setOutputNote(next, id, '') : next
}

export function removeOutput(state, id) {
  const next = setOutputNote(state, id, '')
  next.values = { ...state.values }
  delete next.values[id]
  return next
}

export function describedOutput(state, signal) {
  const value = state.values?.[signal.id] ?? initialOutput(signal)
  const note = state.outputNotes?.[signal.id]
  return isComplex(value) && note ? value + '\n' + note : value
}
