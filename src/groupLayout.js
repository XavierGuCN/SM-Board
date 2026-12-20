import { vertices } from './labelPosition.js'
import { junctionPosition, maxSideStem } from './junctions.js'

// The header takes more room than the other three edges. Always measure
// the gap from the painted frames, even if just one endpoint is grouped.
const inset = { left: 18, right: 18, top: 42, bottom: 18 }
const x = { coord: 'x', start: 'left', end: 'right', size: 'labelWidth' }
const y = { coord: 'y', start: 'top', end: 'bottom', size: 'labelHeight' }
const pad = (box, side) => (box.ids ? inset[side] : 0)

export function groupFrames(groups, lookup) {
  const frames = []
  for (const group of groups || []) {
    const members = group.ids.map((id) => lookup.get(id)).filter(Boolean)
    if (!members.length) continue
    const left = Math.min(...members.map((n) => n.left)) - inset.left
    const right = Math.max(...members.map((n) => n.right)) + inset.right
    const top = Math.min(...members.map((n) => n.top)) - inset.top
    const bottom = Math.max(...members.map((n) => n.bottom)) + inset.bottom
    frames.push({
      ...group,
      left,
      right,
      top,
      bottom,
      x: (left + right) / 2,
      y: (top + bottom) / 2,
      w: right - left,
      h: bottom - top,
    })
  }
  return frames
}

export function frameIndex(frames) {
  const index = new Map()
  for (const frame of frames) for (const id of frame.ids) index.set(id, frame)
  return index
}

// Use the inner bounds to determine which side faces the other box.
// The frames themselves may still overlap before spacing is applied.
function gap(a, b, axis) {
  const { coord, start, end } = axis
  if (a[coord] > b[coord]) [a, b] = [b, a]
  const from = a[end] - pad(a, end)
  const to = b[start] + pad(b, start)
  if (to < from) return null
  return { axis, from, to, space: b[start] - a[end], middle: (a[end] + b[start]) / 2, a, b }
}

function between(a, b, edge) {
  if (a === b) return
  const row = gap(a, b, y)
  const column = gap(a, b, x)
  if (!row || !column) return row || column
  if (!a.ids && !b.ids) {
    // An edited elbow can span both rows and columns. Parallel end runs
    // tell us which gap to use. Leave automatic obstacle detours alone.
    if (!edge?.tracks && !edge?.bends) return
    const horizontal = (port) => port === 'left' || port === 'right'
    if (horizontal(edge.startPort) !== horizontal(edge.endPort)) return
    const returning = edge.startPort === edge.endPort
    return horizontal(edge.startPort) === returning ? row : column
  }
  return row.space >= column.space ? row : column
}

// Insert space at an empty row or column boundary. All members beyond it
// move together, including the other columns of a multi-column diagram.
// Parallel requests at the same cut share space. Count any earlier cuts
// between the same two endpoints towards the requested minimum.
function expand(nodes, axis, requests, temporary = false) {
  if (!requests.length) return
  const { coord, start, end } = axis
  const ordered = [...nodes].sort((a, b) => a[start] - b[start])
  // A shorter neighbour may begin partway through the same row or column.
  // Move that band as one, up to the trailing edge of the preceding box.
  const starts = new Map()
  let first,
    last = -Infinity
  for (const n of ordered) {
    if (n[start] >= last) first = n[start]
    starts.set(n[start], first)
    last = Math.max(last, n[end])
  }
  for (const r of requests) r.to = Math.max(r.from, starts.get(r.to) ?? r.to)
  const cuts = []
  let offset = 0
  for (const { from, to, extra } of requests.sort((a, b) => a.to - b.to)) {
    let i = cuts.length - 1
    while (i >= 0 && cuts[i].at >= from) i--
    const needed = (cuts[i]?.offset ?? 0) + extra
    if (needed <= offset) continue
    offset = needed
    cuts.push({ at: to, offset })
  }
  let i = 0
  for (const node of ordered) {
    while (cuts[i] && cuts[i].at <= node[start]) i++
    const delta = i ? cuts[i - 1].offset : 0
    if (temporary) {
      node.conditionShift = delta
      node.displayY = node.y + delta
    }
    if (!delta) continue
    node[coord] += delta
    node[start] += delta
    node[end] += delta
  }
}

