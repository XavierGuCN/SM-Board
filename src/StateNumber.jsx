import React, { useState } from 'react'
import './state-number.css'

// Opening and closing an imported ID without typing must not renumber it.
export function enteredNumber(input) {
  return input.hasAttribute('data-edited') ? input.value : null
}

export function StateNumber({ ref, item, sidebar, onEdit, onCommit, error }) {
  const [draft, setDraft] = useState(null)
  const legacy = !/^S\d+$/.test(item.code)
  const digits = draft ?? (legacy ? '' : item.code.slice(1))
  return (
    <label className={'state-number code' + (sidebar ? ' field' : '')}>
      {(!legacy || draft !== null) && <span aria-hidden="true">S</span>}
      <input
        id={sidebar ? 'state-code' : undefined}
        ref={ref}
        data-edited={draft !== null ? '' : undefined}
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
          const value = e.target.value.replace(/^S(?=\d)/i, '')
          if (!/^\d*$/.test(value)) return
          setDraft(value)
          onEdit?.(value)
        }}
        onBlur={() => {
          if (!sidebar || draft === null) return
          onCommit(draft)
          setDraft(null)
        }}
        onKeyDown={(e) => {
          if (!sidebar || e.nativeEvent.isComposing) return
          const save = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's'
          if (!save && e.key !== 'Enter' && e.key !== 'Escape') return
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'Escape') {
            setDraft(null)
            onEdit?.()
          } else if (save) {
            if (onCommit(draft, true, e.shiftKey)) setDraft(null)
          } else e.currentTarget.blur()
        }}
      />
    </label>
  )
}
