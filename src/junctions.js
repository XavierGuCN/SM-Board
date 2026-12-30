import { anchor } from './outline.js'
import { pinAt, pinnedPoint } from './anchors.js'
import { defaultVerticalGap } from './model.js'
import { clean as cleanPath, encode as encodeTracks } from './segments.js'
import { branchPath, describeBranch, describeStem, stemPath, betweenJunctions } from './branchPaths.js'
import { stateBlocks } from './reflow.js'
import { inStack, sameSide, sideTrunk } from './sideTrunk.js'

const opposite = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' }
const vertical = (side) => side === 'top' || side === 'bottom'
const sign = (side) => (side === 'top' || side === 'left' ? -1 : 1)
const matches = (a, b) => a.side === b.side && a.ratio === b.ratio

const preferences = (incoming) => (incoming ? 'incomingJunctions' : 'junctions')
const owner = (j) => (j.incoming ? j.to : j.from)

// Keep the normal port-relative fallback. A pin on a different state
// measures the gap from its closest edge, just like a text annotation.
export function junctionPreference(root, target, dx = root.dx, dy = root.dy) {
  const result = { dx, dy }
  if (target && target.id !== owner(root)) {
    const point = { x: root.x + dx - root.dx, y: root.y + dy - root.dy, w: 0, h: 0 }
    result.anchor = pinAt(point, target)
  }
  return result
}

export function releaseJunctionAnchors(states, deleting, junctions) {
  return states.map((state) => {
    let result = state
    for (const field of ['junctions', 'incomingJunctions']) {
      if (!state[field]?.some((p) => deleting.has(p.anchor?.id))) continue
      const next = state[field].map((p) => {
        if (!deleting.has(p.anchor?.id)) return p
        const dot = junctions.find(
          (j) => !j.rootKey && preferences(j.incoming) === field && owner(j) === state.id && matches(j, p),
        )
        const { side, ratio } = p
        return { side, ratio, dx: dot?.dx ?? p.dx, dy: dot?.dy ?? p.dy }
      })
      result = { ...result, [field]: next }
    }
    return result
  })
}

// Incoming and outgoing connections on the same port have separate settings.
export function setJunction(doc, junction, preference) {
  const field = preferences(junction.incoming)
  const states = doc.states.map((state) => {
    if (state.id !== owner(junction)) return state
    const junctions = (state[field] ?? []).filter((p) => !matches(p, junction))
    if (preference) junctions.push({ side: junction.side, ratio: junction.ratio, ...preference })
    const updated = { ...state }
    if (junctions.length) updated[field] = junctions
    else delete updated[field]
    return updated
  })
  // A shared line can inherit a position from a previously standalone
  // return. Resetting any T clears that position as well as the port offset.
  if (!preference && junction.inheritedTracks?.size) {
    const transitions = doc.transitions.map((e) =>
      junction.inheritedTracks.has(e.id) ? { ...e, tracks: undefined } : e,
    )
    return { ...doc, states, transitions }
  }
  if (!junction.rebase || preference?.disabled) return { ...doc, states }
  // An explicit move replaces the old routing anchor. Rebase the edited
  // tracks so they follow the visible junction rather than its old bend.
  const transitions = doc.transitions.map((e) => {
    const tracks = junction.rebase.get(e.id)
    return tracks ? { ...e, tracks } : e
  })
  return { ...doc, states, transitions }
}

