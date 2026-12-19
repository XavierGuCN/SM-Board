// Preserve a rectangular content area inside every outline. The extra space
// belongs to the shape, so layout, alignment, and snapping use the outer size.
export const shapeNames = {
  rect: 'Rectangle',
  rounded: 'Rounded rectangle',
  capsule: 'Capsule',
  hexagon: 'Hexagon',
  ellipse: 'Ellipse',
  circle: 'Circle',
  doubleCircle: 'Double circle',
  diamond: 'Diamond',
}

export function outlineSize(shape, contentW, contentH) {
  const capRadius = Math.min(54, contentH / 2)
  const bevel = Math.min(38, Math.max(18, Math.round(contentH * 0.24)))
  let w = contentW,
    h = contentH
  if (shape === 'capsule') w += Math.max(0, 2 * (capRadius - 10))
  if (shape === 'hexagon') w += 2 * (bevel - 7)
  if (shape === 'circle' || shape === 'doubleCircle') {
    // Enclose the inner text and value columns, including the second ring.
    const ring = shape === 'doubleCircle' ? 16 : 0
    w = h = Math.ceil(Math.hypot(contentW - 14, contentH - 10)) + ring
  }
  if (shape === 'ellipse') {
    w = Math.ceil(contentW * 1.32)
    h = Math.max(78, Math.ceil(contentH * 1.36))
  }
  if (shape === 'diamond') {
    w = 2 * (contentW - 18)
    h = Math.max(116, 2 * (contentH - 12))
  }
  return { shape, w, h, contentW, contentH, capRadius, bevel }
}
