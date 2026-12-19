import { describeSegments, trackPath } from './segments.js'

const axis = (side) => (side === 'left' || side === 'right' ? 'x' : 'y')
const direction = (side) => (side === 'left' || side === 'top' ? -1 : 1)
const pathOf = (points) => 'M' + points.map(({ x, y }) => x + ',' + y).join(' L')

// Enter the dot in the original direction even after a sideways drag. Both
// perpendicular exits then remain available to the branches.
export function stemPath(start, point, side) {
  const end = { x: point.x, y: point.y }
  const points = [start]
  if (start.x !== end.x && start.y !== end.y) {
    const key = axis(side)
    const d = end[key] - start[key]
    const bend = end[key] - Math.sign(d) * Math.min(18, Math.abs(d) / 2)
    points.push({ ...start, [key]: bend }, { ...end, [key]: bend })
  }
  points.push(end)
  return { path: pathOf(points), points }
}

// Merge parallel runs but reject reversals, especially at the final arrow.
function simplify(route) {
  const points = []
  for (const c of route) {
    const a = points.at(-2),
      b = points.at(-1)
    if (b && b.x === c.x && b.y === c.y) continue
    if (a && ((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y))) {
      if ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) < 0) return null
      points.pop()
    }
    points.push(c)
  }
  return points
}

function route(start, side, { end, endPort, to }, obstacles) {
  const target = obstacles.find((n) => n.id === to)
  const key = axis(endPort),
    sign = direction(endPort)
  // Turn outside the bounding box even if the tip is on a sloped outline.
  const rim = Math.max(sign * end[key], target ? sign * target[endPort] : -Infinity)
  const gap = sign * start[key] - rim
  const tail = { ...end, [key]: sign * (rim + (gap > 0 ? Math.min(22, gap / 2) : 22)) }
  const forward = axis(side)
  const blocked = new Set()
  let best,
    score = Infinity
  function tryPath(...via) {
    const points = simplify([start, ...via, tail, end])
    if (!points || points.length < 2) return
    const first = points[1][forward] - start[forward]
    if (direction(side) * first < 0) return
    // A side branch should split at the dot, not continue down the middle.
    let cost = points.length * 16 + (first ? 28 : 0)
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i]
      cost += Math.abs(b.x - a.x) + Math.abs(b.y - a.y)
      for (const n of obstacles) {
        if (n === target && i === points.length - 1) continue
        if (
          Math.max(a.x, b.x) > n.left &&
          Math.min(a.x, b.x) < n.right &&
          Math.max(a.y, b.y) > n.top &&
          Math.min(a.y, b.y) < n.bottom
        ) {
          blocked.add(n)
          cost += 1e6
        }
      }
    }
    if (cost < score) {
      score = cost
      best = points
    }
  }
  // When the dot is still over the receiving card, leave it in the
  // forward direction before correcting a small offset. Otherwise a
  // slight drag creates a second dot almost on top of the first.
  const cross = forward === 'x' ? 'y' : 'x'
  const inColumn =
    target &&
    (forward === 'y'
      ? start.x >= target.left && start.x <= target.right
      : start.y >= target.top && start.y <= target.bottom)
  if (inColumn && key === forward && sign !== direction(side) && gap > 0 && start[cross] !== end[cross]) {
    const bend = start[key] - sign * Math.min(16, gap / 3)
    tryPath({ ...start, [key]: bend }, { ...end, [key]: bend })
    if (best && score < 1e6) return best
  }
  tryPath({ x: start.x, y: tail.y })
  tryPath({ x: tail.x, y: start.y })
  if (!best || score >= 1e6) {
    // Detour around the cards in the way, without depending on distant rows.
    const boxes = [...blocked]
    if (target) boxes.push(target)
    const left = Math.min(start.x, tail.x, ...boxes.map((n) => n.left)) - 22
    const right = Math.max(start.x, tail.x, ...boxes.map((n) => n.right)) + 22
    const top = Math.min(start.y, tail.y, ...boxes.map((n) => n.top)) - 22
    const bottom = Math.max(start.y, tail.y, ...boxes.map((n) => n.bottom)) + 22
    for (const x of [left, right]) tryPath({ x, y: start.y }, { x, y: tail.y })
    for (const y of [top, bottom]) tryPath({ x: start.x, y }, { x: tail.x, y })
  }
  return best ?? [start, { x: tail.x, y: start.y }, tail, end]
}

export function branchPath(junction, edge, obstacles = []) {
  const start = { x: junction.x, y: junction.y }
  const manual = edge.style === 'polyline' && edge.tracks && trackPath(start, edge.end, edge.tracks)
  const points = manual?.length >= 2 ? manual : route(start, junction.side, edge, obstacles)
  return describeBranch(points, edge)
}

// Labels and drag handles belong to the part after the last fork.
export function describeBranch(points, edge) {
  const segments = describeSegments(points)
  // Prefer the last run to keep each condition next to its own destination.
  const room = (s) => s.length - ((s.axis === 'v' ? edge.labelHeight : edge.labelWidth) || 0)
  const label =
    segments.findLast((s) => room(s) >= 18) || segments.reduce((a, b) => (room(a) > room(b) ? a : b))
  return { path: pathOf(points), points, mid: { x: label.x, y: label.y }, handles: [], segments }
}
