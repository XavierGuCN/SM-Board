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
  const labels = edges.filter((e) => e.labelWidth).sort((a, b) => a.labelHeight - b.labelHeight)
  for (const e of labels) {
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
