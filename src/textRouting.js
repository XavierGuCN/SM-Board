import { clean } from './segments.js'

const horizontal = (side) => side === 'left' || side === 'right'
const sign = (side) => (side === 'left' || side === 'top' ? -1 : 1)

export function crosses(p, q, box) {
  return (
    Math.max(p.x, q.x) > box.left &&
    Math.min(p.x, q.x) < box.right &&
    Math.max(p.y, q.y) > box.top &&
    Math.min(p.y, q.y) < box.bottom
  )
}

const blocked = (points, box) => points.some((b, i) => i && crosses(points[i - 1], b, box))
const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)

// Leave a short run normal to a fixed port. At a junction, branches may
// also leave sideways, but should never double back along the shared stem.
function exit(point, side, card, pad) {
  if (!card) return point
  const key = horizontal(side) ? 'x' : 'y'
  const d = sign(side)
  return { ...point, [key]: d * Math.max(d * point[key], d * card[side] + pad) }
}

function backtracks(a, b, side) {
  const key = horizontal(side) ? 'x' : 'y'
  return (b[key] - a[key]) * sign(side) < 0
}

// Search the horizontal and vertical lanes bordering just the boxes
// encountered by this wire. Penalize bends to avoid tiny stair steps.
function bypass(start, end, from, to, boxes) {
  // A covered port has no exit at this clearance. In a long row or
  // column, first try a single parallel lane past all obstructions.
  if (boxes.some((box) => crosses(start, start, box) || crosses(end, end, box))) return
  if (start.x === end.x || start.y === end.y) {
    const vertical = start.x === end.x
    const axis = vertical ? 'x' : 'y'
    const blocking = boxes.filter((box) => crosses(start, end, box))
    const sides = [
      Math.min(...blocking.map((box) => (vertical ? box.left : box.top))),
      Math.max(...blocking.map((box) => (vertical ? box.right : box.bottom))),
    ]
    if (blocking.length) {
      for (const at of sides.sort((a, b) => Math.abs(a - start[axis]) - Math.abs(b - start[axis]))) {
        const near = { ...start, [axis]: at }
        const far = { ...end, [axis]: at }
        if (backtracks(start, near, from) || backtracks(end, far, to)) continue
        const lane = [start, near, far, end]
        if (!boxes.some((box) => blocked(lane, box))) return lane
      }
    }
  }
  const lanes = (key, a, b) =>
    [...new Set([start[key], end[key], ...boxes.flatMap((box) => [box[a], box[b]])])].sort((a, b) => a - b)
  const xs = lanes('x', 'left', 'right')
  const ys = lanes('y', 'top', 'bottom')
  const queue = []
  const seen = new Map()
  function visit(x, y, axis, prev) {
    const point = { x: xs[x], y: ys[y] }
    const cost = prev ? prev.cost + distance(prev.point, point) + (prev.axis !== axis ? 28 : 0) : 0
    const id = (x * ys.length + y) * 2 + axis
    if (seen.has(id) && seen.get(id) <= cost) return
    if (prev) {
      if (!prev.prev && backtracks(start, point, from)) return
      if (point.x === end.x && point.y === end.y && backtracks(end, prev.point, to)) return
      if (boxes.some((box) => crosses(prev.point, point, box))) return
    }
    seen.set(id, cost)
    queue.push({ x, y, point, axis, cost, id, estimate: cost + distance(point, end), prev })
  }
  visit(xs.indexOf(start.x), ys.indexOf(start.y), horizontal(from) ? 0 : 1)
  while (queue.length) {
    queue.sort((a, b) => b.estimate - a.estimate)
    const cur = queue.pop()
    if (seen.get(cur.id) < cur.cost) continue
    const { x, y, point } = cur
    if (point.x === end.x && point.y === end.y) {
      const path = []
      for (let p = cur; p; p = p.prev) path.push(p.point)
      return path.reverse()
    }
    if (x > 0) visit(x - 1, y, 0, cur)
    if (x + 1 < xs.length) visit(x + 1, y, 0, cur)
    if (y > 0) visit(x, y - 1, 1, cur)
    if (y + 1 < ys.length) visit(x, y + 1, 1, cur)
  }
}

// Keep existing routes, including hand-selected ports, until an automatic
// leg actually hits visible text. A detour may meet another box. Include
// that box on the next pass without adding distant rows to the search.
export function avoidText(points, obstacles, from, to, a, b) {
  const hits = obstacles.filter((n) => n.kind === 'text' && n !== a && n !== b && blocked(points, n))
  if (!hits.length) return points
  const start = points[0],
    end = points.at(-1)
  const active = new Set([a, b, ...hits].filter(Boolean))
  for (const pad of [10, 4, 1]) {
    const lead = exit(start, from, a, pad)
    const tail = exit(end, to, b, pad)
    while (true) {
      const boxes = [...active].map((n) => ({
        left: n.left - pad,
        right: n.right + pad,
        top: n.top - pad,
        bottom: n.bottom + pad,
      }))
      const path = bypass(lead, tail, from, to, boxes)
      if (!path) break
      const next = clean([start, ...path, end])
      const more = obstacles.filter((n) => !active.has(n) && blocked(next, n))
      if (!more.length) {
        if (next.length >= 2 && ![...active].some((n) => n !== a && n !== b && blocked(next, n))) return next
        break
      }
      for (const n of more) active.add(n)
    }
  }
  return points
}