// Use the actual attachment, including centered automatic ports. Parallel
// transitions between just two states keep their own lanes.
export function sharedPorts(doc, nodes, autoPort) {
  const states = new Map(nodes.filter((n) => n.kind !== 'text').map((n) => [n.id, n]))
  const globals = new Map(nodes.filter((n) => n.role === 'global').map((n) => [n.id, n]))
  const eligible = doc.transitions.filter(
    (e) =>
      (states.has(e.from) || globals.has(e.from)) &&
      states.has(e.to) &&
      e.from !== e.to &&
      ['auto', 'polyline'].includes(e.style ?? 'auto') &&
      !(e.style === 'polyline' && e.bends?.length),
  )
  const routes = new Map()
  const groups = []
  for (const incoming of [false, true]) {
    const key = incoming ? 'to' : 'from'
    const peer = incoming ? 'from' : 'to'
    const counts = new Map()
    // A condition can feed a merge, but only a state owns a port group.
    for (const e of eligible) {
      if (states.has(e[key])) counts.set(e[key], (counts.get(e[key]) ?? 0) + 1)
    }
    const ports = new Map()
    for (const e of eligible) {
      const id = e[key]
      if ((counts.get(id) ?? 0) < 2) continue
      const node = states.get(id)
      let side = e[key + 'Port'],
        ratio = e[key + 'Ratio'] ?? 0.5
      if (!side || side === 'auto') {
        const box = globals.get(e.from)
        if (!routes.has(e.id)) routes.set(e.id, autoPort(e, box ?? states.get(e.from), states.get(e.to)))
        const route = routes.get(e.id)
        side = incoming ? route.endPort : route.startPort
        const point = incoming ? route.end : route.start
        const span = vertical(side) ? node.w : node.h
        const along = vertical(side) ? point.x - node.left : point.y - node.top
        // Automatic endpoints are staggered to separate individual wires.
        // Global boxes reaching the same side can instead share its center.
        const farPort = e[peer + 'Port']
        const peerSide = farPort && farPort !== 'auto' ? farPort : incoming ? route.startPort : route.endPort
        if (box) ratio = 0.5
        else if (
          peerSide &&
          (peerSide === side || (farPort && farPort !== 'auto')) &&
          inStack(node, states.get(e[peer]), peerSide)
        ) {
          // Automatic bypasses stagger their endpoints for separate lanes.
          // Those visual offsets are not user-chosen port positions.
          side = peerSide
          ratio = 0.5
        } else {
          if (along < 10 || along > span - 10) continue
          ratio = Math.round((along / span) * 1e6) / 1e6
        }
      }
      const port = JSON.stringify([id, side, ratio])
      let group = ports.get(port)
      if (!group) {
        const preference = node[preferences(incoming)]?.find((p) => matches(p, { side, ratio }))
        group = {
          key: incoming ? 'in:' + port : port,
          port,
          [key]: id,
          incoming,
          side,
          ratio,
          edgeIds: [],
          peers: new Set(),
          preference,
          disabled: !!preference?.disabled,
        }
        ports.set(port, group)
      }
      group.edgeIds.push(e.id)
      group.peers.add(e[peer])
    }
    for (const group of ports.values()) if (group.peers.size >= 2) groups.push(group)
  }
  const forks = new Map()
  const departures = new Map()
  const wires = new Map(eligible.map((edge) => [edge.id, edge]))
  for (const group of groups) {
    if (group.disabled) continue
    group.outside = sameSide(group, wires, states)
    // Keep the two directions distinguishable when a port carries
    // both a fan-out and a return path to the same state.
    if (group.incoming) {
      const fork = departures.get(group.port)
      if (fork) {
        group.returnPeers = fork.peers
        group.outside = fork.outside = false
      }
    } else departures.set(group.key, group)
    for (const id of group.edgeIds) {
      if (!group.incoming) forks.set(id, group)
      else if (forks.has(id)) {
        const fork = forks.get(id)
        group.outside = fork.outside = false
        if (fork.side === opposite[group.side]) group.facing = fork.facing = true
      }
    }
  }
  return groups
}

const stemLength = (gap) => Math.max(12, gap / 2)
export const maxSideStem = 70

// Measure the same port-to-row clearance for a projected selection and
// the full diagram. Only adjacent rows can share this vertical space.
export function junctionGaps(groups, rows, gap = defaultVerticalGap, onStem) {
  const minimum = new Map()
  const reserved = new Map()
  for (const group of groups) {
    if (group.disabled || group.outside || !vertical(group.side)) continue
    const current = rows.get(owner(group))
    if (current === undefined) continue
    const next = current + sign(group.side)
    if (![...group.peers].some((id) => rows.get(id) === next)) continue
    onStem?.(group)
    // Cross-group branches reserve their whole corridor in the reversible
    // condition pass, including their actual manual or automatic stem.
    if (group.frameEdge !== undefined) continue
    const row = Math.max(current, next)
    // A wire between a fork and a merge needs clearance for both stems.
    const both = group.edgeIds.some((id) => reserved.get(id) === row)
    for (const id of group.edgeIds) reserved.set(id, row)
    const required = gap + stemLength(gap) * (both || group.returnPeers ? 2 : 1)
    minimum.set(row, Math.max(minimum.get(row) ?? 0, required))
  }
  return minimum
}

// Apply a minimum to the current gap. Wider manual spacing survives edits.
export function reserveJunctionSpace(nodes, groups, gap = defaultVerticalGap) {
  if (!groups.length) return
  const blocks = stateBlocks(nodes)
  const minimum = junctionGaps(groups, new Map(nodes.map((n) => [n.id, n.block])), gap)
  let dy = 0
  for (const [index, block] of blocks.entries()) {
    if (minimum.has(index)) dy += Math.max(0, minimum.get(index) - (block.top - blocks[index - 1].bottom))
    if (dy)
      for (const n of block.members) {
        n.junctionShift = dy
        n.y += dy
        n.top += dy
        n.bottom += dy
      }
  }
}

