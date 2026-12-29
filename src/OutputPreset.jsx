import React from 'react'
import { ChevronDown } from 'lucide-react'
import { ActionHighlight } from './ActionHighlight'

// The hint is separate from the editable or copyable value.
export function OutputAction({ action }) {
  const { enabled } = React.useContext(ActionHighlight)
  if (!action) return null
  const label = '(' + action + ')'
  return (
    <span className="output-action">
      {enabled ? <mark>{label}</mark> : label}{' '}
    </span>
  )
}

export default function OutputPreset({ label, options, value, onChange }) {
  return (
    <div className="sm-preset" title="Choose a preset">
      <ChevronDown size={14} aria-hidden="true" />
      <select
        aria-label={label + ' presets'}
        value={options.some((option) => option.value === value) ? value : ''}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="" disabled>
          Presets
        </option>
        {options.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
    </div>
  )
}
