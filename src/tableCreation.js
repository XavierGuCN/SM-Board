import { pinAt } from './anchors.js'
import { nodeRects, placedNodes } from './geometry.js'
import { defaultVerticalGap, makeState, uid } from './model.js'
import { recordPositions } from './reflow.js'

// Continue the last state's column below the lowest row. Rebase on the
// visible sizes just as the canvas does when placing a state by hand.
export function appendTableState(doc) {
  const nodes = placedNodes(doc)
  const base = recordPositions(doc, nodes)
  const state = makeState(base, { x: base.states.at(-1)?.x ?? 0, y: 0 })
  const [{ w, h }] = nodeRects({ ...base, states: [state], texts: [] })
  const gap = doc.verticalGap ?? defaultVerticalGap
  const states = nodes.filter((n) => n.kind !== 'text')
  let top = states.length ? Math.max(...states.map((n) => n.bottom)) + gap : -h / 2
  // Annotations do not form rows but can occupy the next free slot.
  const lane = nodes.filter((n) => n.kind === 'text' && Math.abs(n.x - state.x) < (n.w + w) / 2 + 18)
  for (const box of lane.sort((a, b) => a.top - b.top)) {
    if (box.top < top + h + 18 && box.bottom > top - 18) top = box.bottom + Math.max(18, gap)
  }
  state.y = top + h / 2
  state.frame = { w, h }
  return {
    next: { ...base, initial: base.initial || state.id, states: [...base.states, state] },
    id: state.id,
  }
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

export function appendTableGlobal(doc, { text, to, sourceIds, sourceMode, note }) {
  const scope = sourceMode ? { sourceMode } : sourceIds ? { sourceIds } : {}
  const item = { id: uid(), role: 'global', text, x: 0, y: 0, ...scope }
  const draft = { ...doc, texts: [...doc.texts, item] }
  const next = to ? appendTableTransition(draft, { from: item.id, to, note }).next : draft
  const nodes = placedNodes(next)
  const target = nodes.find((n) => n.id === (to || doc.initial))
  const box = nodes.find((n) => n.id === item.id)
  Object.assign(item, globalPosition(box, target, nodes, doc.transitions), { frame: { w: box.w, h: box.h } })
  if (target) item.anchor = pinAt({ ...box, ...item }, target)
  return { next, id: item.id }
}