export function junctionPosition(group, nodes, gap = defaultVerticalGap) {
  const { side, ratio, preference } = group
  const node = nodes.get(owner(group))
  const port = anchor(node, side, ratio)
  const manual = !!preference && !group.disabled
  const axis = vertical(side) ? 'y' : 'x'
  const d = sign(side)
  const peers = [...group.peers].map((id) => nodes.get(id))
  const room = peers.map((n) => d * (n[opposite[side]] - port[axis])).filter((v) => v > 0)
  // A side return along the outside of a column has room to keep
  // conditions on the horizontal runs beside the source states.
  const outside = group.incoming && !room.length
  const horizontal = outside ? 140 : Math.min(maxSideStem, Math.min(...room) / (group.facing ? 4 : 2))
  let length = vertical(side) ? stemLength(gap) : horizontal
  let lane = 0
  if (group.returnPeers) {
    const cross = axis === 'y' ? 'x' : 'y'
    const towards = [...group.returnPeers].some((id) => nodes.get(id)[cross] > port[cross]) ? -1 : 1
    lane = towards * (vertical(side) ? 120 : 40)
    length = vertical(side) ? length * 2 : outside ? length : length * 0.55
  }
  if (group.frameEdge !== undefined) length = d * (group.frameEdge - port.y) + gap / 2
  // Pinned and free conditions do not participate in state row spacing.
  // In a tight gap keep the automatic dot between the boxes.
  if (vertical(side) && peers.some((n) => n.role === 'global')) {
    length = Math.min(length, Math.max(10, Math.min(...room) / 2))
  }
  // If a note sits next to the shared port, leave room to turn before
  // reaching it. A hand-placed junction keeps its explicit position.
  if (!manual && !lane) {
    for (const n of nodes.values()) {
      if (n.role !== 'note' || n.hidden) continue
      const inLine = axis === 'x' ? port.y > n.top && port.y < n.bottom : port.x > n.left && port.x < n.right
      const clearance = d * (n[opposite[side]] - port[axis])
      if (inLine && clearance > 0 && clearance < length + 10) length = Math.max(5, clearance / 2)
    }
  }
  let dx = manual ? preference.dx : axis === 'x' ? d * length : lane
  let dy = manual ? preference.dy : axis === 'y' ? d * length : lane
  const target = manual && preference.anchor && nodes.get(preference.anchor.id)
  if (target) {
    const position = pinnedPoint({ anchor: preference.anchor, w: 0, h: 0 }, target)
    dx = position.x - port.x
    dy = position.y - port.y
    // When this stem pushes its own reference row away, keep the requested
    // offset. Following the displaced pin would consume the label's space.
    const shift = (target.conditionShift ?? 0) - (node.conditionShift ?? 0)
    if (group.frameEdge !== undefined && d * shift > 0) dy = preference.dy
    // A moving reference cannot pull the stem back through its own port.
    if (axis === 'x') dx = d * Math.max(10, d * dx)
    else dy = d * Math.max(10, d * dy)
  }
  const dot = { x: port.x + dx, y: port.y + dy }
  const tip = group.incoming ? anchor(node, side, ratio, 3) : port
  return { ...group, manual, dx, dy, lane, ...dot, ...stemPath(tip, dot, side, group.incoming, lane) }
}

// The drawing preview and the saved branch use the same landing rule.
export function routeBranch(joint, edge, target, obstacles) {
  const axis = vertical(joint.side) ? 'y' : 'x'
  const endSide = opposite[joint.side]
  // Prefer a facing port for the non-shared endpoint. Explicit choices win.
  const incoming = joint.incoming
  const port = incoming ? edge.fromPort : edge.toPort
  if (!port || port === 'auto') {
    const facing = sign(joint.side) * (target[endSide] - joint[axis]) > 0
    if (incoming) {
      const aligned =
        joint.side === 'left' || joint.side === 'right'
          ? joint.y < target.top || joint.y > target.bottom
          : joint.x < target.left || joint.x > target.right
      if (facing || (aligned && sign(joint.side) * (joint[axis] - target[joint.side]) > 0)) {
        edge.startPort = facing ? endSide : joint.side
        edge.start = anchor(target, edge.startPort)
      }
    } else if (facing) {
      edge.endPort = endSide
      edge.end = anchor(target, endSide, 0.5, 3)
    }
  }
  return branchPath(joint, edge, obstacles)
}

