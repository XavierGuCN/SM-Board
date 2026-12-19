import React from 'react'
import { defaultShape } from './model'
import { shapeNames } from './shapes'

// Shared by the actual card, its clipping path, the minimap and shape picker.
export function Outline({ node, expand = 0, preview = false, ...attrs }) {
  const { shape, w, h, capRadius, bevel } = node
  const x = -expand,
    y = -expand,
    right = w + expand,
    bottom = h + expand
  if (shape === 'diamond')
    return (
      <polygon
        points={`${w / 2},${y} ${right},${h / 2} ${w / 2},${bottom} ${x},${h / 2}`}
        strokeLinejoin="round"
        {...attrs}
      />
    )
  if (shape === 'hexagon')
    return (
      <polygon
        points={`${x},${h / 2} ${x + bevel},${y} ${right - bevel},${y} ${right},${h / 2} ${right - bevel},${bottom} ${x + bevel},${bottom}`}
        strokeLinejoin="round"
        {...attrs}
      />
    )
  if (shape === 'circle' || shape === 'doubleCircle')
    return <circle cx={w / 2} cy={h / 2} r={h / 2 + expand} {...attrs} />
  if (shape === 'ellipse')
    return <ellipse cx={w / 2} cy={h / 2} rx={w / 2 + expand} ry={h / 2 + expand} {...attrs} />
  const rx = shape === 'capsule' ? capRadius + expand : shape === 'rect' ? 0 : (preview ? 4 : 10) + expand
  return (
    <rect
      x={x}
      y={y}
      width={w + 2 * expand}
      height={h + 2 * expand}
      rx={rx}
      ry={shape === 'capsule' ? h / 2 + expand : rx}
      {...attrs}
    />
  )
}

const shortNames = { rect: 'Rect', rounded: 'Rounded', doubleCircle: 'Double' }

export function ShapePicker({ value = defaultShape, onChange, menu }) {
  return (
    <div className="shape-picker">
      <div className="shape-heading">
        <span>Shape</span>
        <span>{shapeNames[value] || 'Mixed'}</span>
      </div>
      <div role="group" aria-label="Shape" className="shape-strip">
        {Object.entries(shapeNames).map(([shape, name]) => (
          <button
            type="button"
            key={shape}
            aria-label={name}
            title={name}
            role={menu ? 'menuitemradio' : undefined}
            aria-checked={menu ? value === shape : undefined}
            aria-pressed={menu ? undefined : value === shape}
            onClick={() => {
              if (menu || shape !== value) onChange(shape)
            }}
          >
            <svg
              aria-hidden="true"
              width="26"
              height="21"
              viewBox="-2 -2 34 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
            >
              <Outline preview node={{ w: 30, h: 20, shape, capRadius: 10, bevel: 6 }} />
              {shape === 'doubleCircle' && <circle cx="15" cy="10" r="6.5" strokeWidth="1.3" />}
            </svg>
            <span>{shortNames[shape] ?? name}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
