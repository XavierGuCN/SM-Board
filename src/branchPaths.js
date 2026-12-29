import { avoidText, crosses } from './textRouting.js'
import { describeSegments, trackPath } from './segments.js'

const axis = (side) => (side === 'left' || side === 'right' ? 'x' : 'y')
const direction = (side) => (side === 'left' || side === 'top' ? -1 : 1)
const pathOf = (points) => 'M' + points.map(({ x, y }) => x + ',' + y).join(' L')

export function describeStem(points) {
  return { path: pathOf(points), points, start: points[0], end: points.at(-1) }
}

// Enter the dot in the original direction even after a sideways drag. Both
// perpendicular exits then remain available to the branches.
export function stemPath(start, point, side, incoming = false, lane = 0) {
  const end = { x: point.x, y: point.y }
  const points = [start]
  if (start.x !== end.x && start.y !== end.y) {
    const key = axis(side)
    const d = end[key] - start[key]
    const inset = Math.sign(d) * Math.min(18, Math.abs(d) / 2)
    const bend = lane ? start[key] + inset : end[key] - inset
    points.push({ ...start, [key]: bend }, { ...end, [key]: bend })
  }
  points.push(end)
  return describeStem(incoming ? points.reverse() : points)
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

function route(start, side, { end, endPort, to, lane, toDot, crossesDiagonal }, obstacles) {
  const target = obstacles.find((n) => n.id === to)
  const key = axis(endPort),
    sign = direction(endPort)
  // Turn outside the bounding box even if the tip is on a sloped outline.
  const rim = Math.max(sign * end[key], target ? sign * target[endPort] : -Infinity)
  const gap = sign * start[key] - rim
  const tail = toDot ? end : { ...end, [key]: sign * (rim + (gap > 0 ? Math.min(22, gap / 2) : 22)) }
  const forward = axis(side)
  const blocked = new Set()
  let best,
    score = Infinity
  function tryPath(...via) {
    const points = simplify([start, ...via, tail, end])
    if (!points || points.length < 2) return
    const first = points[1][forward] - start[forward]
    if (direction(side) * first < 0) return
    // A merge accepts a side approach, but never a U-turn along its stem.
    if (toDot && sign * (points.at(-2)[key] - end[key]) < 0) return
    // A side branch should split at the dot, not continue down the middle.
    // With perpendicular ports a single clear elbow continuing the stem
    // is already a distinct leg. Do not send it down a sibling's line.
    let cost = points.length * 16 + (first && key === forward ? 28 : 0)
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i]
      cost += Math.abs(b.x - a.x) + Math.abs(b.y - a.y)
      for (const n of obstacles) {
        if (n === target && i === points.length - 1) continue
        if (crosses(a, b, n)) {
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
  // Offset a reciprocal leg before entering the shared return line.
  // Keep the user's connection point and reject a blocked detour.
  if (lane && key === forward && sign !== direction(side) && gap > 28) {
    const turn = { ...tail, [cross]: end[cross] + lane }
    tryPath({ ...start, [cross]: turn[cross] }, turn)
    if (best && score < 1e6) return best
  }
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
  if (toDot) {
    // Approach both dots laterally when they face one another. Stagger
    // opposite diagonals so they cannot share the same middle segment.
    if (forward === key && start[cross] !== end[cross] && start[key] !== end[key]) {
      const span = end[cross] - start[cross]
      const turn = start[cross] + span * 0.42
      if (crossesDiagonal) {
        // Cross the opposite wire once in the open space between rows.
        const middle = (start[key] + end[key]) / 2
        const far = end[cross] - span * 0.32
        tryPath(
          { ...start, [cross]: turn },
          { [cross]: turn, [key]: middle },
          { [cross]: far, [key]: middle },
          { ...end, [cross]: far },
        )
        if (best && score < 1e6) return best
      }
      tryPath({ ...start, [cross]: turn }, { ...end, [cross]: turn })
      if (best && score < 1e6) return best
    }
    const x = (start.x + end.x) / 2,
      y = (start.y + end.y) / 2
    tryPath({ x, y: start.y }, { x, y: end.y })
    tryPath({ x: start.x, y }, { x: end.x, y })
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
  const points =
    best ?? (toDot ? [start, { x: end.x, y: start.y }, end] : [start, { x: tail.x, y: start.y }, tail, end])
  return avoidText(points, obstacles, side, endPort, null, target)
}

// A top-to-top return should leave the group above the title. When the
// shared line is lower, step down just outside the frame, keeping the
// dot and the rest of the horizontal run at their original height.
function clearGroupTitle(points, junction, landing, obstacles) {
  if (points.length !== 3 || junction.side !== 'top' || landing.endPort !== 'top') return points
  const frame = junction.frames?.get(landing.to)
  if (!frame || frame === junction.frames.get(junction.to ?? junction.from)) return points
  const [dot, turn, end] = points
  if (turn.y !== dot.y || dot.y <= frame.top - 10 || dot.y > frame.headerBottom) return points
  const x = dot.x > frame.right ? frame.right + 18 : frame.left - 18
  if ((dot.x - x) * (x - end.x) <= 0 || Math.abs(dot.x - x) < 18) return points
  const y = frame.top - 18
  const detour = [dot, { x, y: dot.y }, { x, y }, { x: end.x, y }, end]
  for (const box of obstacles) {
    if (box.id === landing.to) continue
    if (detour.some((p, i) => i && crosses(detour[i - 1], p, box))) return points
  }
  return detour
}

export function branchPath(junction, edge, obstacles = []) {
  const dot = { x: junction.x, y: junction.y }
  const incoming = junction.incoming
  const start = incoming ? edge.start : dot
  const end = incoming ? dot : edge.end
  const manual = edge.style === 'polyline' && edge.tracks && trackPath(start, end, edge.tracks)
  if (manual?.length >= 2) return describeBranch(manual, edge)
  // Solve both kinds of fan from the dot towards the card, then orient
  // the painted path so selection and flow always run from source to target.
  const lane = junction.returnPeers?.has(edge.from) ? junction.lane : 0
  const landing = incoming ? { end: start, endPort: edge.startPort, to: edge.from, lane } : edge
  const points = clearGroupTitle(route(dot, junction.side, landing, obstacles), junction, landing, obstacles)
  return describeBranch(incoming ? points.reverse() : points, edge)
}

export function betweenJunctions(fork, merge, edge, obstacles, diagonals) {
  const start = { x: fork.x, y: fork.y }
  const end = { x: merge.x, y: merge.y }
  const manual = edge.style === 'polyline' && edge.tracks && trackPath(start, end, edge.tracks)
  if (manual?.length >= 2) return describeBranch(manual, edge)
  const forward = axis(fork.side)
  const cross = forward === 'y' ? 'x' : 'y'
  const diagonal = (a, b) => JSON.stringify([forward, start[forward], end[forward], a[cross], b[cross]])
  const crossesDiagonal = diagonals.has(diagonal(end, start))
  diagonals.add(diagonal(start, end))
  const points = route(start, fork.side, { end, endPort: merge.side, toDot: true, crossesDiagonal }, obstacles)
  return describeBranch(points, edge)
}

// Labels and drag handles belong to the unshared part of the transition.
export function describeBranch(points, edge) {
  const segments = describeSegments(points)
  const room = (s) => s.length - ((s.axis === 'v' ? edge.labelHeight : edge.labelWidth) || 0)
  // Keep merge labels anchored at the source, including when a long
  // condition needs to be displaced with a short leader by placeLabels.
  const preferred = edge.mergeKey
    ? (segments.find((s) => s.axis === segments[0].axis && room(s) >= 12) ?? segments[0])
    : segments.findLast((s) => room(s) >= 18)
  const label = preferred || segments.reduce((a, b) => (room(a) > room(b) ? a : b))
  return { path: pathOf(points), points, mid: { x: label.x, y: label.y }, handles: [], segments }
}