export function reserveConditionSpace(doc, nodes, ports, measureLabel) {
  const states = nodes.filter((n) => n.kind !== 'text')
  const lookup = new Map(states.map((n) => [n.id, n]))
  const frames = groupFrames(doc.groups, lookup)
  const byState = frameIndex(frames)
  const requests = { x: [], y: [] }
  function reserve(channel, minimum) {
    if (!channel || channel.space >= minimum) return
    requests[channel.axis.coord].push({ from: channel.from, to: channel.to, extra: minimum - channel.space })
  }
  // Leave a narrow gutter even if the priorities and labels are hidden.
  const boxes = frames.concat(states.filter((n) => !byState.has(n.id)))
  for (const [i, frame] of frames.entries()) {
    for (let j = i + 1; j < boxes.length; j++) {
      const other = boxes[j]
      if (
        frame.right + 24 <= other.left ||
        other.right + 24 <= frame.left ||
        frame.bottom + 24 <= other.top ||
        other.bottom + 24 <= frame.top
      )
        continue
      reserve(between(frame, other), 24)
    }
  }
  const verticalLabels = []
  const dots = new Map()
  for (const port of ports) {
    if (port.disabled) continue
    // A user-positioned dot may be pinned to the very row being moved.
    // Use its natural stem for clearance to avoid a feedback loop.
    const dot = junctionPosition({ ...port, preference: undefined }, lookup, doc.verticalGap)
    for (const id of dot.edgeIds) {
      if (!dots.has(id)) dots.set(id, [])
      dots.get(id).push(dot)
    }
  }
  for (const edge of doc.transitions) {
    const a = lookup.get(edge.from)
    const b = lookup.get(edge.to)
    if (!a || !b) continue
    const from = byState.get(a.id)
    const to = byState.get(b.id)
    const crossing = from !== to
    // Separate rows, never two neighbours in the same horizontal run.
    const channel = crossing ? between(from ?? a, to ?? b) : gap(a, b, y)
    if (!channel || a === b) continue
    if (!crossing && gap(a, b, x)) {
      const vertical = (side) => side === 'top' || side === 'bottom'
      const viaStem = dots.get(edge.id)?.some((dot) => vertical(dot.side))
      if (!viaStem && !vertical(edge.fromPort) && !vertical(edge.toPort) && edge.route !== 'vertical') continue
    }
    const label = measureLabel(edge, a, b, crossing)
    if (!crossing && !label.lines.length) continue
    if (!label.labelWidth) continue
    // Keep the midpoint on the private leg even if a fork or merge sits
    // outside the frame. Its shared stem must stay clear of the label.
    const { coord, start, end, size } = channel.axis
    let before = 0,
      after = 0
    for (const dot of dots.get(edge.id) ?? []) {
      const owner = dot.to ?? dot.from
      const state = lookup.get(owner)
      const box = crossing ? (byState.get(owner) ?? state) : state
      // A horizontal stem grows as the gutter opens. Allow for its final
      // length so another layout pass won't need to expand it again.
      const flexible = channel.axis === x
      if (box === channel.a && dot.side === end) {
        const position = flexible ? state[end] + maxSideStem : dot[coord]
        before = Math.max(before, position - box[end])
      }
      if (box === channel.b && dot.side === start) {
        const position = flexible ? state[start] - maxSideStem : dot[coord]
        after = Math.max(after, box[start] - position)
      }
    }
    // The label between two frames is centered in the full gap. Inside
    // a group (or outside all groups) it sits on its own private branch.
    const stems = crossing ? 2 * Math.max(before, after) : before + after
    if (crossing) reserve(channel, (channel.axis === y ? 24 : label[size]) + 32 + stems)
    if (channel.axis === y && label.lines.length) {
      // Leave room for the arrow even in a very tight manually stacked row.
      const padding = label.lines.length > 1 ? 40 : 24
      verticalLabels.push({ a, b, crossing, height: label.labelHeight + padding + stems })
    }
  }
  for (const axis of [y, x]) expand(states, axis, requests[axis.coord])

  // This second pass is reversible. Measure the remaining shortfall after
  // group frames and shared stems have reserved their ordinary spacing.
  if (!verticalLabels.length) return
  const updated = frameIndex(groupFrames(doc.groups, lookup))
  requests.y = []
  for (const { a, b, crossing, height } of verticalLabels) {
    const from = crossing ? (updated.get(a.id) ?? a) : a
    const to = crossing ? (updated.get(b.id) ?? b) : b
    reserve(gap(from, to, y), height)
  }
  expand(states, y, requests.y, true)
}

// Pick the point on the actual route in the middle of the free space.
// A bend can run along this line or cross it more than once. Prefer the
// crossing nearest the router's label, and never leave the private leg.
export function gapMidpoint(edge, a, b) {
  const channel = between(a, b, edge)
  if (!channel || ((a.ids || b.ids) && channel.space < edge[channel.axis.size])) return edge.mid
  const { axis, middle } = channel
  const coord = axis.coord
  const cross = axis === y ? 'x' : 'y'
  // If a whole segment lies across the center, use its own midpoint as
  // the single target. The 3px arrow inset can offset the bar by 1.5px.
  // Use the actual vertices since some automatic routes have no handles.
  let bar
  if (!edge.handles.length) {
    for (let i = 1; i < edge.points.length; i++) {
      const p = edge.points[i - 1],
        q = edge.points[i]
      if (p[coord] !== q[coord] || p[cross] === q[cross] || Math.abs(p[coord] - middle) > 1.5) continue
      const value = (p[cross] + q[cross]) / 2
      if (!bar || Math.abs(value - edge.mid[cross]) < Math.abs(bar[cross] - edge.mid[cross]))
        bar = { [coord]: p[coord], [cross]: value }
    }
  }
  if (bar) return bar
  if (edge.mid[coord] === middle) return edge.mid
  let best = Infinity
  let point = edge.mid
  const path = vertices(edge)
  for (let i = 1; i < path.length; i++) {
    const p = path[i - 1],
      q = path[i]
    if (middle < Math.min(p[coord], q[coord]) || middle > Math.max(p[coord], q[coord])) continue
    const span = q[coord] - p[coord]
    if (!span) continue
    const value = p[cross] + ((q[cross] - p[cross]) * (middle - p[coord])) / span
    const distance = Math.abs(value - edge.mid[cross])
    if (distance < best) {
      point = { [coord]: middle, [cross]: value }
      best = distance
    }
  }
  return point
}
