import { frameIndex, gapMidpoint } from './groupLayout.js'
import { labelPoint } from './labelPosition.js'

// A multi-line condition can exceed the gap between the two endpoints.
// Look along the horizontal and vertical axes for the nearest clear space.
// Keep the original line midpoint for a leader when the label moves away.
function gapEdges(center, intervals) {
  let best = [center, center],
    start = Infinity,
    end = -Infinity
  for (const [a, b] of intervals.sort((a, b) => a[0] - b[0])) {
    if (a > center && a >= end) break
    if (a >= end) start = a
    end = Math.max(end, b)
    if (start < center && center < end) best = [start, end]
  }
  return best
}

function nearestGap(center, intervals) {
  const [start, end] = gapEdges(center, intervals)
  return center - start < end - center ? start : end
}

// When a condition no longer fits, search its own private legs before
// considering a distant leader. A clear slot can start at the edge of
// any obstacle, including another label beside the same wire.
function fitCondition(edge, obstacles) {
  const { mid, labelWidth: w, labelHeight: h } = edge
  if (
    !obstacles.some(
      (n) => Math.abs(mid.x - n.x) < (n.w + w) / 2 + 5 && Math.abs(mid.y - n.y) < (n.h + h) / 2 + 5,
    )
  )
    return
  const boxes = obstacles.map((n) => ({
    ...n,
    dx: (n.w + w) / 2 + 5,
    dy: (n.h + h) / 2 + 5,
  }))
  let best
  function inspect(p, axis) {
    const travel = Math.hypot(p.x - mid.x, p.y - mid.y)
    if (best && travel >= best.cost) return
    const cross = axis === 'x' ? 'y' : 'x'
    const size = axis === 'x' ? 'w' : 'h'
    const other = axis === 'x' ? 'h' : 'w'
    const origin = p[axis]
    // Sweep away from the anchor in each direction. Crossing an actual
    // box (as opposed to its clearance) hides the leader behind it.
    const blocked = []
    let left = -Infinity,
      right = Infinity
    for (const box of boxes) {
      const delta = Math.abs(p[cross] - box[cross])
      if (delta >= box['d' + cross] - 1e-6) continue
      const radius = box['d' + axis]
      blocked.push([box[axis] - radius, box[axis] + radius])
      if (delta >= box[other] / 2 || !box[size]) continue
      const a = box[axis] - box[size] / 2,
        b = box[axis] + box[size] / 2
      if (b > origin) right = Math.min(right, a)
      if (a < origin) left = Math.max(left, b)
    }
    const [low, high] = gapEdges(origin, blocked)
    for (const value of [low, high]) {
      const span = Math.abs(value - origin)
      const cost = travel + span * 1.15 + (value < left || value > right ? 1e6 : 0)
      if (!best || cost < best.cost) best = { cost, anchor: p, label: { ...p, [axis]: value }, span }
    }
  }
  inspect(mid, 'x')
  inspect(mid, 'y')
  if (edge.labelRatio === undefined && !edge.handles.length) {
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1],
        b = edge.points[i]
      if (a.x !== b.x && a.y !== b.y) continue
      const along = a.x === b.x ? 'y' : 'x'
      const axis = along === 'y' ? 'x' : 'y'
      const low = Math.min(a[along], b[along]) + 5,
        high = Math.max(a[along], b[along]) - 5
      if (low > high) continue
      const slots = new Set([Math.max(low, Math.min(high, mid[along]))])
      for (const box of boxes) {
        const d = box['d' + along]
        for (const t of [box[along] - d, box[along] + d]) if (t >= low && t <= high) slots.add(t)
      }
      for (const t of slots) inspect({ [along]: t, [axis]: a[axis] }, axis)
    }
  }
  edge.mid = best.label
  if (best.span) edge.wireMid = best.anchor
}

// A leg sliding along a stem can cross a different transition. Keep both
// conditions on their own segments and clear of the other line's hit area.
function clearCrossing(edge, runs) {
  const { x, y } = edge.mid
  const leg = edge.segments.find((s) =>
    s.axis === 'v'
      ? s.x === x && Math.abs(s.y - y) < s.length / 2
      : s.y === y && Math.abs(s.x - x) < s.length / 2,
  )
  if (!leg) return
  const vertical = leg.axis === 'v'
  const along = vertical ? 'y' : 'x'
  const across = vertical ? 'x' : 'y'
  const half = (vertical ? edge.labelHeight : edge.labelWidth) / 2
  const intervals = []
  for (const line of runs) {
    if (line.id === edge.id || line.axis === leg.axis) continue
    if (Math.abs(line[across] - leg[across]) > line.length / 2) continue
    const at = line[along]
    if (Math.abs(at - leg[along]) <= leg.length / 2) intervals.push([at - half - 10, at + half + 10])
  }
  const next = nearestGap(edge.mid[along], intervals)
  if (next !== edge.mid[along] && Math.abs(next - leg[along]) + half + 8 <= leg.length / 2) {
    edge.mid = { ...edge.mid, [along]: next }
  }
}

