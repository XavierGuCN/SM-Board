import { groupOffset } from './editing'

// Snap tolerance and guide proximity are measured in screen pixels.
const SNAP = 7
const PROXIMITY = 168
const vertical = { orientation: 'vertical', anchors: ['left', 'x', 'right'], start: 'top', end: 'bottom' }
const horizontal = { orientation: 'horizontal', anchors: ['top', 'y', 'bottom'], start: 'left', end: 'right' }
const axes = [vertical, horizontal]

// The range limits acquisition only. Once a pair is chosen, re-evaluate
// all three anchors from the raw pointer, even across a long empty gap.
function match(a, b, axis, dx, dy, zoom, grabbed, held = false) {
  const { start, end, anchors } = axis
  const [low, middle, high] = anchors
  const along = axis === vertical ? dy : dx
  const across = axis === vertical ? dx : dy
  const gap = Math.max(b[start] - a[end] - along, a[start] + along - b[end])
  if (gap <= 0 || (!held && gap * zoom > PROXIMITY)) return
  const offset = Math.max(0, b[low] - a[high] - across, a[low] + across - b[high])
  const distance = Math.hypot(offset, gap) * zoom
  if (!held && (offset * zoom > 72 || distance > PROXIMITY)) return
  let target = b[middle] - a[middle]
  for (const side of [low, high]) {
    const next = b[side] - a[side]
    if (Math.abs(next - across) < Math.abs(target - across)) target = next
  }
  const error = Math.abs(target - across) * zoom
  // A row of equally close group members should follow the grabbed card.
  const score = distance + error * 0.4 + (a.id === grabbed ? 0 : 1)
  return { axis, moving: a, reference: b, target, snap: error <= SNAP, score, diagonal: offset > 0 }
}

// Facing edges identify a row or column. A diagonal approach alone can
// start a preview, but crossing a corner must not steal an existing axis.
function nearby({ origins, fixed, node }, dx, dy, zoom, held = []) {
  const pairs = []
  let corner
  for (const [i, axis] of axes.entries()) {
    // When both axes are held, keep the other reference on its own axis.
    const other = held[i] && held[1 - i]?.reference
    for (const a of origins) {
      if (a.role === 'note') continue
      for (const b of fixed) {
        if (b === other) continue
        const candidate = match(a, b, axis, dx, dy, zoom, node)
        if (!candidate) continue
        if (candidate.diagonal) {
          if (!corner || candidate.score < corner.score) corner = candidate
          continue
        }
        const best = pairs[i]
        if (!best || (candidate.snap !== best.snap ? candidate.snap : candidate.score < best.score))
          pairs[i] = candidate
      }
    }
  }
  if (corner && !pairs.some(Boolean) && !held.some(Boolean)) pairs[axes.indexOf(corner.axis)] = corner
  return pairs
}

function referencesFor(drag, dx, dy, zoom) {
  // A fast first movement can leave the range in a single pointer event.
  const held = drag.references ?? nearby(drag, 0, 0, zoom)
  const next = nearby(drag, dx, dy, zoom, held)
  const follow = (pair, axis) => pair && match(pair.moving, pair.reference, axis, dx, dy, zoom, drag.node, true)
  // Each axis remembers its own pair even while its gap is closed.
  const references = axes.map((_, i) => next[i] ?? held[i])
  const matches = axes.map((axis, i) => next[i] ?? follow(held[i], axis))
  // A single reference can change axes when dragged around a corner.
  for (const i of [0, 1]) {
    const other = 1 - i
    if (matches[i] || !held[i]) continue
    if (!references[other]) matches[other] = follow(held[i], axes[other])
    if (matches[other]?.reference === held[i].reference) {
      references[other] = matches[other]
      references[i] = undefined
    }
  }
  return { matches, references }
}

function overlaps(a, b, dx, dy) {
  return a.right + dx > b.left && a.left + dx < b.right && a.bottom + dy > b.top && a.top + dy < b.bottom
}

// Only the empty interval between the two facing edges is a ruler.
function guideSet({ axis, moving: a, reference: b }, dx, dy) {
  const { orientation, anchors, start, end } = axis
  const along = axis === horizontal ? dx : dy
  const across = axis === horizontal ? dy : dx
  const from = Math.min(a[end] + along, b[end])
  const to = Math.max(a[start] + along, b[start])
  if (to <= from) return null
  return {
    orientation,
    reference: b.id,
    moving: a.id,
    from,
    to,
    lines: anchors.map((key) => ({
      key: key === 'x' ? 'center' : key === 'y' ? 'middle' : key,
      at: b[key],
      active: Math.abs(a[key] + across - b[key]) < 1e-6,
    })),
  }
}

// Work from the press-time rectangles on every move, including release.
// A single translation keeps groups rigid and avoids accumulating snap offsets.
export function dragLayout(drag, point, zoom, bypass) {
  const { origins, fixed, p: origin } = drag
  const rawX = point.x - origin.x
  const rawY = point.y - origin.y
  const { matches, references } = bypass
    ? { matches: [], references: drag.references }
    : referencesFor(drag, rawX, rawY, zoom)
  const [column, row] = matches
  const x = Math.round(rawX)
  const y = Math.round(rawY)
  let desiredX = column?.snap ? column.target : x
  let desiredY = row?.snap ? row.target : y

  // Don't let a magnetic adjustment close a narrow gap to a different card.
  // If only one axis is blocked, keep the other snap.
  const blocked = (tx, ty) =>
    origins.some((a) => fixed.some((b) => overlaps(a, b, tx, ty) && !overlaps(a, b, x, y)))
  if ((desiredX !== x || desiredY !== y) && blocked(desiredX, desiredY)) {
    if (desiredX !== x && !blocked(desiredX, y)) desiredY = y
    else if (desiredY !== y && !blocked(x, desiredY)) desiredX = x
    else {
      desiredX = x
      desiredY = y
    }
  }
  const { dx, dy } = groupOffset(origins, fixed, desiredX, desiredY)
  const positions = new Map(origins.map((n) => [n.id, { x: n.x + dx, y: n.y + dy }]))
  const guides = matches
    .filter(Boolean)
    .map((pair) => guideSet(pair, dx, dy))
    .filter(Boolean)
  return { positions, displaced: dx !== 0 || dy !== 0, guides: guides.length ? guides : undefined, references }
}

// Equal-size states align on all three guides. Show one value per direction,
// keeping the badge within the empty gap even at small zoom levels.
export function measureGap(guides, zoom) {
  const measurements = []
  for (const { orientation, from, to, lines } of guides || []) {
    const line = lines.findLast((line) => line.active)
    if (!line) continue
    const length = to - from
    const gap = Number(length.toFixed(2))
    const label = gap + ' px'
    const width = label.length * 7 + 14
    const sideways = orientation === 'horizontal'
    const scale = Math.min(1 / zoom, length / (sideways ? width + 2 : 15))
    measurements.push({
      orientation,
      x: sideways ? from + length / 2 : line.at,
      y: sideways ? line.at : from + length / 2,
      gap,
      label,
      scale,
      width,
      height: sideways ? 18 : Math.min(18, length / scale - 1),
    })
  }
  return measurements.length ? measurements : null
}
