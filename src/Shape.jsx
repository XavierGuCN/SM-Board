import React from 'react'
import { defaultShape } from './model'
import { shapeNames } from './shapes'

// Shared by the actual card, its clipping path, the minimap and shape picker.
export function Outline({ node, expand = 0, preview = false, ...attrs }) {
  const { shape, w, h } = node
  const radius = shape === 'rounded' ? (preview ? 4 : 10) + expand : 0
  return (
    <rect
      x={-expand}
      y={-expand}
      width={w + 2 * expand}
      height={h + 2 * expand}
      rx={radius}
      ry={radius}
      {...attrs}
    />
  )
}

const shortNames = { rect: 'Rectangle', rounded: 'Rounded' }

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
              <Outline preview node={{ w: 30, h: 20, shape }} />
            </svg>
            <span>{shortNames[shape]}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
