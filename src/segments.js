// A horizontal segment stores one Y coordinate and a vertical one stores
// one X coordinate. A corner is the intersection of neighbouring segments.
const cross = (axis) => (axis === 'h' ? 'y' : 'x')
const other = (axis) => (axis === 'h' ? 'v' : 'h')
const axisOf = (a, b) => (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? 'h' : 'v')
const fromPort = (side) => (side === 'left' || side === 'right' ? 'h' : 'v')
const epsilon = 1e-6
const same = (a, b) => Math.abs(a - b) < epsilon
const between = (a, b, i, n) => a + ((b - a) * i) / n

export function describeSegments(points) {
  return points.slice(1).map((b, i) => {
    const a = points[i]
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      axis: axisOf(a, b),
      length: Math.hypot(b.x - a.x, b.y - a.y),
    }
  })
}

// Removing a zero-length segment also merges its collinear neighbours.
export function clean(points) {
  const out = []
  for (const p of points) {
    let b = out.at(-1)
    if (b && same(b.x, p.x) && same(b.y, p.y)) continue
    const a = out.at(-2)
    if (a && ((same(a.x, b.x) && same(b.x, p.x)) || (same(a.y, b.y) && same(b.y, p.y)))) {
      out.pop()
      if (same(a.x, p.x) && same(a.y, p.y)) continue
    }
    out.push(p)
  }
  return out
}

// Only store the free, interior segments. Their offsets follow both ports
// during reflow without introducing diagonal lines or accumulating rounding.
export function encode(points) {
  const a = points[0],
    b = points.at(-1)
  const first = axisOf(a, points[1])
  if (points.length === 2) return { first, offsets: [0] }
  const offsets = []
  const n = points.length - 2
  for (let i = 1; i < n; i++) {
    const key = cross(i % 2 ? other(first) : first)
    offsets.push(points[i][key] - between(a[key], b[key], i, n))
  }
  return { first, offsets }
}
export function reverseTracks(tracks) {
  if (!tracks) return undefined
  return {
    first: tracks.offsets.length % 2 ? tracks.first : other(tracks.first),
    offsets: [...tracks.offsets].reverse(),
  }
}
export function trackPath(start, end, tracks) {
  const { first, offsets } = tracks
  const n = offsets.length + 1
  const out = [start]
  for (let i = 1; i <= n; i++) {
    const key = cross(i % 2 ? other(first) : first)
    const value = i === n ? end[key] : between(start[key], end[key], i, n) + offsets[i - 1]
    out.push({ ...out.at(-1), [key]: value })
  }
  return clean([...out, end])
}

// Legacy projects may include free-angle bends. Keep the old path on
// load, converting it to connected right angles only on a segment edit.
function squared(edge, index) {
  const { points } = edge
  const out = [points[0]]
  let segment = index
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i],
      b = points[i + 1]
    const dx = b.x - a.x,
      dy = b.y - a.y
    if (i === index) segment = out.length - 1
    if (!same(dx, 0) && !same(dy, 0)) {
      const axis = axisOf(a, b)
      const key = cross(axis)
      const startOnAxis = i === 0 && fromPort(edge.startPort) === axis
      const endOnAxis = i === points.length - 2 && fromPort(edge.endPort) === axis
      const d = startOnAxis ? a[key] : endOnAxis ? b[key] : (a[key] + b[key]) / 2
      if (!same(a[key], d)) {
        out.push({ ...a, [key]: d })
        if (i === index) segment++
      }
      if (!same(b[key], d)) out.push({ ...b, [key]: d })
    }
    out.push(b)
  }
  return { path: out, index: segment }
}

// Keep a short lead leaving a fixed port when moving the first or last
// segment. This also lets a single straight run be pulled into a detour.
function lead(a, b, key) {
  const along = key === 'y' ? 'x' : 'y'
  const length = b[along] - a[along]
  return { ...a, [along]: a[along] + Math.sign(length) * Math.min(18, Math.abs(length) / 3) }
}

// Collect references once, before a drag can reroute any of the wires.
// Only bridge an open gap. Snapping overlapping runs on top of each other
// would make unrelated transitions look like a shared branch.
export function segmentReferences(graph, edge, index) {
  const key = cross(edge.segments[index].axis)
  const along = key === 'x' ? 'y' : 'x'
  const a = edge.points[index][along]
  const b = edge.points[index + 1][along]
  const low = Math.min(a, b)
  const high = Math.max(a, b)
  const refs = []
  const occupied = new Set()
  function add(reference, value, start, end) {
    if (start > high) refs.push({ reference, value, from: high, to: start })
    else if (end < low) refs.push({ reference, value, from: end, to: low })
    else occupied.add(value)
  }
  function runs(id, points) {
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1]
      const q = points[i]
      if (!same(p[key], q[key]) || same(p[along], q[along])) continue
      add(id, p[key], Math.min(p[along], q[along]), Math.max(p[along], q[along]))
    }
  }
  for (const wire of graph.edges) {
    if (wire.id !== edge.id && !wire.handles.length) runs(wire.id, wire.points)
  }
  for (const dot of graph.junctions) {
    if (dot.edgeIds.includes(edge.id)) continue
    runs(dot.key, dot.points)
    add(dot.key, dot[key], dot[along], dot[along])
  }
  for (const node of graph.nodes) {
    if (node.role === 'note') continue
    if (key === 'x') add(node.id, node.x, node.top, node.bottom)
    else add(node.id, node.y, node.left, node.right)
  }
  // A farther reference on the same axis must not pull the moving
  // segment onto a nearer wire or through a state in its own row.
  return refs.filter((ref) => !occupied.has(ref.value))
}

