import { defaultVerticalGap, makeState, uid } from './model.js'
import { maintainSequence } from './numbering.js'
import { nodeRects } from './geometry.js'
import { recordPositions } from './reflow.js'

// Keep hand-written IDs stable. Continue a numeric suffix (including padding)
// when possible, otherwise use the same unique ID as the regular add tool.
function nextCode(doc, code, fallback) {
  const parts = code.match(/^(.*?)([0-9]+)$/u)
  if (!parts) return fallback
  const used = new Set(doc.states.map((s) => s.code))
  const pad = parts[2].startsWith('0') ? parts[2].length : 0
  let index = BigInt(parts[2])
  let candidate
  do {
    index++
    candidate = parts[1] + String(index).padStart(pad, '0')
  } while (used.has(candidate))
  return candidate.length <= 64 ? candidate : fallback
}

// Project onto the requested direction so all four insertions use the same
// spacing rules. Leave the diagram untouched if a slot is already open.
function makeRoom(doc, nodes, source, state, side) {
  const vertical = side === 'top' || side === 'bottom'
  const axis = vertical ? 'y' : 'x'
  const cross = vertical ? 'x' : 'y'
  const size = vertical ? 'h' : 'w'
  const breadth = vertical ? 'w' : 'h'
  const sign = side === 'left' || side === 'top' ? -1 : 1
  const gap = vertical ? (doc.verticalGap ?? defaultVerticalGap) : 140
  const near = (n) => sign * n[axis] - n[size] / 2
  const far = (n) => sign * n[axis] + n[size] / 2
  const start = far(source)
  const moving = new Set(
    nodes
      .filter((n) => n.kind !== 'text' && (vertical ? sign * (n.block - source.block) > 0 : near(n) >= start))
      .map((n) => n.id),
  )
  // Don't stretch a group that straddles the insertion point.
  for (const g of doc.groups || []) {
    if (!g.ids.every((id) => moving.has(id))) for (const id of g.ids) moving.delete(id)
  }
  const moves = (n) => moving.has(n.id) || moving.has(n.anchor?.id)
  const lane = nodes.filter(
    (n) =>
      n !== source &&
      far(n) > start &&
      Math.abs(n[cross] - source[cross]) < (n[breadth] + state[breadth]) / 2 + 10,
  )
  let pos = start + gap
  // Skip free text, the source's annotations and any spanning group.
  for (const n of lane.filter((n) => !moves(n)).sort((a, b) => near(a) - near(b))) {
    if (near(n) < pos + state[size] + 24 && far(n) > pos - 24) pos = far(n) + gap
  }
  const end = pos + state[size]
  const first = Math.min(...lane.filter(moves).map(near))
  const offset = first < end + (vertical ? gap : 32) ? end + gap - first : 0
  const changed = offset
    ? nodes.map((n) => (moving.has(n.id) ? { ...n, [axis]: n[axis] + sign * offset } : n))
    : nodes
  return { nodes: changed, position: { [axis]: sign * (pos + state[size] / 2), [cross]: source[cross] } }
}

export function addSuccessor(doc, graph, sourceId, side) {
  const source = graph.nodes.find((n) => n.id === sourceId)
  const state = makeState(doc, { x: 0, y: 0, tint: source.tint })
  state.code = nextCode(doc, source.code, state.code)
  const [box] = nodeRects({ ...doc, states: [state], texts: [] })
  const { nodes, position } = makeRoom(doc, graph.nodes, source, box, side)
  const states = doc.states.slice()
  const index = states.findIndex((s) => s.id === sourceId)
  states.splice(index + 1, 0, { ...state, ...position, frame: { w: box.w, h: box.h } })
  const edge = { id: uid(), from: sourceId, to: state.id, label: '' }
  return {
    next: recordPositions(
      {
        ...doc,
        states: maintainSequence(doc.states, states),
        useStateOrder: true,
        transitions: [...doc.transitions, edge],
      },
      nodes,
    ),
    id: state.id,
  }
}