export function placeLabels(edges, nodes, ports, groups) {
  const frames = frameIndex(groups)
  const byNode = new Map(nodes.map((node) => [node.id, node]))
  const occupied = nodes.slice()
  // Even if sharing is disabled, one port's wires can hit another
  // transition's label. Reserve the other legs at both ends of each wire.
  const neighbours = new Map()
  const byId = new Map(edges.map((e) => [e.id, e]))
  for (const { edgeIds } of ports) {
    const runs = []
    for (const id of edgeIds) {
      if (!neighbours.has(id)) neighbours.set(id, [])
      neighbours.get(id).push(runs)
      for (const { x, y, axis, length } of byId.get(id).segments) {
        runs.push({ id, x, y, w: axis === 'h' ? length : 0, h: axis === 'v' ? length : 0 })
      }
    }
  }
  const sliding = (e) => e.slidingStart || e.slidingEnd
  const runs = edges.some(sliding)
    ? edges.flatMap((e) => e.segments.map((s) => ({ ...s, id: e.id, sliding: sliding(e) })))
    : []
  const moved = runs.filter((s) => s.sliding)
  const labels = edges.filter((e) => e.labelWidth).sort((a, b) => a.labelHeight - b.labelHeight)
  for (const e of labels) {
    const to = frames.get(e.to)
    // Groups store only state IDs. A global box can sit inside its target's
    // frame, even in free mode. Use its actual output port, not its anchor,
    // so a box outside the frame still uses the gap between the two.
    const start = e.start ?? e.points[0]
    const internalGlobal =
      e.global && to && start.x >= to.left && start.x <= to.right && start.y >= to.top && start.y <= to.bottom
    const from = internalGlobal ? to : frames.get(e.from)
    if (e.trunkAxis) {
      // The final elbow can belong to a long private path. Keep its
      // condition on the short arm between the trunk and the visible rim.
      const normal = e.trunkAxis === 'y' ? 'x' : 'y'
      const tap = e.mergeKey ? e.points.at(-1) : e.points[0]
      const port = e.mergeKey ? e.start : e.end
      e.mid = { ...port, [normal]: (tap[normal] + e.trunkRim) / 2 }
    } else if (from !== to) e.mid = gapMidpoint(e, from ?? byNode.get(e.from), to ?? byNode.get(e.to))
    else {
      // Opposite legs of a return path need not be equally long. Center the
      // condition between the facing edges of the states, not halfway along
      // the wire. Fork and merge labels keep their own private segment.
      if ((!e.global || internalGlobal) && !e.junctionKey && !e.mergeKey)
        e.mid = gapMidpoint(e, byNode.get(e.from), byNode.get(e.to))
      if (runs.length) clearCrossing(e, sliding(e) ? runs : moved)
    }
    // Keep the automatic attachment even on a manually positioned wire.
    // A leader may push the drawn text away from this point afterwards.
    e.autoMid = e.mid
    if (e.labelRatio !== undefined) e.mid = labelPoint(e)
    const { x, y } = e.mid
    const w = e.labelWidth,
      h = e.labelHeight
    const nearby =
      neighbours
        .get(e.id)
        ?.flat()
        .filter((line) => line.id !== e.id) ?? []
    // Allow labels inside the frame shared by both endpoints, below its title.
    // During manual label placement retain the wire anchor for the leader.
    for (const g of groups) {
      if (from === g && to === g) nearby.push({ x: g.x, y: g.top + 17, w: g.w, h: 34 })
      else nearby.push(g)
    }
    // Leave a clickable section between the placeholder and each port.
    // On short wires, keep the midpoint clear and use the usual leader.
    const run = e.segments.length === 1 && e.segments[0]
    if (e.oneClock && e.text && run && run.length < (run.axis === 'h' ? w : h) + 40) {
      nearby.push({ x, y, w: 0, h: 0 })
    }
    fitCondition(e, nearby.length ? occupied.concat(nearby) : occupied)
    if (e.labelRatio === undefined) e.autoMid = e.wireMid ?? e.mid
    occupied.push({ ...e.mid, w, h })
  }
}

// Global references float outside the state. Choose the clear side of its
// top-right corner after routing, so a badge never changes a wire's path.
export function globalBadges(nodes, globals, edges, groups, occupied) {
  if (!globals.size) return []
  const badges = []
  const obstacles = [
    ...occupied,
    // Only the painted title blocks a badge above a group's top row.
    ...groups.map(({ left, top, title }) => ({
      x: left + title.x + title.w / 2,
      y: top + 17,
      w: title.w,
      h: 34,
    })),
    ...edges.filter((e) => e.labelWidth).map((e) => ({ ...e.mid, w: e.labelWidth, h: e.labelHeight })),
    ...edges.flatMap((e) =>
      e.segments.map(({ x, y, axis, length }) => ({
        x,
        y,
        w: axis === 'h' ? length : 2,
        h: axis === 'v' ? length : 2,
      })),
    ),
  ]
  for (const n of nodes) {
    const rules = globals.get(n.id)
    if (!rules) continue
    const cells = []
    const height = 16
    let row = 0,
      width = 0,
      w = 0
    for (const rule of rules) {
      // 11px monospace advances by ~6.6px. Each label gets 2px on
      // either side, with no dead space between adjacent hit areas.
      const size = Math.round(6.6 * rule.label.length) + 4
      if (width && width + size > Math.max(86, n.w / 2 - 12)) {
        row++
        width = 0
      }
      cells.push({ ...rule, x: width, y: (height + 2) * row, w: size, h: height })
      width += size
      w = Math.max(w, width)
    }
    const h = row * (height + 2) + height
    const above = n.top - 3 - h / 2
    const right = n.right + 3 + w / 2
    const candidates = [
      { x: n.right - w / 2, y: above },
      { x: right, y: n.top + h / 2 },
      { x: right, y: above },
      { x: n.right - w / 2, y: above - h - 4 },
    ]
    const clear = (p) =>
      !obstacles.some((r) => Math.abs(r.x - p.x) < (r.w + w) / 2 + 3 && Math.abs(r.y - p.y) < (r.h + h) / 2 + 3)
    const point = candidates.find(clear) ?? candidates[0]
    const badge = { state: n.id, cells, w, h, ...point }
    obstacles.push(badge)
    badges.push(badge)
  }
  return badges
}
