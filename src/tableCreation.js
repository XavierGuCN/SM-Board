import { pinAt } from './anchors.js'
import { resetExpression } from './fsmSemantics.js'
import { nodeRects, placedNodes } from './geometry.js'
import { defaultVerticalGap, makeState, uid } from './model.js'
import { recordPositions } from './reflow.js'

// Only explicit creation of the first state seeds a global. Loading a file,
// changing the initial state and adding successors leave existing rules alone.
export function appendState(doc, state, nodes = [], initialCondition) {
  const next = recordPositions(
    { ...doc, initial: doc.initial || state.id, states: [...doc.states, state] },
    nodes,
  )
  if (doc.states.length) return next
  return appendTableGlobal(next, { ...initialCondition, to: state.id, initial: true }).next
}

// Continue the last state's column below the lowest row. Rebase on the
// visible sizes just as the canvas does when placing a state by hand.
export function appendTableState(doc, initialCondition) {
  const nodes = placedNodes(doc)
  const states = nodes.filter((n) => n.kind !== 'text')
  const state = makeState(doc, { x: states.at(-1)?.x ?? 0, y: 0 })
  const [{ w, h }] = nodeRects({ ...doc, states: [state], texts: [] })
  const gap = doc.verticalGap ?? defaultVerticalGap
  let top = states.length ? Math.max(...states.map((n) => n.bottom)) + gap : -h / 2
  // Annotations do not form rows but can occupy the next free slot.
  const lane = nodes.filter((n) => n.kind === 'text' && Math.abs(n.x - state.x) < (n.w + w) / 2 + 18)
  for (const box of lane.sort((a, b) => a.top - b.top)) {
    if (box.top < top + h + 18 && box.bottom > top - 18) top = box.bottom + Math.max(18, gap)
  }
  state.y = top + h / 2
  state.frame = { w, h }
  return { next: appendState(doc, state, nodes, initialCondition), id: state.id }
}

export function appendTableTransition(doc, { from, to, label = '', note }) {
  const edge = { id: uid(), from, to, label, ...(note && { note }) }
  return { next: { ...doc, transitions: [...doc.transitions, edge] }, id: edge.id }
}

function globalPosition(box, target, nodes, transitions) {
  const { x, y, w } = target ?? { x: 0, y: 0, w: 0 }
  // Stack further conditions on the same side so the default routes can
  // share an arrow. Existing boxes, including freely placed ones, stay put.
  const arrivals = new Map(transitions.filter((e) => e.to === target?.id).map((e) => [e.from, e]))
  for (const first of nodes) {
    if (first === box || first.role !== 'global' || first.y !== y) continue
    const edge = arrivals.get(first.id)
    if (!edge || !['auto', 'polyline'].includes(edge.style ?? 'auto')) continue
    const side = first.x > x ? 'right' : 'left'
    if (edge.toPort && edge.toPort !== 'auto' && (edge.toPort !== side || (edge.toRatio ?? 0.5) !== 0.5))
      continue
    if (Math.abs(first.x - x) < (w + box.w) / 2 + 24) continue
    let top = first.bottom + 24
    const column = nodes.filter((n) => n !== box && Math.abs(n.x - first.x) < (box.w + n.w) / 2 + 24)
    for (const n of column.sort((a, b) => a.top - b.top)) {
      if (n.top >= top + box.h + 24) break
      top = Math.max(top, n.bottom + 24)
    }
    return { x: first.x, y: top + box.h / 2 }
  }
  // The first box sits level with the target in the nearest open slot.
  const row = nodes.filter((n) => n !== box && Math.abs(n.y - y) < (box.h + n.h) / 2 + 18)
  function distance(side) {
    const near = (n) => side * (n.x - x) - n.w / 2
    let start = w / 2 + 140
    for (const n of row.sort((a, b) => near(a) - near(b))) {
      if (near(n) >= start + box.w + 24) break
      start = Math.max(start, near(n) + n.w + 24)
    }
    return start + box.w / 2
  }
  const right = distance(1)
  const left = distance(-1)
  return { x: x + (right <= left ? right : -left), y }
}

export function appendTableGlobal(doc, { text, to, sourceIds, sourceMode, note, initial = false }) {
  const scope = sourceMode ? { sourceMode } : sourceIds ? { sourceIds } : {}
  // Deleting the last state leaves its condition disconnected. Reuse a
  // matching reset when starting again, without replacing a custom rule.
  const automatic = initial && text === undefined
  const reset =
    automatic &&
    doc.texts.find(
      (t) =>
        t.role === 'global' &&
        t.text === resetExpression() &&
        !t.rtlCondition &&
        !t.sourceIds &&
        !t.sourceMode,
    )
  const item = reset
    ? { ...reset }
    : { id: uid(), role: 'global', text: automatic ? resetExpression() : text, x: 0, y: 0, ...scope }
  const texts = reset ? doc.texts.map((t) => (t === reset ? item : t)) : [...doc.texts, item]
  const draft = { ...doc, texts }
  const next = to ? appendTableTransition(draft, { from: item.id, to, note }).next : draft
  const nodes = placedNodes(next)
  const target = nodes.find((n) => n.id === (to || doc.initial))
  const box = nodes.find((n) => n.id === item.id)
  const position = initial
    ? { x: target.left - 120 - box.w / 2, y: target.y }
    : globalPosition(box, target, nodes, doc.transitions)
  Object.assign(item, position, { frame: { w: box.w, h: box.h } })
  if (target) item.anchor = pinAt({ ...box, ...item }, target)
  return { next, id: item.id }
}
