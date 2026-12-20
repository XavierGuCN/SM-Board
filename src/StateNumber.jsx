import React, { useState } from 'react'
import './state-number.css'

// A text input with a numeric keyboard keeps leading zeros. The S prefix
// lives outside the editable region. Leave old IDs alone until a number is entered.
export function StateNumber({ ref, item, sidebar, onEdit, onBlur, error }) {
  const [draft, setDraft] = useState(null)
  const legacy = !/^S\d+$/.test(item.code)
  const digits = draft ?? (legacy ? '' : item.code.slice(1))
  return (
    <label className={'state-number code' + (sidebar ? ' field' : '')}>
      {(!legacy || draft !== null) && <span aria-hidden="true">S</span>}
      <input
        id={sidebar ? 'state-code' : undefined}
        ref={ref}
        aria-label={sidebar ? 'State ID' : 'State number'}
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={63}
        value={digits}
        size={Math.max(1, digits.length)}
        placeholder={legacy ? item.code : undefined}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={!!error}
        style={sidebar ? undefined : { width: Math.max(1, digits.length || item.code.length) + 0.2 + 'ch' }}
        onChange={(e) => {
          const value = e.target.value.replace(/^S(?=\d)/, '')
          if (!/^\d*$/.test(value)) return
          setDraft(value)
          onEdit?.(value)
        }}
        onBlur={() => {
          if (sidebar) setDraft(null)
          onBlur?.()
        }}
        onKeyDown={(e) => {
          if (sidebar && e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
        }}
      />
    </label>
  )
}
