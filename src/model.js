import { initialOutput } from './outputBehavior.js'
import { defaultName, followsNumber, nextStateCode } from './numbering.js'

export const defaultShape = 'rect'
export const defaultVerticalGap = 80
export const legacyVerticalGap = 70
export const maxVerticalGap = 9999
export const neutralColor = '#888888'
export const priorityModes = { auto: 'Auto', always: 'Always', off: 'Off' }

export const blank = (name = 'Untitled project') => ({
  encoding: { mode: 'binary' },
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

export function stateCodeError(states, id, rawCode, legacy = false) {
  if (typeof rawCode !== 'string' || !rawCode.trim()) return 'Enter a state ID.'
  const code = rawCode.trim()
  if (code.length > 64) return 'State IDs can have up to 64 characters.'
  if (/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(code)) return 'Enter the state ID on one line.'
  if (!legacy && !/^S\d+$/.test(code)) return 'Enter digits after S.'
  if (states.some((s) => s.id !== id && s.code === code)) return 'This state ID is already in use.'
  const state = states.find((s) => s.id === id)
  if (state && followsNumber(state) && states.some((s) => s.id !== id && s.name === defaultName(code)))
    return 'The corresponding default name is already in use.'
  return ''
}

export function editStateNumber(doc, item, digits) {
  const code = 'S' + digits
  if (code === item.code || (!digits && !/^S\d+$/.test(item.code))) return doc
  const error = stateCodeError(doc.states, item.id, code)
  if (error) throw Error(error)
  const name = followsNumber(item) ? { name: defaultName(code), autoName: true } : {}
  const updated = { ...item, code, manualCode: true, ...name }
  return { ...doc, states: doc.states.map((s) => (s.id === item.id ? updated : s)) }
}

export function makeState(doc, point) {
  const code = nextStateCode(doc.states)
  return {
    id: uid(),
    code,
    name: defaultName(code),
    autoName: true,
    shape: defaultShape,
    color: neutralColor,
    icon: 'circle',
    note: '',
    ...point,
    values: Object.fromEntries(doc.signals.map((s) => [s.id, initialOutput(s)])),
  }
}

export function toggleSignal(doc, id) {
  return { ...doc, visible: toggled(doc.visible, id) }
}

export function toggleAllSignals(doc, show) {
  return { ...doc, visible: show ? doc.signals.map((s) => s.id) : [] }
}
