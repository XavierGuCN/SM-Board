import { avoidText, crosses } from './textRouting.js'
import { anchor, shaped, outsideControl } from './outline.js'
import { describeSegments, trackPath } from './segments.js'
// Stored offsets follow their endpoints when a state moves or its signal rows change.
const add = (a, b, k = 1) => ({ x: a.x + k * b.x, y: a.y + k * b.y })
const sub = (a, b) => add(a, b, -1)
const mix = (a, b, t = 0.5) => add(a, sub(b, a), t)
const dot = (a, b) => a.x * b.x + a.y * b.y
const normal = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } }
const tangent = (v) => ({ x: -v.y, y: v.x })
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const coord = (p) => p.x + ',' + p.y
const base = (start, end, i, count) => mix(start, end, (i + 1) / (count + 1))

export function encodeControls(start, end, points) {
  return [sub(points[0], start), sub(points[1], end)]
}

function sideOf(point, card) {
  const distanceTo = (side) => Math.abs(card[side] - (normal[side].x ? point.x : point.y))
  return Object.keys(normal).reduce((a, b) => (distanceTo(a) < distanceTo(b) ? a : b))
}

// Compute free bends outside the bounding rectangles. Extend each terminal
// run along its axis to the real outline only after choosing the route.
function outside(n, p, dir, pad = 0) {
  if (!shaped(n)) return p
  return dir.x ? { x: n.x + dir.x * (n.w / 2 + pad), y: p.y } : { x: p.x, y: n.y + dir.y * (n.h / 2 + pad) }
}

// Keep generated routes free of zero-length runs.
function simplify(points) {
  const path = []
  for (const point of points) {
    const a = path.at(-2),
      b = path.at(-1)
    if (b && distance(b, point) < 0.001) continue
    if (a && Math.abs(distance(a, b) + distance(b, point) - distance(a, point)) < 0.001) path.pop()
    path.push(point)
  }
  return path
}

function polyline(start, end, u, v, nodes, maxLead = 32) {
  // A loop may use exactly the same port twice. Spread its first and
  // last segments apart to keep the loop and both tangents visible.
  if (nodes[0] === nodes[1] && dot(u, v) === 1 && distance(start, end) < 26) {
    const dir = dot(sub(start, end), tangent(u)) < 0 ? -1 : 1
    const side = (p, d, s) => add(add(p, u, d), tangent(u), s * dir * 34)
    // The arrow tip is padded away from the node. Share the outside
    // coordinate explicitly so the far segment stays perpendicular.
    const outside = side(start, 70, 1)
    const back = side(end, 26, -1)
    return [
      add(start, u, 26),
      side(start, 26, 1),
      outside,
      u.x ? { x: outside.x, y: back.y } : { x: back.x, y: outside.y },
      back,
      add(end, v, 26),
    ]
  }
  const span = dot(sub(end, start), u)
  const margin = dot(u, v) === -1 && span > 0 ? Math.min(maxLead, span / 3) : 36
  const a = add(start, u, margin),
    b = add(end, v, margin)
  const candidates = []
  // Adjacent sides can often connect with a single corner.
  if (dot(u, v) === 0) candidates.push([{ x: a.x, y: b.y }], [{ x: b.x, y: a.y }])
  // Prefer a central crossbar. For collinear ends, try short jogs on
  // both sides so the polyline immediately has visible editing handles.
  const mid = mix(a, b)
  const jog = (u.x ? start.y < nodes[0].y : start.x < nodes[0].x) ? -44 : 44
  for (const d of [0, jog, -jog]) {
    candidates.push([
      { x: mid.x + d, y: a.y },
      { x: mid.x + d, y: b.y },
    ])
    candidates.push([
      { x: a.x, y: mid.y + d },
      { x: b.x, y: mid.y + d },
    ])
  }
  // If a port faces away from its destination, allow the path to pass
  // around the edges of the cards instead of crossing the card body.
  for (const x of [Math.min(...nodes.map((n) => n.left)) - 42, Math.max(...nodes.map((n) => n.right)) + 42]) {
    candidates.push([
      { x, y: a.y },
      { x, y: b.y },
    ])
  }
  for (const y of [Math.min(...nodes.map((n) => n.top)) - 42, Math.max(...nodes.map((n) => n.bottom)) + 42]) {
    candidates.push([
      { x: a.x, y },
      { x: b.x, y },
    ])
  }
  let best = [],
    score = Infinity
  for (const via of candidates) {
    const path = simplify([start, a, ...via, b, end])
    let cost = path.length === 2 ? 1e5 : path.length * 15
    for (let i = 1; i < path.length; i++) {
      const p = path[i - 1],
        q = path[i]
      cost += distance(p, q)
      if (i >= 2 && dot(sub(p, path[i - 2]), sub(q, p)) < 0) cost += 1e6
      if (nodes.some((n) => crosses(p, q, n))) cost += 1e7
    }
    if (cost < score) {
      score = cost
      best = path.slice(1, -1)
    }
  }
  return best
}

