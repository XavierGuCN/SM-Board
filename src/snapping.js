import { groupOffset } from './editing'

// Snap tolerance and guide proximity are measured in screen pixels.
const SNAP = 7
const PROXIMITY = 168
const vertical = { orientation: 'vertical', anchors: ['left', 'x', 'right'], start: 'top', end: 'bottom' }
const horizontal = { orientation: 'horizontal', anchors: ['top', 'y', 'bottom'], start: 'left', end: 'right' }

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
  return { axis, moving: a, reference: b, target, snap: error <= SNAP, score }
}

// Each axis can have its own reference when a row and column cross.
function nearby({ origins, fixed, node }, axis, dx, dy, zoom) {
  let best
  for (const a of origins) {
    if (a.role === 'note') continue
    for (const b of fixed) {
      const candidate = match(a, b, axis, dx, dy, zoom, node)
      if (!candidate) continue
      if (!best || (candidate.snap !== best.snap ? candidate.snap : candidate.score < best.score))
        best = candidate
    }
  }
  return best
}

function referencesFor(drag, dx, dy, zoom) {
  const column = nearby(drag, vertical, dx, dy, zoom)
  const row = nearby(drag, horizontal, dx, dy, zoom)
  if (column || row) return [column, row]
  // A fast first movement can leave the range in a single pointer event.
  const held = drag.references ?? [nearby(drag, vertical, 0, 0, zoom), nearby(drag, horizontal, 0, 0, zoom)]
  const follow = (pair, axis) => pair && match(pair.moving, pair.reference, axis, dx, dy, zoom, drag.node, true)
  const [above, beside] = held
  const v = follow(above, vertical)
  const h = follow(beside, horizontal)
  // Rounding a corner can close the original gap. Keep the same reference
  // and use its other axis when there is room on that side instead.
  return v || h ? [v, h] : [follow(beside, vertical), follow(above, horizontal)]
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
  const [column, row] = bypass ? [] : referencesFor(drag, rawX, rawY, zoom)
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
  // Preview only the closest reference unless both axes are aligned.
  const matches = [column, row].filter(Boolean).sort((a, b) => a.score - b.score)
  const candidates = matches.map((match) => guideSet(match, dx, dy)).filter(Boolean)
  const active = candidates.filter((g) => g.lines.some((line) => line.active))
  const guides = active.length ? active : candidates.slice(0, 1)
  // Remember only visible pairs, never the offset. Alt temporarily hides
  // them and a crossing with no gap has nothing to draw.
  const references = guides.length
    ? [column, row].map((pair) => (guides.some((g) => g.orientation === pair?.axis.orientation) ? pair : null))
    : drag.references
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
