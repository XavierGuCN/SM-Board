import { nodeAt } from './editing.js'
import { junctionPreference } from './junctions.js'

// Include the actual landing points of these branches, even when the user
// has moved a connection away from the center of a state.
export function junctionPorts(root, edges) {
  const ports = new Map()
  const ids = new Set(root.edgeIds)
  for (const edge of edges) {
    if (!ids.has(edge.id)) continue
    const id = root.incoming ? edge.from : edge.to
    const side = root.incoming ? edge.startPort : edge.endPort
    const key = side === 'top' || side === 'bottom' ? 'x' : 'y'
    const point = root.incoming ? edge.start : edge.end
    if (!ports.has(id)) ports.set(id, { x: [], y: [] })
    ports.get(id)[key].push(point[key])
  }
  return ports
}

// A secondary dot can shift its shared line, but its position along that
// line still comes from the branch that turns there.
export function junctionDrag(g, p, zoom, { shiftKey, altKey }) {
  const { junction: dot, root, nodes } = g
  const owner = root.to ?? root.from
  const pinning = shiftKey && !g.linkOnly
  const over = (pinning || g.source) && nodeAt(nodes, p, zoom, true)
  if (pinning && over) {
    // Dragging onto a card chooses a reference without covering the card.
    if (over.kind === 'text') return { pinning }
    const data = junctionPreference(root, over)
    return { data, pinning, anchorTarget: over, changed: root.preference?.anchor?.id !== data.anchor?.id }
  }
  if (over || g.linkOnly) return { dest: over }

  const vertical = root.side === 'top' || root.side === 'bottom'
  const along = vertical ? 'y' : 'x'
  const locked = root.trunkAxis || (dot.rootKey && (dot.axial ? along : vertical ? 'x' : 'y'))
  const direction = root.side === 'bottom' || root.side === 'right' ? 1 : -1
  const point = {}
  const matches = []
  for (const key of ['x', 'y']) {
    if (key === locked) {
      point[key] = dot[key]
      continue
    }
    const origin = dot[key] - root['d' + key]
    const delta = p[key] - g.p[key]
    const raw = dot[key] + delta
    const bound = (v) => (key === along && (v - origin) * direction < 10 ? origin + direction * 10 : v)
    // Quantize free motion only. Snapped ports can be at fractional coordinates.
    point[key] = bound(dot[key] + Math.round(delta))
    if (altKey) continue
    const column = key === 'x'
    const sides = column ? ['left', 'right'] : ['top', 'bottom']
    const cross = column ? 'y' : 'x'
    const at = dot[cross] + (cross === locked ? 0 : p[cross] - g.p[cross])
    let best
    for (const state of nodes) {
      if (state.kind === 'text') continue
      const low = column ? state.top : state.left
      const high = column ? state.bottom : state.right
      if (at >= low && at <= high) continue
      const end = at < low ? low : high
      const gap = Math.abs(end - at)
      const consider = (value, anchor) => {
        const error = Math.abs(raw - value)
        if (error * zoom > 7 || bound(value) !== value) return
        if (best && (error > best.error || (error === best.error && gap >= best.gap))) return
        best = { key, state, value, anchor, end, gap, error }
      }
      if (state.id === owner && key !== along) consider(origin, 'port')
      consider(state[key], column ? 'center' : 'middle')
      for (const value of g.ports.get(state.id)?.[key] ?? []) consider(value, 'port')
      for (const side of sides) consider(state[side], side)
    }
    if (best) {
      point[key] = best.value
      matches.push(best)
    }
  }
  const guides = matches.map(({ key, state, value, end, anchor }) => {
    const start = point[key === 'x' ? 'y' : 'x']
    return {
      orientation: key === 'x' ? 'vertical' : 'horizontal',
      reference: state.id,
      moving: dot.key,
      from: Math.min(start, end),
      to: Math.max(start, end),
      lines: [{ at: value, key: anchor, active: true }],
    }
  })
  const pinned = root.preference?.anchor?.id
  // At a T, the stem usually already lines up with its own port. Prefer the
  // state on the other axis so that pinning the crossbar follows that row.
  const anchorTarget =
    pinning && matches.filter((m) => m.state.id !== owner).sort((a, b) => a.gap - b.gap)[0]?.state
  const dx = root.dx + (point.x - dot.x)
  const dy = root.dy + (point.y - dot.y)
  const data = junctionPreference(root, anchorTarget || nodes.find((n) => n.id === pinned), dx, dy)
  const changed = Math.abs(dx - root.dx) > 1e-6 || Math.abs(dy - root.dy) > 1e-6 || pinned !== data.anchor?.id
  return { data, changed, movePoint: point, guides, pinning, anchorTarget }
}