// The first runs of several wires may lie on the same line leaving the
// primary dot. Only merge that common prefix, never a later crossing. Walk
// each side from near to far, emitting one stem between consecutive turns.
function splitBranches(root, edges) {
  const splits = []
  // Walk away from the common port in both cases. Restore the real
  // transition direction before computing labels and editing handles.
  const outward = (e) => (root.incoming ? e.points.at(-2) : e.points[1])
  const origin = { x: root.x, y: root.y }
  const along = vertical(root.side) ? 'x' : 'y'
  const across = along === 'x' ? 'y' : 'x'
  for (const d of [-1, 1]) {
    const distance = (e) => d * (outward(e)[along] - root[along])
    const ordered = edges
      .filter((e) => outward(e)[across] === root[across] && distance(e) > 0)
      .sort((a, b) => distance(a) - distance(b))
    if (ordered.length < 2) continue
    let start = origin
    for (let i = 0; i < ordered.length;) {
      const end = outward(ordered[i])
      let next = i + 1
      while (next < ordered.length && outward(ordered[next])[along] === end[along]) next++
      // A tap needs both a turning wire and another wire continuing past it.
      const turn = ordered.slice(i, next)
      const split = next < ordered.length && turn.every((e) => e.points.length > 2)
      if (split) {
        const downstream = ordered.slice(i)
        splits.push({
          ...root,
          key: JSON.stringify([root.key, 'split', turn[0].id]),
          rootKey: root.key,
          edgeIds: downstream.map((e) => e.id),
          peers: new Set(downstream.map((e) => (root.incoming ? e.from : e.to))),
          ...end,
          ...stemPath(start, end, root.side, root.incoming),
        })
        start = end
      }
      if (start !== origin) {
        for (const e of turn) {
          const skip = split ? 2 : 1
          const points = root.incoming ? [...e.points.slice(0, -skip), start] : [start, ...e.points.slice(skip)]
          e.fullBranch ??= e.points
          Object.assign(e, describeBranch(points, e))
        }
      }
      i = next
    }
  }
  return splits
}

