import React from 'react'
import { Outline } from './Shape'

// Stop at the text boundary, including when its background is transparent.
function tetherEnd(target, box) {
  const dx = target.x - box.x
  const dy = target.y - box.y
  const k = Math.max(1, (2 * Math.abs(dx)) / box.w, (2 * Math.abs(dy)) / box.h)
  return { x: box.x + dx / k, y: box.y + dy / k }
}

// Editing aids sit behind the diagram and stay out of image exports.
export function LayoutGuides({ graph, showBlocks, selection, drag, zoom }) {
  const states = graph.nodes.filter((n) => n.kind !== 'text')
  const left = Math.min(...states.map((n) => n.left)) - 24 / zoom
  const right = Math.max(...states.map((n) => n.right)) + 24 / zoom
  const box = graph.nodes.find(
    (n) => n.anchor && (drag ? drag.positions.has(n.id) : selection?.kind === 'text' && selection.id === n.id),
  )
  const target = states.find((n) => n.id === box?.anchor.id)
  const point = target && tetherEnd(target, box)
  const connected = target && graph.edges.some((e) => e.from === box.id && e.to === target.id)
  return (
    <g pointerEvents="none" aria-hidden="true">
      {showBlocks &&
        graph.dividers.map((y, index) => (
          <path
            key={index}
            data-block-divider={index + 1}
            d={`M${left} ${y}H${right}`}
            stroke="var(--muted)"
            strokeOpacity=".38"
            strokeWidth={1 / zoom}
            strokeDasharray={`${6 / zoom} ${6 / zoom}`}
          />
        ))}
      {target && (
        <g data-anchor-target={target.id}>
          {!connected && (
            <line
              x1={target.x}
              y1={target.y}
              x2={point.x}
              y2={point.y}
              stroke="var(--soft)"
              strokeOpacity=".7"
              strokeWidth={1 / zoom}
              strokeDasharray={`${2 / zoom} ${4 / zoom}`}
            />
          )}
          <Outline
            node={target}
            expand={5 / zoom}
            transform={`translate(${target.left} ${target.top})`}
            fill="none"
            stroke="var(--soft)"
            strokeWidth={1 / zoom}
            strokeDasharray={`${4 / zoom} ${3 / zoom}`}
          />
        </g>
      )}
    </g>
  )
}
