import { anchor } from './outline.js'
import { defaultVerticalGap } from './model.js'
import { branchPath, stemPath } from './branchPaths.js'
import { stateBlocks } from './reflow.js'

const opposite = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' }
const vertical = (side) => side === 'top' || side === 'bottom'
const sign = (side) => (side === 'top' || side === 'left' ? -1 : 1)
const matches = (a, b) => a.side === b.side && a.ratio === b.ratio

// Port preferences belong to the source, independent of edge IDs or priority.
// With fewer than two destinations a port draws normally, even with a saved offset.
export function setJunction(doc, junction, preference) {
  const states = doc.states.map((state) => {
    if (state.id !== junction.from) return state
    const junctions = (state.junctions ?? []).filter((p) => !matches(p, junction))
    if (preference) junctions.push({ side: junction.side, ratio: junction.ratio, ...preference })
    const updated = { ...state }
    if (junctions.length) updated.junctions = junctions
    else delete updated.junctions
    return updated
  })
  return { ...doc, states }
}

// Only orthogonal wires can share a stem. Match the actual outgoing port,
// including a centered automatic connection made by a quick-add arrow.
export function sharedPorts(doc, nodes, autoPort) {
  const states = new Map(nodes.filter((n) => n.kind !== 'text').map((n) => [n.id, n]))
  const outgoing = new Map()
  for (const e of doc.transitions) {
    if (
      !states.has(e.from) ||
      e.from === e.to ||
      !['auto', 'polyline'].includes(e.style ?? 'auto') ||
      (e.style === 'polyline' && e.bends?.length)
    )
      continue
    if (!outgoing.has(e.from)) outgoing.set(e.from, [])
    outgoing.get(e.from).push(e)
  }
  const groups = []
  for (const [from, edges] of outgoing) {
    if (edges.length < 2) continue
    const source = states.get(from)
    const ports = new Map()
    for (const e of edges) {
      let side = e.fromPort,
        ratio = e.fromRatio ?? 0.5
      if (!side || side === 'auto') {
        const route = autoPort(e, source, states.get(e.to))
        side = route.startPort
        const span = vertical(side) ? source.w : source.h
        const along = vertical(side) ? route.start.x - source.left : route.start.y - source.top
        if (along < 10 || along > span - 10) continue
        ratio = Math.round((along / span) * 1e6) / 1e6
      }
      const key = JSON.stringify([from, side, ratio])
      let group = ports.get(key)
      if (!group) {
        const preference = source.junctions?.find((p) => matches(p, { side, ratio }))
        group = {
          key,
          from,
          side,
          ratio,
          edgeIds: [],
          targets: new Set(),
          preference,
          disabled: !!preference?.disabled,
        }
        ports.set(key, group)
      }
      group.edgeIds.push(e.id)
      group.targets.add(e.to)
    }
    for (const group of ports.values()) {
      if (group.targets.size >= 2) groups.push(group)
    }
  }
  return groups
}

const stemLength = (gap) => Math.max(12, gap / 2)

// Reserve space only where a branch crosses an adjacent row boundary. Apply
// a minimum to the current gap, not an increment to stored positions. Wider
// manual spacing survives edits and toggling signals cannot accumulate shifts.
export function reserveJunctionSpace(nodes, groups, gap = defaultVerticalGap) {
  if (!groups.length) return
  const blocks = stateBlocks(nodes)
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const extra = new Map()
  for (const group of groups) {
    if (group.disabled || !vertical(group.side)) continue
    const a = byId.get(group.from)
    const d = sign(group.side)
    const next = a.block + d
    if (!blocks[next] || ![...group.targets].some((id) => byId.get(id)?.block === next)) continue
    const row = Math.max(a.block, next)
    const space = blocks[row].top - blocks[row - 1].bottom
    extra.set(row, Math.max(extra.get(row) ?? 0, gap + stemLength(gap) - space))
  }
  let dy = 0
  for (const [index, block] of blocks.entries()) {
    dy += extra.get(index) ?? 0
    if (dy)
      for (const n of block.members) {
        n.y += dy
        n.top += dy
        n.bottom += dy
      }
  }
}

export function junctionPosition(group, nodes, gap = defaultVerticalGap) {
  const { side, ratio, preference } = group
  const source = nodes.get(group.from)
  const start = anchor(source, side, ratio)
  const manual = !!preference && !group.disabled
  const axis = vertical(side) ? 'y' : 'x'
  const d = sign(side)
  const room = [...group.targets]
    .map((id) => d * (nodes.get(id)[opposite[side]] - start[axis]))
    .filter((v) => v > 0)
  // Horizontal placement divides the available gutter, capped at half the
  // standard 140px gutter. Horizontal positions of cards are never changed.
  const length = vertical(side) ? stemLength(gap) : Math.min(70, Math.min(...room) / 2)
  const dx = manual ? preference.dx : axis === 'x' ? d * length : 0
  const dy = manual ? preference.dy : axis === 'y' ? d * length : 0
  const end = { x: start.x + dx, y: start.y + dy }
  return { ...group, manual, dx, dy, start, end, ...end, ...stemPath(start, end, side) }
}

// The drawing preview and the saved branch use the same landing rule.
export function routeBranch(joint, edge, target, obstacles) {
  const axis = vertical(joint.side) ? 'y' : 'x'
  const endSide = opposite[joint.side]
  // A downward fork lands on the top of cards below it unless a different
  // target port was explicitly chosen.
  if ((!edge.toPort || edge.toPort === 'auto') && sign(joint.side) * (target[endSide] - joint[axis]) > 0) {
    edge.endPort = endSide
    edge.end = anchor(target, endSide, 0.5, 3)
  }
  return branchPath(joint, edge, obstacles)
}

export function routeJunctions(groups, byId, edges, obstacles, gap) {
  const junctions = []
  const wires = new Map(edges.map((e) => [e.id, e]))
  for (const group of groups) {
    if (group.disabled) continue
    const joint = junctionPosition(group, byId, gap)
    junctions.push(joint)
    for (const id of joint.edgeIds) {
      const edge = wires.get(id)
      Object.assign(edge, routeBranch(joint, edge, byId.get(edge.to), obstacles), { junctionKey: joint.key })
    }
  }
  return junctions
}
