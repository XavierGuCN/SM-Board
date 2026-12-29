import { initialOutput } from './outputBehavior.js'
import { availableName, defaultName, nextStateCode, numberByPosition } from './numbering.js'
import { moveState } from './listOrder.js'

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
  showBlocks: false,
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

// Imported IDs may predate positional numbering. Only an explicit edit
// changes their ordering. Coordinates and references remain keyed by ID.
export function editStateNumber(doc, item, digits) {
  if (digits == null) return doc
  const index = Number(digits)
  if (!/^\d+$/.test(digits) || !Number.isSafeInteger(index) || index >= doc.states.length)
    throw Error('Enter a state position from 0 to ' + (doc.states.length - 1) + '.')
  const from = doc.states.findIndex((s) => s.id === item.id)
  if (from < 0 || (from === index && item.code === 'S' + index)) return doc
  // A legacy text ID can also be converted by typing a position.
  if (!/^S?\d+$/.test(item.code)) {
    const states = doc.states.slice()
    states[from] = { ...states[from], code: 'S' + index }
    doc = { ...doc, states }
  }
  if (from === index) return { ...doc, states: numberByPosition(doc.states), useStateOrder: true }
  return moveState(doc, item.id, index)
}

export function makeState(doc, point) {
  const code = nextStateCode(doc.states)
  const name = availableName(code, new Set(doc.states.map((s) => s.name)))
  return {
    id: uid(),
    code,
    name,
    autoName: name === defaultName(code),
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
