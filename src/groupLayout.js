import { vertices } from './labelPosition.js'
import { junctionPosition, maxSideStem } from './junctions.js'

// The header takes more room than the other three edges. Always measure
// the gap from the painted frames, even if just one endpoint is grouped.
const inset = { left: 18, right: 18, top: 42, bottom: 18 }
const x = { coord: 'x', start: 'left', end: 'right', size: 'labelWidth' }
const y = { coord: 'y', start: 'top', end: 'bottom', size: 'labelHeight' }
const pad = (box, side) => (box.ids ? inset[side] : 0)

function sizeFrame(frame) {
  const { left, right, top, bottom } = frame
  frame.x = (left + right) / 2
  frame.y = (top + bottom) / 2
  frame.w = right - left
  frame.h = bottom - top
  return frame
}

export function groupFrames(groups, lookup) {
  const frames = []
  for (const group of groups || []) {
    const members = group.ids.map((id) => lookup.get(id)).filter(Boolean)
    if (!members.length) continue
    const left = Math.min(...members.map((n) => n.left)) - inset.left
    const titleWidth = group.title ? Math.ceil(group.title.w) + 2 * group.title.x : 0
    const right = Math.max(Math.max(...members.map((n) => n.right)) + inset.right, left + titleWidth)
    const top = Math.min(...members.map((n) => n.top)) - inset.top
    const bottom = Math.max(...members.map((n) => n.bottom)) + inset.bottom
    frames.push(sizeFrame({ ...group, left, right, top, bottom }))
  }
  return frames
}

export function frameIndex(frames) {
  const index = new Map()
  for (const frame of frames) for (const id of frame.ids) index.set(id, frame)
  return index
}

// Fit the painted frame to the final runs, including dragged tracks and
// secondary junctions. Never feed this padding back into state positions
// or the next frame-relative junction calculation.
export function fitFramesToWires(frames, nodes, edges, junctions) {
  if (!frames.length) return
  const byState = frameIndex(frames)
  const runs = new Map()
  function inspect(frame, points) {
    if (!frame) return
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]
      const b = points[i]
      const axis = a.y === b.y ? y : a.x === b.x ? x : null
      if (!axis) continue
      const along = axis === y ? x : y
      const low = Math.min(a[along.coord], b[along.coord])
      const high = Math.max(a[along.coord], b[along.coord])
      // Only parallel runs alongside the frame need room. A normal
      // perpendicular arrival at the border should not change the box.
      if (Math.max(low, frame[along.start]) >= Math.min(high, frame[along.end])) continue
      const { start, end, coord } = axis
      const value = a[coord]
      if (value >= frame[start] + inset[start] && value <= frame[end] - inset[end]) continue
      const side = value < frame[coord] ? start : end
      if (!runs.has(frame)) runs.set(frame, { top: [], bottom: [], left: [], right: [] })
      runs.get(frame)[side].push(side === start ? frame[start] - value : value - frame[end])
    }
  }
  for (const edge of edges) {
    if (edge.handles.length) continue // Cubic control points are not wire segments.
    const from = byState.get(edge.from)
    const to = byState.get(edge.to)
    inspect(from, edge.points)
    if (to !== from) inspect(to, edge.points)
  }
  for (const dot of junctions) {
    const adjacent = new Set([byState.get(dot.from ?? dot.to)])
    for (const id of dot.peers) adjacent.add(byState.get(id))
    for (const frame of adjacent) inspect(frame, dot.points)
  }
  if (!runs.size) return
  const boxes = frames.concat(nodes.filter((n) => !byState.has(n.id)))
  for (const [frame, sides] of runs) {
    let next
    // Work from the inside out so clearing one line cannot put the
    // border on the next parallel line. Leave distant runs outside.
    for (const [side, distances] of Object.entries(sides)) {
      let extra = 0
      for (const d of distances.sort((a, b) => a - b)) {
        if (d - extra >= 18) break
        extra = d + inset[side]
      }
      if (!extra) continue
      next ??= { ...frame }
      next[side] += side === 'top' || side === 'left' ? -extra : extra
    }
    if (!next) continue
    // Keep the 24 px gutter to a neighbouring frame or ungrouped box.
    for (const box of boxes) {
      if (box === frame) continue
      for (const axis of [x, y]) {
        const along = axis === x ? y : x
        if (box[along.end] <= next[along.start] || box[along.start] >= next[along.end]) continue
        const { start, end } = axis
        if (box[end] <= frame[start])
          next[start] = Math.min(frame[start], Math.max(next[start], box[end] + 24))
        if (box[start] >= frame[end]) next[end] = Math.max(frame[end], Math.min(next[end], box[start] - 24))
      }
    }
    Object.assign(frame, sizeFrame(next))
  }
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

function between(a, b, edge, dots) {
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
  // There can be a large horizontal offset between two vertically connected
  // groups. A fork above the lower row still needs vertical clearance.
  if (edge) {
    const down = a === row.a
    const start = edge.startPort ?? edge.fromPort
    const end = edge.endPort ?? edge.toPort
    const ahead = down ? 'bottom' : 'top'
    const back = down ? 'top' : 'bottom'
    if ((start === ahead && (end === back || edge.junctionKey)) || (end === back && edge.mergeKey)) return row
    if (dots?.some((dot) => dot.frameEdge !== undefined && dot.side === (dot.incoming ? back : ahead)))
      return row
  }
  return row.space >= column.space ? row : column
}

