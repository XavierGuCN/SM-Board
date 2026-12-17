// Diagrams use the bounding box for layout but attach lines to the painted
// outline. Keep the transverse coordinate fixed so orthogonal runs stay exact.
export const shaped = (n) =>
  ['ellipse', 'circle', 'doubleCircle', 'diamond', 'capsule', 'hexagon'].includes(n.shape)
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
const arc = (t) => Math.sqrt(Math.max(0, 1 - t * t))

// Distance from the centre to the left/right or top/bottom edge along a
// horizontal or vertical ray through the given transverse coordinate.
function extent(n, horizontal, cross) {
  const a = n.w / 2,
    b = n.h / 2
  const r = horizontal ? a : b,
    s = horizontal ? b : a
  const t = clamp(Math.abs(cross) / s, 0, 1)
  switch (n.shape) {
    case 'diamond':
      return r * (1 - t)
    case 'circle':
    case 'doubleCircle':
    case 'ellipse':
      return r * arc(t)
    case 'capsule': {
      const c = n.capRadius
      return horizontal ? a - c + c * arc(t) : b * arc(Math.max(0, 1 - (a - Math.abs(cross)) / c))
    }
    case 'hexagon':
      return horizontal ? a - n.bevel * t : b * clamp((a - Math.abs(cross)) / n.bevel, 0, 1)
    default:
      return r
  }
}

export function routeAnchor(n, side, along, pad = 0) {
  const horizontal = side === 'left' || side === 'right'
  const sign = side === 'left' || side === 'top' ? -1 : 1
  if (!shaped(n)) {
    return horizontal ? { x: n[side] + sign * pad, y: along } : { x: along, y: n[side] + sign * pad }
  }
  const center = horizontal ? n.y : n.x
  const limit = (horizontal ? n.h : n.w) / 2 - 10
  along = clamp(along, center - limit, center + limit)
  const outward = sign * (extent(n, horizontal, along - center) + pad)
  return horizontal ? { x: n.x + outward, y: along } : { x: along, y: n.y + outward }
}

export function anchor(n, side, ratio = 0.5, pad = 0) {
  const span = (length) => clamp(ratio * length, 10, length - 10)
  if (side === 'left' || side === 'right') return routeAnchor(n, side, n.top + span(n.h), pad)
  if (side === 'top' || side === 'bottom') return routeAnchor(n, side, n.left + span(n.w), pad)
  return { x: n.x, y: n.y }
}

// Work in the first quadrant. Polygon sides use a projected point on a
// segment. The closest point on an elliptical arc has zero tangential
// component to the pointer, which can be solved by bisecting the arc.
function nearest(n, p) {
  const a = n.w / 2,
    b = n.h / 2
  const x = Math.abs(p.x - n.x),
    y = Math.abs(p.y - n.y)
  let px, py
  if (n.shape === 'hexagon' || n.shape === 'diamond') {
    const cut = n.shape === 'diamond' ? a : n.bevel
    const t = clamp(((a - x) * cut + y * b) / (cut * cut + b * b), 0, 1)
    px = a - cut * t
    py = b * t
    if (x < a - cut && b - y < Math.hypot(x - px, y - py)) {
      px = x
      py = b
    }
  } else {
    const r = n.shape === 'capsule' ? n.capRadius : a
    const center = a - r
    if (x < center) {
      px = x
      py = b
    } else {
      let lo = 0,
        hi = Math.PI / 2
      for (let i = 0; i < 28; i++) {
        const theta = (lo + hi) / 2,
          c = Math.cos(theta),
          s = Math.sin(theta)
        if ((b * b - r * r) * c * s + r * (x - center) * s - b * y * c > 0) hi = theta
        else lo = theta
      }
      const theta = (lo + hi) / 2
      px = center + r * Math.cos(theta)
      py = b * Math.sin(theta)
    }
  }
  return {
    x: n.x + (p.x < n.x ? -px : px),
    y: n.y + (p.y < n.y ? -py : py),
    distance: Math.hypot(x - px, y - py),
  }
}

export function hitOutline(n, p, pad) {
  if (p.x < n.left - pad || p.x > n.right + pad || p.y < n.top - pad || p.y > n.bottom + pad) return false
  if (!shaped(n)) return true
  const dy = Math.abs(p.y - n.y)
  if (dy <= n.h / 2 && Math.abs(p.x - n.x) <= extent(n, true, dy)) return true
  return nearest(n, p).distance <= pad
}

export function closestAnchor(n, p, preferred) {
  const edge = nearest(n, p)
  const x = Math.abs(edge.x - n.x),
    y = Math.abs(edge.y - n.y)
  const alongX = edge.x < n.x ? 'left' : 'right'
  const alongY = edge.y < n.y ? 'top' : 'bottom'
  // At a corner either projection may represent the same point. Keep the
  // existing side when possible, but never snap a vertex onto a flat edge.
  const horizontal =
    x > n.w / 2 - 10 ||
    (y <= n.h / 2 - 10 && (preferred === alongX || (preferred !== alongY && x * n.h > y * n.w)))
  return { ...edge, side: horizontal ? alongX : alongY }
}

// A control point at a sloped side must start in the exterior half-plane,
// otherwise the first or last part of the curve disappears behind the card.
export function outsideControl(n, point, control) {
  if (!shaped(n)) return control
  const a = n.w / 2,
    b = n.h / 2
  const x = point.x - n.x,
    y = point.y - n.y
  let nx, ny
  if (n.shape === 'diamond') {
    nx = Math.sign(x) / a
    ny = Math.sign(y) / b
  } else if (n.shape === 'hexagon') {
    nx = Math.abs(y) >= b ? 0 : Math.sign(x) / n.bevel
    ny = Math.sign(y) / b
  } else {
    const r = n.shape === 'capsule' ? n.capRadius : a
    nx = (Math.sign(x) * Math.max(0, Math.abs(x) - a + r)) / (r * r)
    ny = y / (b * b)
  }
  const len = Math.hypot(nx, ny) || 1
  nx /= len
  ny /= len
  const dx = control.x - point.x,
    dy = control.y - point.y
  const depth = dx * nx + dy * ny
  const need = Math.max(12, (n.shape === 'diamond' ? 0.35 : 0.14) * Math.hypot(dx, dy))
  if (depth >= need) return control
  return { x: control.x + (need - depth) * nx, y: control.y + (need - depth) * ny }
}
