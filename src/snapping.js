import { groupOffset } from './editing'

// All distances in this interaction are measured in screen pixels.
const SNAP = 7
const PROXIMITY = 168
const axes = ['left', 'x', 'right']

// Compare like anchors. Only one fixed state supplies all three guides.
// Within range, prefer an actual snap, then the nearest card in that column.
function nearby(moving, fixed, dx, dy, zoom, grabbed) {
  let best
  for (const a of moving) {
    if (a.kind === 'text') continue
    for (const b of fixed) {
      if (b.kind === 'text') continue
      const gapY = Math.max(b.top - a.bottom - dy, a.top + dy - b.bottom)
      const gapX = Math.max(0, b.left - a.right - dx, a.left + dx - b.right)
      if (gapY <= 0 || gapY * zoom > PROXIMITY || gapX * zoom > 72) continue
      let target = b.x - a.x
      for (const side of ['left', 'right']) {
        const next = b[side] - a[side]
        if (Math.abs(next - dx) < Math.abs(target - dx)) target = next
      }
      const error = Math.abs(target - dx) * zoom
      const snap = error <= SNAP
      const distance = Math.hypot(gapX, gapY) * zoom
      if (distance > PROXIMITY) continue
      // A row of equally close group members should follow the grabbed card.
      const score = distance + error * 0.4 + (a.id === grabbed ? 0 : 1)
      if (!best || (snap && !best.snap) || (snap === best.snap && score < best.score))
        best = { moving: a, reference: b, target, snap, score }
    }
  }
  return best
}

// Work from the press-time rectangles on every move, including release.
// A single translation keeps groups rigid and avoids accumulating snap offsets.
export function dragLayout({ origins, fixed, p: origin, node }, point, zoom, bypass) {
  const rawX = point.x - origin.x
  const rawY = Math.round(point.y - origin.y)
  const match = bypass ? null : nearby(origins, fixed, rawX, rawY, zoom, node)
  const freeX = Math.round(rawX)
  let desiredX = match?.snap ? match.target : freeX
  // Don't let a magnetic adjustment close a narrow gap to a different
  // card. Reflow would otherwise displace that neighbour on release.
  if (
    desiredX !== freeX &&
    origins.some((a) =>
      fixed.some(
        (b) =>
          a.bottom + rawY > b.top &&
          a.top + rawY < b.bottom &&
          (a.right + freeX <= b.left || a.left + freeX >= b.right) &&
          a.right + desiredX > b.left &&
          a.left + desiredX < b.right,
      ),
    )
  )
    desiredX = freeX
  const { dx, dy } = groupOffset(origins, fixed, desiredX, rawY)
  const positions = new Map(origins.map((n) => [n.id, { x: n.x + dx, y: n.y + dy }]))
  if (!match) return { positions }
  const { moving: a, reference: b } = match
  // Only the empty interval between the two facing edges is a ruler.
  const top = Math.min(a.bottom + dy, b.bottom)
  const bottom = Math.max(a.top + dy, b.top)
  if (bottom <= top) return { positions }
  const guides = {
    reference: b.id,
    moving: a.id,
    top,
    bottom,
    lines: axes.map((axis) => ({
      key: axis === 'x' ? 'center' : axis,
      x: b[axis],
      active: Math.abs(a[axis] + dx - b[axis]) < 1e-6,
    })),
  }
  return { positions, guides }
}

// The label is measured in canvas units, but drawn at a readable screen size.
// Equal-width states align on all three axes; show one value on the right.
export function measureGap(guides, zoom) {
  const line = guides?.lines.findLast((line) => line.active)
  if (!line) return null
  const length = guides.bottom - guides.top
  const gap = Number(length.toFixed(2))
  const label = gap + ' px'
  const scale = Math.min(1 / zoom, length / 15)
  return {
    x: line.x,
    y: guides.top + length / 2,
    gap,
    label,
    scale,
    width: label.length * 7 + 14,
    height: Math.min(18, length / scale - 1),
  }
}
