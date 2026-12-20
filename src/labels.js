import { frameIndex, gapMidpoint } from './groupLayout.js'
import { labelPoint } from './labelPosition.js'

// A multi-line condition can exceed the gap between the two endpoints.
// Look along the horizontal and vertical axes for the nearest clear space.
// Keep the original line midpoint for a leader when the label moves away.
function nearestGap(center, intervals) {
  let best = center,
    start = Infinity,
    end = -Infinity
  for (const [a, b] of intervals.sort((a, b) => a[0] - b[0])) {
    if (a > center && a >= end) break
    if (a >= end) start = a
    end = Math.max(end, b)
    if (start < center && center < end) best = center - start < end - center ? start : end
  }
  return best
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
    const from = frames.get(e.from)
    const to = frames.get(e.to)
    if (from !== to) e.mid = gapMidpoint(e, from ?? byNode.get(e.from), to ?? byNode.get(e.to))
    else {
      // Opposite legs of a return path need not be equally long. Center the
      // condition between the facing edges of the states, not halfway along
      // the wire. Fork and merge labels keep their own private segment.
      if (!e.global && !e.junctionKey && !e.mergeKey)
        e.mid = gapMidpoint(e, byNode.get(e.from), byNode.get(e.to))
      if (runs.length) clearCrossing(e, sliding(e) ? runs : moved)
    }
    // Keep the automatic attachment even on a manually positioned wire.
    // A leader may push the drawn text away from this point afterwards.
    e.autoMid = e.mid
    if (e.labelRatio !== undefined) e.mid = labelPoint(e)
    const { x, y } = e.mid
    const horizontal = [],
      vertical = []
    const w = e.labelWidth,
      h = e.labelHeight
    let blocked = false
    const nearby =
      neighbours
        .get(e.id)
        ?.flat()
        .filter((line) => line.id !== e.id) ?? []
    // A condition belongs inside a frame only if both states belong to it.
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
    for (const n of nearby.length ? occupied.concat(nearby) : occupied) {
      const dx = (n.w + w) / 2 + 5,
        dy = (n.h + h) / 2 + 5
      const overX = Math.abs(n.x - x) < dx,
        overY = Math.abs(n.y - y) < dy
      if (overX) vertical.push([n.y - dy, n.y + dy])
      if (overY) horizontal.push([n.x - dx, n.x + dx])
      if (overX && overY) blocked = true
    }
    if (blocked) {
      const nextX = nearestGap(x, horizontal)
      const nextY = nearestGap(y, vertical)
      e.wireMid = e.mid
      e.mid = Math.abs(nextX - x) < Math.abs(nextY - y) ? { x: nextX, y } : { x, y: nextY }
    }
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