export function alongPath(points, t) {
  const lengths = points.slice(1).map((p, i) => distance(points[i], p))
  let remaining = lengths.reduce((sum, len) => sum + len, 0) * t
  let i = 0
  while (i < lengths.length - 1 && remaining > lengths[i]) remaining -= lengths[i++]
  return mix(points[i], points[i + 1], lengths[i] ? remaining / lengths[i] : 0)
}

function linearPath(start, end, vertices, editable) {
  const points = [start, ...vertices, end]
  const mid = alongPath(points, 0.5)
  return {
    path: 'M' + points.map(coord).join(' L'),
    points,
    mid,
    handles: [],
    segments: editable ? describeSegments(points) : [],
  }
}

// Elevating one quadratic to a cubic preserves its single bend while
// keeping both handles independently editable.
const arcThrough = (a, b, control) => [mix(a, control, 2 / 3), mix(b, control, 2 / 3)]

function arcControls(start, end, u, v, card, k) {
  const chord = sub(end, start)
  const length = distance(start, end)
  const perpendicular = tangent({ x: chord.x / length, y: chord.y / length })
  const lane = dot(sub(start, card), tangent(u))
  const flip = dot(u, v) === 0 ? dot(perpendicular, u) < 0 : Math.abs(dot(chord, tangent(u))) < 0.01 && lane < 0
  // Scale the default bow down on short links. Limit it smoothly between
  // facing sides so even a steep diagonal leaves and enters outside the cards.
  const bow = (flip ? -k : k) * Math.min(1, length / 300)
  const shift = { x: perpendicular.x * 2 * bow, y: perpendicular.y * 2 * bow }
  const pressure = Math.max(0, -dot(shift, u) / dot(chord, u), dot(shift, v) / dot(chord, v))
  return arcThrough(start, end, add(mix(start, end), shift, 1 / Math.hypot(1, pressure / 0.42)))
}

function returnControls(start, end, u, v, cards, k) {
  const chord = sub(end, start)
  const along = dot(chord, u),
    facing = dot(u, v)
  const t = tangent(u)
  // A same-side arc or return loop always needs some outward clearance.
  // Vary compact arcs more gradually to avoid flattening the loop.
  const depth = (d) => (k >= 50 ? d + (k - 50) : d + (k - 50) * Math.min(d / 500, 0.5))
  const sideBySide = Math.abs(dot(chord, t)) > cards.reduce((sum, n) => sum + (u.x ? n.h : n.w) / 2, 0)
  if (facing === 1 && (cards[0] === cards[1] || sideBySide)) {
    const spread = Math.abs(dot(chord, t)) < 26 ? (dot(chord, t) > 0 ? -52 : 52) : 0
    return [
      add(add(start, u, depth(86) + Math.max(0, along)), t, spread),
      add(add(end, v, depth(86) + Math.max(0, -along)), t, -spread),
    ]
  }
  // A perpendicular link can go around one corner, e.g. from the bottom
  // of a state to the left side of the state below it. Measure from the
  // facing port, whichever end that is.
  if (facing === 0) {
    const [a, b, out, side, target] = along > 0 ? [start, end, u, v, cards[1]] : [end, start, v, u, cards[0]]
    const gap = dot(sub(target, a), out) - (out.x ? target.w : target.h) / 2
    // With less than a pixel of clearance this construction would push
    // the control point arbitrarily far away. Use the detour below instead.
    if (gap >= 1) {
      const span = dot(sub(b, a), out)
      const reach = Math.max(0, dot(sub(b, a), side))
      // Cross the target's side before its near edge. At t = 0.8 sqrt(gap/span)
      // the quadratic has advanced at most (0.64 + 0.25) of the gap.
      const clearance = (reach / 2) * (1.25 * Math.sqrt(span / gap) - 1)
      const corner = add(add(a, out, gap / 2), side, reach + clearance + depth(36))
      return arcThrough(start, end, corner)
    }
  }
  // Ports facing away from one another may require a detour around both
  // cards. Fit the cubic to that route only when a single arc cannot clear it.
  const route = [start, ...polyline(start, end, u, v, cards), end]
  const a = alongPath(route, 1 / 3),
    b = alongPath(route, 2 / 3)
  const offCenter = (p, n, dir) => (dir.x ? Math.abs(p.y - n.y) / n.h : Math.abs(p.x - n.x) / n.w)
  const scale = 1 + 1.2 * Math.max(offCenter(start, cards[0], u), offCenter(end, cards[1], v))
  const control = (s, e, p, q, dir) => {
    const delta = add(add(add({ x: 0, y: 0 }, sub(p, s), 3), sub(q, s), -1.5), sub(e, s), 1 / 3)
    const span = dot(sub(e, s), dir)
    const outward = dot(delta, dir) * scale
    const clearance = Math.max(outward, span > 0 ? 30 : 70, -span * 0.46)
    return add(add(s, delta, scale), dir, depth(clearance) - outward)
  }
  return [control(start, end, a, b, u), control(end, start, b, a, v)]
}

