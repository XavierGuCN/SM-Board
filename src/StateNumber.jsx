import React, { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import './state-number.css'

// Opening and closing an imported ID without typing must not renumber it.
export function enteredNumber(input) {
  return input.hasAttribute('data-edited') ? input.value : null
}

function NumberInput({ item, draft, onEdit, error, inline, ...props }) {
  const legacy = !/^S\d+$/.test(item.code)
  const digits = draft ?? (legacy ? '' : item.code.slice(1))
  return (
    <input
      data-edited={draft !== null ? '' : undefined}
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={63}
      value={digits}
      size={Math.max(1, digits.length)}
      placeholder={legacy ? item.code : undefined}
      spellCheck={false}
      autoComplete="off"
      aria-invalid={!!error}
      style={inline ? { width: Math.max(1, digits.length || item.code.length) + 0.2 + 'ch' } : undefined}
      onChange={(e) => {
        const value = e.target.value.replace(/^S(?=\d)/i, '')
        if (/^\d*$/.test(value)) onEdit(value)
      }}
      {...props}
    />
  )
}

export function StateNumber({ ref, item, onEdit, error }) {
  const [draft, setDraft] = useState(null)
  return (
    <label className="state-number code">
      {(/^S\d+$/.test(item.code) || draft !== null) && <span aria-hidden="true">S</span>}
      <NumberInput
        inline
        ref={ref}
        aria-label="State number"
        {...{ item, draft, error }}
        onEdit={(value) => {
          setDraft(value)
          onEdit?.(value)
        }}
      />
    </label>
  )
}

export function StateIdField({ item, states, onEdit, onCommit, error }) {
  const [draft, setDraft] = useState(null)
  const [active, setActive] = useState(null)
  const input = useRef(null)
  const option = useRef(null)
  const open = active !== null
  const last = states.length - 1
  const current = states.findIndex((state) => state.id === item.id)

  useLayoutEffect(() => {
    if (active === null) return
    input.current.focus({ preventScroll: true })
    option.current?.scrollIntoView({ block: 'nearest' })
  }, [active])

  function choose(index) {
    setActive(null)
    setDraft(null)
    onCommit(String(index))
  }

  function onKeyDown(e) {
    if (e.nativeEvent.isComposing) return
    const save = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's'
    const arrow = e.key === 'ArrowDown' || e.key === 'ArrowUp'
    if (!arrow && !save && e.key !== 'Enter' && e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    if (arrow) {
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive(open ? Math.max(0, Math.min(last, active + step)) : current)
    } else if (e.key === 'Escape') {
      setActive(null)
      setDraft(null)
      onEdit()
    } else if (save) {
      setActive(null)
      if (onCommit(draft, true, e.shiftKey)) setDraft(null)
    } else if (open) choose(active)
    else e.currentTarget.blur()
  }

  return (
    <div className="state-order-select">
      <label htmlFor="state-code" title="For hardware codes, use State Encoding → Custom.">
        State ID
      </label>
      <div className="state-id-control">
        <NumberInput
          ref={input}
          id="state-code"
          className="field"
          role="combobox"
          inputMode={open ? 'none' : 'numeric'}
          aria-expanded={open}
          aria-controls={open ? 'state-id-options' : undefined}
          aria-activedescendant={open ? 'state-id-' + active : undefined}
          aria-describedby="state-id-range"
          {...{ item, draft, error, onKeyDown }}
          onEdit={(value) => {
            setActive(null)
            setDraft(value)
            onEdit()
          }}
          onClick={() => setActive(null)}
          onBlur={() => {
            setActive(null)
            if (draft !== null) onCommit(draft)
            setDraft(null)
          }}
        />
        <button
          type="button"
          aria-label="Choose state ID"
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setActive(open ? null : current)}
        >
          <ChevronDown size={14} />
        </button>
        {open && (
          <div
            id="state-id-options"
            role="listbox"
            aria-label="State ID choices"
            onMouseDown={(e) => e.preventDefault()}
          >
            {states.map((_, index) => (
              <div
                key={index}
                id={'state-id-' + index}
                ref={index === active ? option : null}
                role="option"
                aria-selected={index === current}
                data-active={index === active || undefined}
                onClick={() => choose(index)}
              >
                {index}
              </div>
            ))}
          </div>
        )}
      </div>
      <span id="state-id-range">0–{last}</span>
    </div>
  )
}
