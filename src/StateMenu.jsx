import React, { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Group, Shapes, Trash2, Ungroup } from 'lucide-react'
import { AlignmentGrid, selectionActions, spacing } from './Arrange'
import { ShapePicker } from './Shape'

export function StateMenu({ at, close, remove, ...props }) {
  const menu = useRef(null)
  const [expanded, setExpanded] = useState(false)
  const { states, reference, shape, setShape, group, grouped, arrange, regroup } = selectionActions(props)
  const multi = states.length > 1
  useLayoutEffect(() => {
    const el = menu.current
    const { width, height } = el.getBoundingClientRect()
    const x = at.x + width + 24 <= window.innerWidth ? at.x + 16 : at.x - width - 16
    el.style.left = Math.max(8, x) + 'px'
    el.style.top = Math.max(8, Math.min(at.y, window.innerHeight - height - 8)) + 'px'
  }, [at, expanded])
  useLayoutEffect(() => {
    const el = menu.current
    el.focus({ preventScroll: true })
    function outside(e) {
      if (!el.contains(e.target)) close()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('wheel', outside, true)
    document.addEventListener('focusin', outside, true)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('wheel', outside, true)
      document.removeEventListener('focusin', outside, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    }
  }, [close])
  function keyDown(e) {
    // While the menu has focus, keep editor shortcuts off the canvas.
    e.stopPropagation()
    if (e.key === 'Escape' || e.key === 'Tab') return close()
    const items = [...menu.current.querySelectorAll('button:enabled')]
    const i = items.indexOf(e.target)
    const next = {
      Home: 0,
      End: items.length - 1,
      ArrowUp: i <= 0 ? items.length - 1 : i - 1,
      ArrowLeft: i <= 0 ? items.length - 1 : i - 1,
      ArrowDown: (i + 1) % items.length,
      ArrowRight: (i + 1) % items.length,
    }[e.key]
    if (next !== undefined) {
      e.preventDefault()
      items[next].focus()
    }
  }
  function run(action) {
    return (...args) => {
      close()
      action(...args)
    }
  }
  return (
    <div
      ref={menu}
      className="state-menu"
      role="menu"
      aria-label={multi ? 'Selected states' : 'State'}
      tabIndex={-1}
      onKeyDown={keyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {multi && (
        <>
          <AlignmentGrid menu reference={reference} arrange={run(arrange)} />
          <hr />
          {spacing.map(([key, label, Icon]) => (
            <button
              key={key}
              role="menuitem"
              disabled={states.length < 3}
              title={states.length < 3 ? 'Select at least 3 states' : undefined}
              onClick={run(() => arrange(key))}
            >
              <Icon size={16} />
              {'Distribute ' + label.toLowerCase()}
            </button>
          ))}
          <hr />
          <button role="menuitem" disabled={!!group} onClick={run(() => regroup(false))}>
            <Group size={16} />
            Group
          </button>
          <button role="menuitem" disabled={!grouped} onClick={run(() => regroup(true))}>
            <Ungroup size={16} />
            Ungroup
          </button>
          <hr />
        </>
      )}
      <button role="menuitem" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <Shapes size={16} />
        Change shape
        <ChevronDown className="push" size={15} />
      </button>
      {expanded && <ShapePicker menu value={shape} onChange={run(setShape)} />}
      <button role="menuitem" className="delete-states" onClick={run(remove)}>
        <Trash2 size={16} />
        Delete
      </button>
    </div>
  )
}