function curvedPath(start, end, handles) {
  const [a, b] = handles
  const mid = mix(mix(start, end), mix(a, b), 0.75)
  return {
    path: 'M' + coord(start) + ' C' + coord(a) + ' ' + coord(b) + ' ' + coord(end),
    points: [start, a, b, end],
    mid,
    handles,
    segments: [],
  }
}

// Use the actual ports, including custom offsets and the projected points on
// non-rectangular states. The centers of the two states may not line up.
function facing(start, end, u, v) {
  return dot(u, v) === -1 && dot(sub(end, start), u) > 0
}
function aligned(start, end, u, v) {
  return facing(start, end, u, v) && Math.abs(dot(sub(end, start), tangent(u))) < 0.25
}

// An explicit choice of Polyline can still request bends. Both it and Auto
// must route around intervening states when a manual detour is removed.
function automaticPath(start, end, lead, tail, u, v, a, b, obstacles, lane, forceBends) {
  const opposed = a !== b && facing(start, end, u, v)
  let via = lane?.via
  if (!forceBends && a !== b && aligned(start, end, u, v)) via = []
  else if (!forceBends && !via && opposed && dot(sub(tail, lead), u) > 0) {
    const mid = mix(lead, tail)
    // Center the crossbar between the two outlines, excluding the arrow inset.
    if (u.y) mid.y = u.y > 0 ? (a.bottom + b.top) / 2 : (a.top + b.bottom) / 2
    via = u.x
      ? [
          { x: mid.x, y: start.y },
          { x: mid.x, y: end.y },
        ]
      : [
          { x: start.x, y: mid.y },
          { x: end.x, y: mid.y },
        ]
  }
  via ??= polyline(lead, tail, u, v, [a, b])
  const points = [start, ...via, end]
  const blockers = obstacles.filter(
    (n) =>
      n.role !== 'note' && n !== a && n !== b && points.some((q, i) => i > 0 && crosses(points[i - 1], q, n)),
  )
  if (!blockers.length) {
    const result = linearPath(start, end, via, true)
    if (lane?.mid && via === lane.via) result.mid = lane.mid
    return result
  }

  // Leave enough space to turn before reaching the first obstruction.
  let margin = 32
  for (const n of blockers) {
    const radius = (u.x ? n.w : n.h) / 2
    const gap = Math.min(dot(sub(n, lead), u), dot(sub(n, tail), v)) - radius
    if (opposed) margin = Math.min(margin, Math.max(0, gap / 2))
  }
  return linearPath(start, end, polyline(lead, tail, u, v, [a, b, ...blockers], margin), true)
}

