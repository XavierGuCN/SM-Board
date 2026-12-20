export const shapeNames = {
  rect: 'Rectangle',
  rounded: 'Rounded rectangle',
}

// Keep old files readable without bringing retired shapes back into the picker.
const retired = new Set(['capsule', 'hexagon', 'circle', 'doubleCircle', 'ellipse', 'diamond'])

export function readShape(shape = 'rounded') {
  if (retired.has(shape)) return 'rect'
  return typeof shape === 'string' && Object.hasOwn(shapeNames, shape) ? shape : null
}