// The shared port is a layout object, never persisted. Use the same frame
// edge when reserving space and when routing the rendered junction.
export function markFramePorts(ports, frames, lookup) {
  if (!ports.length || !frames.length) return
  const byState = frameIndex(frames)
  for (const port of ports) {
    const { side } = port
    if (port.disabled || (side !== 'bottom' && side !== 'top')) continue
    const owner = port.to ?? port.from
    const frame = byState.get(owner)
    const state = lookup.get(owner)
    const box = frame ?? state
    // An internal branch must turn before the next member, not after
    // the far edge of its own group.
    if (
      frame &&
      [...port.peers].some((id) => {
        if (byState.get(id) !== frame) return false
        const peer = lookup.get(id)
        return side === 'bottom' ? peer.top >= state.bottom : peer.bottom <= state.top
      })
    )
      continue
    for (const id of port.peers) {
      const other = byState.get(id)
      if (other === frame || lookup.get(id)?.kind === 'text') continue
      const row = gap(box, other ?? lookup.get(id), y)
      if (row && box === (side === 'bottom' ? row.a : row.b)) {
        port.frameEdge = box[side]
        break
      }
    }
  }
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

// A return on the same side of both states runs beside the column. Fixed
// ports take precedence over the routing preset, just as they do in edgePath.
function isSideReturn(edge) {
  const automatic = edge.style === 'straight' ? undefined : edge.route
  const port = (side) => (side && side !== 'auto' ? side : automatic)
  const start = port(edge.fromPort)
  return (start === 'left' || start === 'right') && start === port(edge.toPort)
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
  const outside = new Set()
  for (const port of ports) {
    if (port.disabled) continue
    if (port.outside) {
      for (const id of port.edgeIds) outside.add(id)
      continue
    }
    const owner = port.to ?? port.from
    const frame = byState.get(owner)
    // A pin on the opposite row moves with that row. Use its stored port
    // offset in the spacing pass so the requested gap cannot feed itself.
    let preference
    if (port.frameEdge !== undefined) {
      port.frameEdge = (frame ?? lookup.get(owner))[port.side]
      preference = port.preference
      const target = preference?.anchor?.id
      if (target && byState.get(target) !== frame) preference = { ...preference, anchor: undefined }
    }
    const dot = junctionPosition({ ...port, preference }, lookup, doc.verticalGap)
    for (const id of dot.edgeIds) {
      if (!dots.has(id)) dots.set(id, [])
      dots.get(id).push(dot)
    }
  }
  for (const edge of doc.transitions) {
    if (outside.has(edge.id)) continue
    const a = lookup.get(edge.from)
    const b = lookup.get(edge.to)
    if (!a || !b) continue
    const from = byState.get(a.id)
    const to = byState.get(b.id)
    const crossing = from !== to
    // Separate rows, never two neighbours in the same horizontal run.
    const channel = crossing ? between(from ?? a, to ?? b, edge, dots.get(edge.id)) : gap(a, b, y)
    if (!channel || a === b) continue
    if (!crossing && gap(a, b, x)) {
      const vertical = (side) => side === 'top' || side === 'bottom'
      const viaStem = dots.get(edge.id)?.some((dot) => vertical(dot.side))
      if (!viaStem && !vertical(edge.fromPort) && !vertical(edge.toPort) && edge.route !== 'vertical')
        continue
    }
    const label = measureLabel(edge, a)
    if (channel.axis === y && isSideReturn(edge)) continue
    if (!crossing && !label.lines.length) continue
    if (!label.labelWidth && !(crossing && channel.axis === y)) continue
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
    // Horizontal channels retain their centered lane. Vertical labels sit
    // between actual branch ends, so count each shared stem just once.
    if (channel.axis === x) {
      reserve(channel, label[size] + 32 + 2 * Math.max(before, after))
    } else if (crossing) {
      const clearance = label.labelWidth ? label.labelHeight + 40 : 24
      verticalLabels.push({ a, b, crossing, height: before + clearance + after })
    } else if (label.lines.length) {
      // Leave room for the arrow even in a very tight manually stacked row.
      const padding = label.lines.length > 1 ? 40 : 24
      verticalLabels.push({ a, b, crossing, height: label.labelHeight + padding + before + after })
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
  const { axis } = channel
  let middle = channel.middle
  if (axis === y && (a.ids || b.ids) && (edge.junctionKey || edge.mergeKey)) {
    // The routed endpoints include secondary taps and manual offsets.
    // Clip only the shared ends, preserving the full frame on the other side.
    const down = a === channel.a
    let top = channel.a.bottom
    let bottom = channel.b.top
    if (edge.junctionKey && edge.startPort === (down ? 'bottom' : 'top')) {
      if (down) top = Math.max(top, edge.points[0].y)
      else bottom = Math.min(bottom, edge.points[0].y)
    }
    if (edge.mergeKey && edge.endPort === (down ? 'top' : 'bottom')) {
      if (down) bottom = Math.min(bottom, edge.points.at(-1).y)
      else top = Math.max(top, edge.points.at(-1).y)
    }
    if (bottom - top >= edge.labelHeight) middle = (top + bottom) / 2
  }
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
