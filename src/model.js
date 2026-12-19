export const defaultShape = 'rect'
export const defaultVerticalGap = 70
export const maxVerticalGap = 9999
export const neutralColor = '#888888'
export const priorityModes = { auto: 'Auto', always: 'Always', off: 'Off' }

export const blank = (name = 'Untitled project') => ({
  verticalGap: defaultVerticalGap,
  priorityMode: 'auto',
  showNotes: true,
  hiddenNotes: [],
  showLabels: true,
  labelBackground: true,
  labelBorder: false,
  name,
  states: [],
  groups: [],
  signals: [],
  visible: [],
  transitions: [],
  texts: [],
  initial: '',
})

export const uid = () => 'sf' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
export const toggled = (arr, key) => (arr.includes(key) ? arr.filter((it) => it !== key) : [...arr, key])
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi))

export function stateCodeError(states, id, rawCode) {
  if (typeof rawCode !== 'string' || !rawCode.trim()) return 'Enter a state ID.'
  const code = rawCode.trim()
  if (code.length > 64) return 'State IDs can have up to 64 characters.'
  if (/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(code)) return 'Enter the state ID on one line.'
  if (states.some((s) => s.id !== id && s.code === code)) return 'This state ID is already in use.'
  return ''
}

export function makeState(doc, point) {
  const used = new Set(doc.states.map((s) => s.code))
  let number = doc.states.length || 1
  while (used.has('S' + number)) number++
  let n = doc.states.length + 1
  while (doc.states.some((s) => s.name === 'STATE_' + n)) n++
  return {
    id: uid(),
    code: 'S' + number,
    name: 'STATE_' + n,
    shape: defaultShape,
    color: neutralColor,
    icon: 'circle',
    note: '',
    ...point,
    values: Object.fromEntries(doc.signals.map((s) => [s.id, s.defaultValue])),
  }
}

export function outputShown(doc, state, signalId) {
  return doc.visible.includes(signalId) && !state.hiddenSignals?.includes(signalId)
}

export function signalCheck(doc, id) {
  if (!doc.visible.includes(id)) return false
  if (!doc.states.length) return true
  const count = doc.states.filter((s) => s.hiddenSignals?.includes(id)).length
  return count === 0 ? true : count === doc.states.length ? false : 'mixed'
}

export function toggleSignal(doc, id, stateId) {
  const global = doc.visible.includes(id)
  const hideEverywhere = !stateId && signalCheck(doc, id) === true
  const states = doc.states.map((s) => {
    const hidden = s.hiddenSignals || []
    const previous = global && !hidden.includes(id)
    const next = stateId ? (s.id === stateId ? !previous : previous) : !hideEverywhere
    if (next !== hidden.includes(id)) return s
    return { ...s, hiddenSignals: toggled(hidden, id) }
  })
  const displayed = !hideEverywhere && (!states.length || states.some((s) => !s.hiddenSignals?.includes(id)))
  return { ...doc, states, visible: displayed === global ? doc.visible : toggled(doc.visible, id) }
}

export function toggleAllSignals(doc, show) {
  return {
    ...doc,
    visible: show ? doc.signals.map((s) => s.id) : [],
    states: doc.states.map((s) => (s.hiddenSignals?.length ? { ...s, hiddenSignals: [] } : s)),
  }
}
