import React from 'react'
import { ChevronDown } from 'lucide-react'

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