// A leg can run back over its stem or continue straight beyond the
// routing anchor. Only the adjacent run counts, never a later crossing.
export function resolveJunction(root, edges) {
  const { incoming } = root
  const trunk = incoming ? root.points.slice().reverse() : root.points
  const anchor = trunk.at(-1),
    previous = trunk.at(-2)
  const axis = previous.x === anchor.x ? 'y' : 'x'
  const cross = axis === 'x' ? 'y' : 'x'
  const direction = Math.sign(previous[axis] - anchor[axis])
  const length = Math.abs(previous[axis] - anchor[axis])
  const bent = trunk.length > 2
  // Leave room for the arrowhead or endpoint grip on a straight stem.
  const limit = bent ? length : length - 12
  const levels = new Map()
  const rebase = new Map()
  const extensions = []
  function add(distance, edge) {
    if (!levels.has(distance)) levels.set(distance, [])
    levels.get(distance).push(edge)
  }
  for (const edge of edges) {
    const points = edge.points
    const turn = points.at(incoming ? -2 : 1)
    let distance = 0
    if (turn[cross] === anchor[cross]) {
      const delta = direction * (turn[axis] - anchor[axis])
      if (delta < -1e-6) {
        extensions.push({ edge, delta })
        continue
      }
      // Protect the opposite state port on a short, two-segment leg.
      if (points.length > 2 && limit > 0 && delta > 1e-6 && (bent || delta <= limit || points.length > 3))
        distance = Math.min(limit, delta)
    }
    add(distance, edge)
  }
  // Negative levels are turns beyond the original dot. A direct run can
  // continue past a turn, but its endpoint must never become a junction.
  const turns = extensions.filter(({ edge }) => edge.points.length > 2)
  const terminal = extensions.find(({ edge }) => edge.points.length === 2)
  const shared =
    extensions.length > 1 &&
    (!terminal || (turns.length === extensions.length - 1 && turns.every((t) => t.delta > terminal.delta)))
  for (const { delta, edge } of extensions) add(shared ? delta : 0, edge)
  if (root.manual && bent && shared && !levels.has(0)) {
    // A sideways adjustment defines a dogleg. A saved point on a straight
    // trunk is only a routing reference until a branch actually turns there.
    levels.set(0, [])
  }
  if (levels.size === 1 && levels.has(0)) return [root, ...splitBranches(root, edges)]

  // Walk from the port outwards. The nearest turn owns the arrow, and
  // every further turn with two or more remaining legs is a secondary dot.
  const stops = [...levels.keys()].sort((a, b) => b - a)
  const dots = []
  const remaining = new Set(edges)
  let last
  for (const distance of stops) {
    const group = levels.get(distance)
    const point = { ...anchor, [axis]: anchor[axis] + direction * distance }
    const single = remaining.size === 1
    const end = single ? last : point
    if (!last && distance === 0) {
      dots.push(root)
    } else if (!last) {
      const stem = distance === length ? trunk.slice(0, -1) : [...trunk.slice(0, -1), end]
      dots.push({
        ...root,
        ...end,
        dx: root.dx + end.x - anchor.x,
        dy: root.dy + end.y - anchor.y,
        manual: root.manual || distance > 0,
        routingRoot: root,
        rebase,
        ...describeStem(incoming ? stem.reverse() : stem),
      })
    } else if (!single) {
      dots.push({
        ...dots[0],
        ...point,
        rootKey: root.key,
        axial: true,
        key: JSON.stringify([root.key, 'tap', group[0].id]),
        edgeIds: [...remaining].map((e) => e.id),
        ...stemPath(last, point, root.side, incoming),
      })
    }
    for (const edge of group) {
      remaining.delete(edge)
      if (!distance && !single) continue
      const outward = incoming ? edge.points.slice().reverse() : edge.points.slice()
      edge.fullBranch ??= edge.points
      if (distance) {
        outward.shift()
        if (bent && distance === length && outward[0][axis] !== point[axis]) {
          // The leg continues past the last elbow. Keep the rest of that
          // run private, since the stem turns towards the state here.
          outward.unshift(point)
        } else {
          outward[0] = point
          if (outward.length > 2) outward[1] = { ...outward[1], [axis]: point[axis] }
          if (!single) edge[incoming ? 'slidingEnd' : 'slidingStart'] = true
        }
      }
      if (single) outward.unshift(end)
      const points = cleanPath(incoming ? outward.reverse() : outward)
      if (points.length === 1) points.push(points[0])
      Object.assign(edge, describeBranch(points, edge))
      if (edge.tracks) {
        const port = { x: dots[0].x, y: dots[0].y }
        const full = incoming ? [...points, port] : [port, ...points]
        const path = cleanPath(full)
        if (path.length >= 2) rebase.set(edge.id, encodeTracks(path))
      }
    }
    if (!single) dots.push(...splitBranches({ ...dots[0], ...point }, group))
    last = end
  }
  return dots
}

export function routeJunctions(groups, byId, edges, obstacles, gap, frames = new Map()) {
  const junctions = []
  const wires = new Map(edges.map((e) => [e.id, e]))
  const roots = new Map()
  for (const group of groups) {
    if (group.disabled) continue
    const initial = junctionPosition(group, byId, gap)
    const trunk =
      group.outside &&
      sideTrunk(
        initial,
        group.edgeIds.map((id) => wires.get(id)),
        byId,
        frames,
        obstacles,
      )
    const joint = trunk || initial
    roots.set(joint.key, joint)
    for (const id of joint.edgeIds) {
      wires.get(id)[joint.incoming ? 'mergeKey' : 'junctionKey'] = joint.key
    }
  }
  const diagonals = new Set()
  // Compute each private leg once, even when both endpoints are shared.
  for (const edge of edges) {
    if (edge.trunkAxis) continue
    const fork = roots.get(edge.junctionKey)
    const merge = roots.get(edge.mergeKey)
    if (fork && merge) Object.assign(edge, betweenJunctions(fork, merge, edge, obstacles, diagonals))
    else if (fork) Object.assign(edge, routeBranch(fork, edge, byId.get(edge.to), obstacles))
    else if (merge) {
      // The endpoint grip must follow the shared arrow, including when an
      // automatic global connection previously landed off center.
      edge.end = merge.end
      Object.assign(edge, routeBranch(merge, edge, byId.get(edge.from), obstacles))
    }
  }
  for (const joint of roots.values()) {
    const branches = joint.edgeIds.map((id) => wires.get(id))
    const taps = joint.trunkAxis
      ? [joint, ...splitBranches(joint, branches)]
      : resolveJunction(joint, branches)
    for (const dot of taps) {
      // A secondary run may carry only globals even on a mixed merge.
      dot.global = dot.edgeIds.every((id) => wires.get(id).global)
      junctions.push(dot)
    }
  }
  return junctions
}
