import { sourceSet } from './conditionSources.js'
import { unsignedLiteral } from './fsmPredicates.js'
import { effectiveOutput } from './fsmSemantics.js'
import { isCounter, skipsAssignment } from './outputBehavior.js'

// Only optimize literal zero and one. For example, '1 fills *all* bits of
// a vector, and a truncated or invalid literal must still reach diagnostics.
export function binaryValue(value, width = 1) {
  const text = value?.trim()
  if (text === '0' || text === "'0") return 0
  if (text === '1' || (text === "'1" && width === 1)) return 1
  const number = unsignedLiteral(text)
  if (number && !number.overflow && number.value <= 1n) return Number(number.value)
}

// Conditions are opaque RTL. Count every drawn path, including G rules with
// dynamically selected sources. A self-loop cannot establish an entry value.
function graph(doc) {
  const index = new Map(doc.states.map((s, i) => [s.id, i]))
  const boxes = new Map(doc.texts?.filter((b) => b.role !== 'note').map((b) => [b.id, b]))
  const next = doc.states.map(() => new Set())
  const incoming = new Uint8Array(doc.states.length)
  for (const { from, to } of doc.transitions ?? []) {
    const dest = index.get(to)
    if (dest === undefined) continue
    const box = boxes.get(from)
    const sources = box ? (sourceSet(doc, box, to) ?? index.keys()) : [from]
    for (const id of sources) {
      const src = index.get(id)
      if (src === undefined || src === dest) continue
      next[src].add(dest)
      incoming[dest] = 1
    }
  }
  return { index, next, incoming, initial: index.get(doc.initial) }
}

// Two bits represent possible register values on entry. Expressions and
// user-defined branches may produce any value. Hold passes the input through.
const ZERO = 1
const ONE = 2
const UNKNOWN = ZERO | ONE
function mask(value, width) {
  const bit = binaryValue(value, width)
  return bit === undefined ? UNKNOWN : 1 << bit
}

function analyze(states, { next, incoming, initial }, signal) {
  const entry = new Uint8Array(states.length)
  const writes = new Uint8Array(states.length)
  const queue = []
  function include(i, values) {
    const union = entry[i] | values
    if (union === entry[i]) return
    entry[i] = union
    queue.push(i)
  }
  for (const [i, state] of states.entries()) {
    const value = effectiveOutput(state, signal)?.trim()
    if (!skipsAssignment(value, signal)) writes[i] = mask(value, signal.width)
    if (i === initial) include(i, mask(signal.defaultValue ?? '0', signal.width))
    else if (!incoming[i]) include(i, UNKNOWN)
  }
  // Each entry grows at most twice. Feedback through any number of Hold
  // states therefore converges without a recursion or path length limit.
  let cursor = 0
  function propagate() {
    while (cursor < queue.length) {
      const i = queue[cursor++]
      for (const dest of next[i]) include(dest, writes[i] || entry[i])
    }
  }
  propagate()
  // A disconnected ring of equal assignments must not prove itself redundant.
  for (let i = 0; i < states.length; i++) if (!entry[i]) include(i, UNKNOWN)
  propagate()

  return states.map((_, i) => {
    if (writes[i] !== ZERO && writes[i] !== ONE) return ''
    return entry[i] === writes[i] ? 'keep' : 'set'
  })
}

// A single snapshot may be rendered by the matrix, diagram and inspector.
// Analyze a column only when requested, with the graph shared by all columns.
export function outputActions(doc) {
  let paths
  const columns = new Map()
  return (state, signal) => {
    if (isCounter(signal)) return ''
    paths ??= graph(doc)
    if (!columns.has(signal.id)) columns.set(signal.id, analyze(doc.states, paths, signal))
    return columns.get(signal.id)[paths.index.get(state.id)] ?? ''
  }
}

const snapshots = new WeakMap()
export function outputAction(doc, state, signal) {
  if (!snapshots.has(doc)) snapshots.set(doc, outputActions(doc))
  return snapshots.get(doc)(state, signal)
}