// The first or last jog can be too short to have a parallel neighbour.
// Use the actual port (including its custom offset), independent of zoom.
export function segmentSnap(edge, i, dx, dy, zoom) {
  const segment = edge.segments[i]
  const key = cross(segment.axis)
  const target = segment[key] + (key === 'x' ? dx : dy)
  let closest = null
  function consider(value, radius, port) {
    const distance = Math.abs(target - value) * zoom
    if (distance <= radius && (!closest || distance < closest.distance)) closest = { value, distance, port }
  }
  if (edge.start && fromPort(edge.startPort) === segment.axis) consider(edge.start[key], 7, 'from')
  if (edge.end && fromPort(edge.endPort) === segment.axis) consider(edge.end[key], 7, 'to')
  for (const j of [i - 2, i + 2]) {
    const other = edge.segments[j]
    if (other?.axis === segment.axis && same(edge.points[j][key], edge.points[j + 1][key]))
      consider(other[key], 4)
  }
  return closest
}

// Existing port and jog snaps take precedence. Preview one candidate
// before snapping and compare distances in screen pixels at every zoom.
export function segmentAlignment(edge, i, dx, dy, zoom, refs) {
  const snap = segmentSnap(edge, i, dx, dy, zoom)
  if (snap) return { snap }
  const segment = edge.segments[i]
  const key = cross(segment.axis)
  const delta = key === 'x' ? dx : dy
  if (Math.abs(delta) * zoom < 1) return {}
  let best
  let distance = Infinity
  for (const ref of refs) {
    const error = Math.abs(segment[key] + delta - ref.value) * zoom
    if (error > 14 || error > distance) continue
    if (error === distance && ref.to - ref.from >= best.to - best.from) continue
    distance = error
    best = ref
  }
  if (!best) return {}
  const active = distance <= 6
  const guide = {
    orientation: key === 'x' ? 'vertical' : 'horizontal',
    reference: best.reference,
    moving: edge.id,
    from: best.from,
    to: best.to,
    lines: [{ key: 'segment', at: best.value, active }],
  }
  return { snap: active ? best : null, guides: [guide] }
}

export function segmentPatch(edge, i, dx, dy, zoom, snap = segmentSnap(edge, i, dx, dy, zoom)) {
  const key = cross(edge.segments[i].axis)
  const delta = key === 'x' ? dx : dy
  if (Math.abs(delta) * zoom < 1) return null
  const { path, index } = squared(edge, i)
  const a = path[index],
    b = path[index + 1]
  // A segment meeting the middle of a stem slides along it. The hidden
  // part back to the routing anchor is restored below, without an extra jog.
  const first = index === 0 && !edge.slidingStart,
    last = index === path.length - 2 && !edge.slidingEnd
  const value = snap?.value ?? a[key] + delta
  if (same(value, a[key])) return null
  const left = first ? lead(a, b, key) : a
  const right = last ? lead(b, a, key) : b
  const next = clean([
    ...path.slice(0, index),
    ...(first ? [a, left] : []),
    { ...left, [key]: value },
    { ...right, [key]: value },
    ...(last ? [right, b] : []),
    ...path.slice(index + 2),
  ])
  if (next.length < 2 || (edge.from === edge.to && next.length < 4)) return null
  // Snapping a detour back onto the direct run is the drag equivalent of Reset path.
  if (next.length === 2 && edge.canStraighten) return { style: 'straight', tracks: undefined, bends: undefined }
  // A secondary junction only trims the displayed line. Store tracks
  // relative to the primary dot so edits survive a reflow or a removed sibling.
  const full = edge.fullBranch ? clean([edge.fullBranch[0], ...next, edge.fullBranch.at(-1)]) : next
  if (full.length < 2) return null
  return { style: 'polyline', tracks: encode(full), bends: undefined }
}

// A label may cover a polyline, and the hit areas overlap at a corner.
// Resolve a press to the closest stroke, even away from the visible handle.
export function segmentAt(edge, p, zoom) {
  let best = 7 / Math.max(zoom, 0.35),
    index = -1
  edge.segments.forEach(({ length }, i) => {
    if (!length) return
    const a = edge.points[i],
      b = edge.points[i + 1]
    const dx = b.x - a.x,
      dy = b.y - a.y
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (length * length)))
    const d = Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
    if (d < best) {
      best = d
      index = i
    }
  })
  return index
}
