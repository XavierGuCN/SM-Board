import React, { useLayoutEffect, useRef } from 'react'

export function CanvasMenu({ at, close, className, label, children }) {
  const menu = useRef(null)
  useLayoutEffect(() => {
    const el = menu.current
    const { width, height } = el.getBoundingClientRect()
    const y = Math.max(8, Math.min(at.y, window.innerHeight - height - 8))
    // Leave the condition readable beside the menu whenever space permits.
    const label = at.label
    const beside =
      label &&
      label.bottom >= y &&
      label.top <= y + height &&
      label.left <= at.x + 16 &&
      label.right >= at.x - 16
    const right = beside ? Math.max(at.x, label.right) : at.x
    const left = beside ? Math.min(at.x, label.left) : at.x
    const x = right + width + 24 <= window.innerWidth ? right + 16 : left - width - 16
    el.style.left = Math.max(8, x) + 'px'
    el.style.top = y + 'px'
  })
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
    if (e.key === 'Escape') return close()
    if (e.target.tagName === 'SELECT') return
    if (e.key === 'Tab') return close()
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
  return (
    <div
      ref={menu}
      className={'canvas-menu ' + className}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={keyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </div>
  )
}
