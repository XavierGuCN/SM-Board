import { alongPath } from './paths.js'
import { clamp } from './model.js'

// Work on the final, private path of a transition. A polyline already has
// every vertex we need. Flatten a cubic at sub-pixel resolution so that
// 50% means half the arc length even when its control points are asymmetric.
export function vertices(edge) {
  if (!edge.handles.length) return edge.points
  const [a, b, c, d] = edge.points
  const bend = (p, q, r) => Math.hypot(p.x - 2 * q.x + r.x, p.y - 2 * q.y + r.y)
  const steps = clamp(Math.ceil(Math.sqrt(12 * Math.max(bend(a, b, c), bend(b, c, d)))), 16, 512)
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps,
      u = 1 - t
    const at = (key) => u ** 3 * a[key] + 3 * u * t * (u * b[key] + t * c[key]) + t ** 3 * d[key]
    return { x: at('x'), y: at('y') }
  })
}

export function labelPoint(edge) {
  return alongPath(vertices(edge), edge.labelRatio)
}

// Project the grabbed point onto the closest run, retaining progress
// along the entire path so a label can cross bends without editing them.
function project(points, p) {
  let length = 0,
    at = 0,
    best = Infinity,
    vertical = false
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const dx = points[i].x - a.x,
      dy = points[i].y - a.y
    const square = dx * dx + dy * dy
    if (!square) continue
    const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / square, 0, 1)
    const distance = (a.x + t * dx - p.x) ** 2 + (a.y + t * dy - p.y) ** 2
    const span = Math.sqrt(square)
    if (distance < best) {
      best = distance
      vertical = Math.abs(dy) > Math.abs(dx)
      at = length + t * span
    }
    length += span
  }
  return { at, length, vertical }
}

export function slideLabel(gesture, pointer, zoom, bypass) {
  const { edge, p } = gesture
  const points = (gesture.labelPath ??= vertices(edge))
  // A collision can put the text beside the line with a short leader.
  // Apply the pointer delta to the attachment, preserving the grab offset.
  const origin = edge.wireMid ?? edge.mid
  const { at, length, vertical } = project(points, {
    x: origin.x + pointer.x - p.x,
    y: origin.y + pointer.y - p.y,
  })
  if (!length) return null
  // A short line must still have room to move on both sides of the snap zone.
  const nearCenter = (d) => Math.abs(d - length / 2) * zoom <= Math.min(7, length * zoom * 0.12)
  const snapped = !bypass && nearCenter(at)
  const labelRatio = snapped ? 0.5 : at / length
  // Perpendicular motion or returning to the start must not replace an
  // automatic placement or create an empty undo step.
  gesture.startRatio ??= edge.labelRatio ?? project(points, origin).at / length
  // A box-centered label can already be in the snap zone because the
  // arrow stops short of the box. Keep it automatic on a no-op drag.
  const sameCenter =
    edge.labelRatio === undefined && points.length === 2 && snapped && nearCenter(gesture.startRatio * length)
  const changed =
    !sameCenter &&
    Math.abs(at / length - gesture.startRatio) > 1e-9 &&
    Math.abs(labelRatio - gesture.startRatio) > 1e-9
  return { id: edge.id, label: true, snapped, vertical, changed, data: { labelRatio } }
}
