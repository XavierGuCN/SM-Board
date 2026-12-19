import React from 'react'
import './quick-arrows.css'

const sides = [
  ['top', 'above', 0, -1, -90],
  ['right', 'to the right', 1, 0, 0],
  ['bottom', 'below', 0, 1, 90],
  ['left', 'to the left', -1, 0, 180],
]

// Screen-sized controls, separate from the state hitbox and connection ports.
export function arrowPositions(node, graph, zoom) {
  if (!node) return []
  // Use the resolved ports, including both ends of a self-loop.
  const occupied = new Set()
  for (const edge of graph.edges) {
    if (edge.from === node.id) occupied.add(edge.startPort)
    if (edge.to === node.id) occupied.add(edge.endPort)
  }
  const available = sides.filter(([side]) => !occupied.has(side))
  const size = Math.min(1, Math.max(0.68, zoom * 1.2))
  const distance = (Math.max(7, 10 * zoom) + 14 * size) / zoom
  const radius = (13 * size) / zoom
  return available.map(([side, name, dx, dy, angle]) => {
    const x = node.x + dx * (node.w / 2 + distance)
    const y = node.y + dy * (node.h / 2 + distance)
    const candidates = [0, 1, -1, 2, -2, 3, -3].flatMap((k) => {
      const shift = k * radius * 1.85
      const point = { x: x + Math.abs(dy) * shift, y: y + Math.abs(dx) * shift }
      if (k === 0 || Math.abs(shift) < 10 + radius) return [point]
      const inward = distance - 1.18 * radius
      return [point, { x: point.x - inward * dx, y: point.y - inward * dy, compact: true }]
    })
    const clear = (p) =>
      !graph.nodes.some(
        (n) => n !== node && Math.abs(p.x - n.x) < n.w / 2 + radius && Math.abs(p.y - n.y) < n.h / 2 + radius,
      )
    const free = candidates.filter(clear)
    const fitsLabel = (p) =>
      !graph.badges.some(
        (b) => Math.abs(p.x - b.x) < b.w / 2 + radius && Math.abs(p.y - b.y) < b.h / 2 + radius,
      ) &&
      !graph.edges.some(
        (e) =>
          e.labelWidth &&
          Math.abs(p.x - e.mid.x) < e.labelWidth / 2 + radius * (p.compact ? 0.84 : 1) &&
          Math.abs(p.y - e.mid.y) < e.labelHeight / 2 + radius * (p.compact ? 0.84 : 1),
      )
    const pos = free.find(fitsLabel) || free[0] || candidates[0]
    return { ...pos, side, name, angle, scale: (size * (pos.compact ? 0.84 : 1)) / zoom }
  })
}

// Keep the overlay alive while the pointer travels through the gap, without
// adding an invisible element that intercepts clicks on edges or ports.
export function nearArrow(node, arrows, p) {
  if (p.x >= node.left && p.x <= node.right && p.y >= node.top && p.y <= node.bottom) return true
  return arrows.some((a) => {
    const margin = 16 * a.scale
    const x = node.x,
      y = node.y
    return (
      p.x >= Math.min(x, a.x) - margin &&
      p.x <= Math.max(x, a.x) + margin &&
      p.y >= Math.min(y, a.y) - margin &&
      p.y <= Math.max(y, a.y) + margin
    )
  })
}

export function QuickArrows({ node, arrows, add }) {
  return arrows.map((a) => (
    <g
      key={a.side}
      data-quick-add={a.side}
      data-source={node.id}
      role="button"
      tabIndex={0}
      aria-label={`Add state ${a.name}`}
      className="quick-add"
      transform={`translate(${a.x} ${a.y}) rotate(${a.angle}) scale(${a.scale})`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          e.stopPropagation()
          if (!e.repeat) add(node.id, a.side)
        }
      }}
    >
      <title>{`Add and connect the next state ${a.name}`}</title>
      <rect x="-13" y="-13" width="26" height="26" fill="transparent" />
      <path d="M-10 -2.3 H1 V-7.1 L10 0 L1 7.1 V2.3 H-10 Z" />
    </g>
  ))
}
