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
  const leg = edge.segments.find((s) => s.x === x && s.y === y)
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
  const next = nearestGap(leg[along], intervals)
  if (next !== leg[along] && Math.abs(next - leg[along]) + half + 8 <= leg.length / 2) {
    edge.mid = { ...edge.mid, [along]: next }
  }
}

export function placeLabels(edges, nodes, ports) {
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
    if (runs.length) clearCrossing(e, sliding(e) ? runs : moved)
    const { x, y } = e.mid
    const horizontal = [],
      vertical = []
    const w = e.labelWidth,
      h = e.labelHeight
    let blocked = false
    const siblings = neighbours
      .get(e.id)
      ?.flat()
      .filter((line) => line.id !== e.id)
    for (const n of siblings?.length ? occupied.concat(siblings) : occupied) {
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
