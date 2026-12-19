import React from 'react'
import { Check } from 'lucide-react'
import { changedEdge } from './editing'

const styles = [
  ['auto', 'Auto', 'M3 13H13V3H24'],
  ['straight', 'Straight', 'M3 13L24 3'],
  ['polyline', 'Polyline', 'M3 13H13V3H24'],
  ['curve', 'Curve', 'M3 13C16 13 10 3 24 3'],
]

const pathDefaults = { tracks: undefined, bends: undefined }
const curveDefaults = { controls: undefined, curvature: undefined }

// Switching between explicit styles retains their individual edits. Choosing
// the active style again resets just that style. Auto clears all manual routes.
// Connection points and shared junction positions are independent of line style.
export function changeLineStyle(doc, item, style, canStraighten) {
  let patch
  if (style === 'auto') {
    patch = { ...pathDefaults, ...curveDefaults, style: undefined }
    if (item.route && item.route !== 'auto') patch.route = 'auto'
  } else if (style !== item.style) patch = { style }
  else if (style === 'polyline') patch = canStraighten ? { ...pathDefaults, style: 'straight' } : pathDefaults
  else if (style === 'curve') patch = curveDefaults
  else return doc

  if (Object.keys(patch).every((key) => item[key] === patch[key])) return doc
  return changedEdge(doc, item.id, patch)
}

export function LineChoices({ item, onSelect, canStraighten, menu = false }) {
  const active = item.style ?? 'auto'
  return styles.map(([id, name, d]) => {
    if (menu && id === 'auto') return null
    const selected = active === id
    let reset
    if (selected && id === 'polyline' && (canStraighten || item.tracks || item.bends)) reset = 'Reset path'
    if (selected && id === 'curve' && (item.controls || item.curvature !== undefined)) reset = 'Reset curve'
    return (
      <button
        key={id}
        role={menu ? 'menuitemradio' : undefined}
        aria-checked={menu ? selected : undefined}
        aria-pressed={menu ? undefined : selected}
        aria-label={name}
        title={reset}
        onClick={() => onSelect(id)}
      >
        <svg
          width="27"
          height="16"
          aria-hidden="true"
          viewBox="0 0 27 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={d} strokeDasharray={id === 'auto' ? '3 3' : undefined} />
        </svg>
        {name}
        {menu && selected && (
          <>
            <span className="push reset-hint">{reset}</span>
            <Check size={15} />
          </>
        )}
      </button>
    )
  })
}
