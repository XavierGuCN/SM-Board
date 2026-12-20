import { anchor, closestAnchor, hitOutline, shaped } from './outline.js'
import { encodeControls } from './paths'
import { reverseTracks } from './segments'
import { clamp } from './model'

export function idsOf(selection) {
  if (selection?.kind === 'multi') return selection.ids
  if (selection?.kind === 'state' || selection?.kind === 'text') return [selection.id]
  return []
}

export function selectIds(ids, useReference = false, texts = []) {
  const unique = [...new Set(ids)]
  if (!unique.length) return null
  const selection =
    unique.length === 1
      ? { kind: texts.some((t) => t.id === unique[0]) ? 'text' : 'state', id: unique[0] }
      : { kind: 'multi', ids: unique }
  // Insertion order determines the next reference if the first box is removed.
  if (useReference) selection.referenceId = unique[0]
  return selection
}
export function inRect(a, b, n) {
  return (
    n.role !== 'note' &&
    n.right >= Math.min(a.x, b.x) &&
    n.left <= Math.max(a.x, b.x) &&
    n.bottom >= Math.min(a.y, b.y) &&
    n.top <= Math.max(a.y, b.y)
  )
}
export const changedEdge = (doc, id, patch) => ({
  ...doc,
  transitions: doc.transitions.map((e) => (e.id === id ? { ...e, ...patch } : e)),
})
export const pointAt = anchor
export function nodeAt(nodes, p, z, includeNotes = false) {
  const pad = clamp(10 / z, 5, 22)
  return nodes.findLast((n) =>
    n.role === 'note' ? includeNotes && hitOutline(n, p, 0) : hitOutline(n, p, pad),
  )
}
export function attachment(node, p, z, force = false, preferred) {
  if (shaped(node)) {
    const edge = closestAnchor(node, p, preferred)
    if (!force && edge.distance > clamp(13 / z, 8, 19)) return { port: 'auto' }
    const horizontal = edge.side === 'top' || edge.side === 'bottom'
    const length = horizontal ? node.w : node.h
    const along = horizontal ? edge.x - node.left : edge.y - node.top
    const center = anchor(node, edge.side)
    const ratio =
      Math.hypot(center.x - edge.x, center.y - edge.y) * z < 8 ? 0.5 : clamp(along, 10, length - 10) / length
    return { port: edge.side, ratio: Math.round(ratio * 1000) / 1000 }
  }
  const [side, distance] = [
    ['top', p.y - node.top],
    ['bottom', node.bottom - p.y],
    ['left', p.x - node.left],
    ['right', node.right - p.x],
  ].sort((a, b) => Math.abs(a[1]) - Math.abs(b[1]))[0]
  if (!force && Math.abs(distance) > clamp(13 / z, 8, 19)) return { port: 'auto' }
  const horizontal = side === 'top' || side === 'bottom'
  const length = horizontal ? node.w : node.h
  const distanceAlong = horizontal ? p.x - node.left : p.y - node.top
  const ratio =
    Math.abs(distanceAlong - length / 2) * z < 8 ? 0.5 : clamp(distanceAlong, 10, length - 10) / length
  return { port: side, ratio: Math.round(ratio * 1000) / 1000 }
}
export function edgeEndPatch(e, key, node, p, z) {
  if (!node || node.role === 'note' || (node.kind === 'text' && key === 'to')) return null
  const { port, ratio } = attachment(node, p, z, true, e[key + 'Port'])
  return {
    [key]: node.id,
    [key + 'Port']: port,
    [key + 'Ratio']: ratio,
    route: 'auto',
  }
}
export function controlPatch(edge, i, p) {
  const handles = [...edge.handles]
  handles[i] = p
  return { style: 'curve', controls: encodeControls(edge.start, edge.end, handles) }
}
export function reversePatch(e) {
  return {
    from: e.to,
    to: e.from,
    fromPort: e.toPort,
    toPort: e.fromPort,
    fromRatio: e.toRatio,
    toRatio: e.fromRatio,
    ...(e.labelRatio !== undefined && { labelRatio: 1 - e.labelRatio }),
    controls: e.controls?.slice().reverse(),
    bends: e.bends?.slice().reverse(),
    tracks: reverseTracks(e.tracks),
    curvature: e.style === 'curve' || e.curvature !== undefined ? -(e.curvature ?? 50) : undefined,
  }
}

// A multi-selection must move as a unit. If a requested offset intersects
// another card, find a nearby free offset on either axis for the whole set.
export function groupOffset(moving, fixed, dx, dy) {
  if (moving.length < 2) return { dx, dy }
  const xs = [],
    ys = []
  let hit = false
  for (const a of moving)
    for (const b of fixed) {
      const x0 = b.left - a.right,
        x1 = b.right - a.left,
        y0 = b.top - a.bottom,
        y1 = b.bottom - a.top
      const xInside = dx > x0 && dx < x1,
        yInside = dy > y0 && dy < y1
      if (xInside && yInside) hit = true
      if (xInside) ys.push([y0 - 12, y1 + 12])
      if (yInside) xs.push([x0 - 12, x1 + 12])
    }
  if (!hit) return { dx, dy }
  const closest = (intervals, v) => {
    let start = -Infinity,
      end = -Infinity
    for (const [a, b] of intervals.sort((a, b) => a[0] - b[0])) {
      if (a > end) {
        if (a > v) break
        start = a
      }
      end = Math.max(end, b)
    }
    return v - start < end - v ? start : end
  }
  const x = closest(xs, dx),
    y = closest(ys, dy)
  return Math.abs(dx - x) < Math.abs(dy - y) ? { dx: x, dy } : { dx, dy: y }
}
