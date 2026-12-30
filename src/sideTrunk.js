import { anchor } from './outline.js'
import { describeBranch, describeStem } from './branchPaths.js'
import { crosses } from './textRouting.js'

const opposite = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' }
const direction = (side) => (side === 'top' || side === 'left' ? -1 : 1)
const vertical = (side) => side === 'left' || side === 'right'

export function inStack(owner, peer, side) {
  return vertical(side)
    ? owner.left < peer.right && peer.left < owner.right
    : owner.top < peer.bottom && peer.top < owner.bottom
}

// A peer with no explicit port may turn outwards if it is in the same
// column (or row). A single moved outside run can become the trunk.
// Keep facing-port fans and paths with extra manual bends intact.
export function sameSide(group, wires, nodes) {
  if (group.edgeIds.length !== group.peers.size) return false
  const { incoming, side } = group
  const owner = nodes.get(incoming ? group.to : group.from)
  const peer = incoming ? 'from' : 'to'
  return group.edgeIds.every((id) => {
    const edge = wires.get(id)
    const node = nodes.get(edge[peer])
    if (!node || edge.bends?.length) return false
    if (edge.style === 'polyline' && edge.tracks) {
      const { first, offsets } = edge.tracks
      if (first !== (vertical(side) ? 'h' : 'v') || offsets.length !== 1) return false
    }
    const port = edge[peer + 'Port']
    if (port && port !== 'auto') return port === side
    return inStack(owner, node, side)
  })
}

// Project all ports onto one outside line. Its first actual T owns the
// path to the common port. Both extreme projections are ordinary corners.
export function sideTrunk(root, branches, nodes, frames, obstacles) {
  const { incoming, side } = root
  const axis = vertical(side) ? 'y' : 'x'
  const normal = axis === 'y' ? 'x' : 'y'
  const span = axis === 'y' ? 'labelWidth' : 'labelHeight'
  const sign = direction(side)
  const owner = nodes.get(incoming ? root.to : root.from)
  const origin = anchor(owner, side, root.ratio)
  const tip = incoming ? root.end : root.start
  const border = (node) => (frames.get(node.id) ?? node)[side]
  const stations = new Set([origin[axis]])
  const legs = []
  const inheritedTracks = new Set()
  let nearest = sign * border(owner) + 20
  let lane = nearest
  for (const edge of branches) {
    const node = nodes.get(incoming ? edge.from : edge.to)
    const port = anchor(node, side, incoming ? edge.fromRatio : edge.toRatio, incoming ? 0 : 3)
    if (stations.has(port[axis])) return
    stations.add(port[axis])
    const rim = border(node)
    nearest = Math.max(nearest, sign * rim + 20)
    lane = Math.max(lane, sign * rim + (edge[span] ?? 0) + 40)
    if (edge.style === 'polyline' && edge.tracks) {
      // The original middle segment is stored relative to the two state
      // ports. Measuring from the new T instead would move it on every merge.
      const run = (port[normal] + tip[normal]) / 2 + edge.tracks.offsets[0]
      if (sign * run <= Math.max(sign * port[normal], sign * tip[normal])) return
      lane = Math.max(lane, sign * run)
      inheritedTracks.add(edge.id)
    }
    legs.push({ edge, node, port, rim })
  }
  if (root.manual) lane = Math.max(nearest, sign * root[normal])

  // Widen the whole run around intervening frames, never just the last
  // return. Ignore unrelated columns beyond the chosen lane.
  const levels = [...stations].sort((a, b) => a - b)
  const low = levels[0]
  const high = levels.at(-1)
  const first = axis === 'y' ? 'top' : 'left'
  const last = opposite[first]
  const blocks = obstacles
    .concat([...new Set(frames.values())])
    .filter((box) => box[last] + 20 > low && box[first] - 20 < high)
    .sort((a, b) => sign * (a[opposite[side]] - b[opposite[side]]))
  for (const box of blocks) {
    if (sign * box[opposite[side]] > lane + 20) break
    lane = Math.max(lane, sign * box[side] + 20)
  }
  const at = (level) => ({ [axis]: level, [normal]: sign * lane })
  const inside = origin[axis] > low && origin[axis] < high
  const level = inside ? origin[axis] : origin[axis] === low ? levels[1] : levels.at(-2)
  const dot = at(level)
  const corner = at(origin[axis])
  const stem = inside ? [tip, dot] : [tip, corner, dot]

  // A blocked approach or two peers sharing a row needs the general
  // obstacle router. Do not partially install a trunk in that case.
  const blocked = (node, point) =>
    obstacles.some((box) => box !== node && crosses(point, at(point[axis]), box))
  if (blocked(owner, tip) || legs.some(({ node, port }) => blocked(node, port))) return

  for (const { edge, port, rim } of legs) {
    const bend = at(port[axis])
    const points = port[axis] === level ? [dot, port] : [dot, bend, port]
    if (incoming) {
      edge.start = port
      edge.startPort = side
      edge.end = tip
      edge.endPort = side
    } else {
      edge.start = tip
      edge.startPort = side
      edge.end = port
      edge.endPort = side
    }
    Object.assign(edge, describeBranch(incoming ? points.reverse() : points, edge))
    edge.trunkAxis = axis
    edge.trunkRim = rim
  }
  return {
    ...root,
    ...dot,
    manual: root.manual || inheritedTracks.size > 0,
    inheritedTracks,
    dx: dot.x - origin.x,
    dy: dot.y - origin.y,
    trunkAxis: axis,
    trunkAtOwner: inside,
    branchSide: opposite[side],
    trunkLow: low,
    trunkHigh: high,
    ...describeStem(incoming ? stem.reverse() : stem),
  }
}