export function edgePath(edge, a, b, automatic, obstacles = [], followPorts = false) {
  const fixedStart = edge.fromPort && edge.fromPort !== 'auto'
  const fixedEnd = edge.toPort && edge.toPort !== 'auto'
  const autoStart = automatic.startPort ?? sideOf(automatic.start, a)
  const autoEnd = automatic.endPort ?? sideOf(automatic.end, b)
  const style = edge.style || 'auto'
  let startPort = fixedStart ? edge.fromPort : autoStart
  let endPort = fixedEnd ? edge.toPort : autoEnd
  let start = fixedStart ? anchor(a, startPort, edge.fromRatio) : automatic.start
  let end = fixedEnd ? anchor(b, endPort, edge.toRatio, 3) : automatic.end
  const loop = a === b
  // A straight line cannot use the auto-router's exterior return lane.
  if (style === 'straight' && !loop && automatic.via) {
    const vertical = Math.abs(b.y - a.y) - (a.h + b.h) / 2 > Math.abs(b.x - a.x) - (a.w + b.w) / 2
    if (!fixedStart) {
      startPort = vertical ? (a.y < b.y ? 'bottom' : 'top') : a.x < b.x ? 'right' : 'left'
      start = anchor(a, startPort)
    }
    if (!fixedEnd) {
      endPort = vertical ? (a.y < b.y ? 'top' : 'bottom') : a.x < b.x ? 'left' : 'right'
      end = anchor(b, endPort, 0.5, 3)
    }
  }
  const u = normal[startPort],
    v = normal[endPort]
  const lead = outside(a, start, u)
  const tail = outside(b, end, v, 3)
  const generate = () => polyline(lead, tail, u, v, [a, b])
  const canStraighten =
    style === 'polyline' &&
    !loop &&
    aligned(start, end, u, v) &&
    !obstacles.some((n) => n !== a && n !== b && crosses(start, end, n))
  let result
  const generatedPolyline = style === 'polyline' && !edge.tracks && !edge.bends && !loop
  if (followPorts && canStraighten) result = linearPath(start, end, [], true)
  else if (style === 'auto' || generatedPolyline) {
    const lane = fixedStart || fixedEnd ? null : automatic
    result = automaticPath(start, end, lead, tail, u, v, a, b, obstacles, lane, generatedPolyline)
    const points = avoidText(result.points, obstacles, startPort, endPort, a, b)
    if (points !== result.points) result = linearPath(start, end, points.slice(1, -1), true)
  } else if (style === 'curve') {
    const manual = edge.controls?.length === 2
    const chord = sub(end, start)
    const direct = !loop && dot(chord, u) > 0 && dot(chord, v) < 0
    const k = edge.curvature ?? 50
    const controls = manual
      ? [add(start, edge.controls[0]), add(end, edge.controls[1])]
      : direct
        ? arcControls(start, end, u, v, a, k)
        : returnControls(lead, tail, u, v, [a, b], k)
    if (!manual) {
      controls[0] = outsideControl(a, start, controls[0])
      controls[1] = outsideControl(b, end, controls[1])
    }
    result = curvedPath(start, end, controls)
  } else if (style === 'polyline' || loop) {
    const editable = style === 'polyline'
    let vertices
    if (editable && edge.tracks) {
      const path = trackPath(start, end, edge.tracks)
      vertices = path.length < (loop ? 4 : 2) ? generate() : path.slice(1, -1)
    } else if (editable && edge.bends && (edge.bends.length || !loop)) {
      vertices = edge.bends.map((p, i) => add(base(start, end, i, edge.bends.length), p))
    } else if (!fixedStart && !fixedEnd && automatic.via) {
      vertices = automatic.via
    } else {
      vertices = generate()
    }
    if (shaped(a) || shaped(b)) {
      // Old projects could store free-angle bends. When changing shape,
      // join any such waypoints by orthogonal runs without moving a port.
      const square = []
      let p = start
      for (const q of [...vertices, end]) {
        if (p.x !== q.x && p.y !== q.y) {
          const horizontal = q === end ? !v.x : u.x
          square.push(horizontal ? { x: q.x, y: p.y } : { x: p.x, y: q.y })
        }
        if (q !== end) square.push(q)
        p = q
      }
      vertices = square
    }
    result = linearPath(start, end, vertices, editable)
  } else {
    result = linearPath(start, end, [], true)
  }
  return { ...result, start, end, startPort, endPort, canStraighten }
}
