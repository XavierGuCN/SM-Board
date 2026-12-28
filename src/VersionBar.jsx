import React, { useLayoutEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  GitCompareArrows,
  History,
  Pencil,
  Plus,
  Star,
  Trash2,
} from 'lucide-react'
import { useOrderDrag } from './order'
import './version-bar.css'

function TabMenu({ entry, anchor, x, active, close, action }) {
  const menu = useRef(null)
  useLayoutEffect(() => {
    const el = menu.current
    const rect = anchor.getBoundingClientRect()
    el.style.left = Math.max(6, Math.min(x ?? rect.left, window.innerWidth - el.offsetWidth - 6)) + 'px'
    el.style.top = Math.max(6, rect.top - el.offsetHeight - 4) + 'px'
    const items = [...el.querySelectorAll('button:enabled')]
    items[0].focus({ preventScroll: true })
    const outside = (e) => {
      if (!el.contains(e.target) && !anchor.querySelector('.vb-more')?.contains(e.target)) close()
    }
    const key = (e) => {
      // Do not let editor shortcuts delete a selected state while a menu is open.
      e.stopPropagation()
      if (e.key === 'Tab') return close()
      e.preventDefault()
      if (e.key === 'Escape') {
        close()
        anchor.querySelector('[role=tab]')?.focus({ preventScroll: true })
      }
      if (e.key === 'Enter' || e.key === ' ') {
        if (!e.repeat && el.contains(document.activeElement)) document.activeElement.click()
        return
      }
      const i = items.indexOf(document.activeElement)
      if (e.key === 'ArrowUp') items[(i + items.length - 1) % items.length].focus()
      if (e.key === 'ArrowDown') items[(i + 1) % items.length].focus()
      if (e.key === 'Home') items[0].focus()
      if (e.key === 'End') items.at(-1).focus()
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [anchor, x, close])
  const items = [
    ['copy', Copy, 'Duplicate'],
    ['rename', Pencil, 'Rename'],
    ['diff', GitCompareArrows, 'Compare'],
    ['star', Star, entry.starred ? 'Unstar' : 'Star'],
    ['delete', Trash2, 'Delete'],
  ]
  return (
    <div
      ref={menu}
      className="vb-menu"
      role="menu"
      aria-label={'Manage version ' + entry.name}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="vb-menu-title">{entry.name}</div>
      {items.map(([type, Icon, text]) => (
        <button
          role="menuitem"
          type="button"
          key={type}
          disabled={type === 'diff' && active}
          className={type === 'delete' ? 'vb-delete' : undefined}
          onClick={() => {
            close()
            action(type, entry)
          }}
        >
          <Icon size={15} fill={type === 'star' && entry.starred ? 'currentColor' : 'none'} />
          {text}
        </button>
      ))}
    </div>
  )
}

function TabNameEditor({ entry, finish }) {
  const input = useRef(null)
  const endKey = useRef(null)
  const [text, setText] = useState(entry.name)
  useLayoutEffect(() => {
    input.current.closest('.vb-item').scrollIntoView({ block: 'nearest', inline: 'nearest' })
    input.current.focus({ preventScroll: true })
    input.current.select()
  }, [])
  return (
    <span className="vb-tab vb-editing" data-order-id={entry.id}>
      {entry.starred && <Star size={13} fill="currentColor" />}
      <span className="vb-name">
        <span aria-hidden="true">{text || entry.name}</span>
        <input
          ref={input}
          aria-label="New version name"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={128}
          autoComplete="off"
          onContextMenu={(e) => e.stopPropagation()}
          onBlur={(e) => {
            const target = endKey.current && e.currentTarget.closest('.vb-item')
            finish(endKey.current === 'Escape' ? '' : e.currentTarget.value.trim(), target)
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== 'Escape') return
            e.stopPropagation()
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            e.preventDefault()
            endKey.current = e.key
            e.currentTarget.blur()
          }}
        />
      </span>
    </span>
  )
}

export default function VersionBar({
  tabs,
  activeId,
  busy,
  onSelect,
  onAction,
  onRename,
  onReorder,
  onHistory,
  onAdd,
}) {
  const strip = useRef(null)
  const list = useRef(null)
  const focusItem = useRef(null)
  const allowClick = useRef(false)
  const [overflow, setOverflow] = useState(false)
  const [menu, setMenu] = useState(null)
  const [editingId, setEditingId] = useState(null)
  const close = React.useCallback(() => setMenu(null), [])
  const empty = !tabs.length && activeId === 0
  const sortable = tabs.length > 1 && !busy
  // The shared drag handler matches string data attributes. Keep the original
  // numeric IDs (including 0) when committing the complete tab order.
  function move(id, to, keyboardTarget = null) {
    const from = tabs.findIndex((tab) => tab.id === id)
    if (!sortable || from < 0 || to < 0 || to >= tabs.length || from === to) return
    focusItem.current = keyboardTarget?.parentElement
    const ids = tabs.map((tab) => tab.id)
    ids.splice(from, 1)
    ids.splice(to, 0, id)
    onReorder(ids)
  }
  const drag = useOrderDrag(
    tabs.map(({ id, name }) => ({ id: String(id), name })),
    (id, to) => move(Number(id), to),
    true,
  )
  const viewport = drag.container
  const chosen = menu && tabs.find((v) => v.id === menu.id)
  useLayoutEffect(() => {
    const button = focusItem.current?.querySelector('[role=tab]')
    if (busy || !button) return
    focusItem.current = null
    button.focus({ preventScroll: true })
    button.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [busy, tabs, editingId])
  // Capture can deliver a click even if the pointer went straight up off the
  // strip, or Escape cancelled the gesture before it crossed the drag threshold.
  function checkRelease(e) {
    const button = e.currentTarget
    allowClick.current =
      button.hasPointerCapture(e.pointerId) &&
      button.contains(document.elementFromPoint(e.clientX, e.clientY))
  }
  function revealTab() {
    const target =
      list.current.querySelector('.vb-editing')?.parentElement || list.current.querySelector('.vb-active')
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  useLayoutEffect(() => {
    const area = viewport.current
    const measure = () => {
      setOverflow(list.current.offsetWidth > strip.current.clientWidth)
      revealTab()
    }
    const observer = new ResizeObserver(measure)
    observer.observe(strip.current)
    observer.observe(list.current)
    const wheel = (e) => {
      if (
        e.ctrlKey ||
        e.metaKey ||
        !e.deltaY ||
        Math.abs(e.deltaX) >= Math.abs(e.deltaY) ||
        area.scrollWidth <= area.clientWidth
      )
        return
      e.preventDefault()
      area.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? area.clientWidth : 1)
    }
    area.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      area.removeEventListener('wheel', wheel)
    }
  }, [])
  useLayoutEffect(() => {
    close()
    revealTab()
  }, [activeId, tabs.length, overflow, close])

  function open(e, entry) {
    e.preventDefault()
    if (e.type === 'click' && menu?.id === entry.id) return close()
    if (!busy)
      setMenu({
        id: entry.id,
        anchor: e.target.closest('.vb-item'),
        x: e.type === 'contextmenu' && e.clientX ? e.clientX : null,
      })
  }
  function navigate(e, entry, i) {
    if (e.key === 'F2') {
      e.preventDefault()
      setEditingId(entry.id)
      return
    }
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault()
      move(entry.id, i + (e.key === 'ArrowLeft' ? -1 : 1), e.currentTarget)
      return
    }
    if (
      e.key === 'ContextMenu' ||
      (e.shiftKey && e.key === 'F10') ||
      e.key === 'ArrowDown' ||
      e.key === 'ArrowUp'
    ) {
      open(e, entry)
      return
    }
    const buttons = list.current.querySelectorAll('[role=tab]')
    const n = buttons.length
    const dest = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key]
    if (typeof dest !== 'number') return
    e.preventDefault()
    buttons[dest].focus({ preventScroll: true })
    buttons[dest].parentElement.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const scroll = (dir) =>
    viewport.current.scrollBy({ left: dir * viewport.current.clientWidth * 0.8, behavior: 'smooth' })
  return (
    <footer className="version-bar" aria-label="Version bar">
      <button
        type={empty ? 'submit' : 'button'}
        form={empty ? 'create-first-canvas' : undefined}
        className="vb-add"
        aria-label={empty ? 'New canvas' : 'Add version'}
        title="New blank canvas"
        disabled={busy}
        onClick={empty ? undefined : onAdd}
      >
        <Plus size={19} />
      </button>
      <div className="vb-strip" ref={strip}>
        {overflow && (
          <button
            type="button"
            aria-label="Scroll versions left"
            className="vb-scroll"
            onClick={() => scroll(-1)}
          >
            <ChevronLeft size={15} />
          </button>
        )}
        <div className="vb-viewport" ref={viewport} onScroll={close}>
          <div ref={list} role="tablist" aria-label="Project versions" className="vb-list">
            {tabs.map((entry, i) => {
              const { id, name, starred } = entry
              const selected = id === activeId
              return (
                <div
                  key={id}
                  role="presentation"
                  className={'vb-item' + (selected ? ' vb-active' : '')}
                  onContextMenu={(e) => open(e, entry)}
                >
                  {id === editingId ? (
                    <TabNameEditor
                      entry={entry}
                      finish={async (name, target) => {
                        // Keep the edited width until storage catches up. Flashing the
                        // old name here can shift a neighboring tab out from under a click.
                        if (name && name !== entry.name) await onRename(entry, name)
                        focusItem.current = target
                        setEditingId((current) => (current === id ? null : current))
                      }}
                    />
                  ) : (
                    <button
                      className="vb-tab"
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      aria-label={name}
                      aria-haspopup="menu"
                      aria-keyshortcuts={sortable ? 'F2 Alt+ArrowLeft Alt+ArrowRight' : 'F2'}
                      tabIndex={selected ? 0 : -1}
                      title={name}
                      aria-disabled={busy}
                      {...(sortable && drag.bind(String(id)))}
                      onPointerUpCapture={sortable ? checkRelease : undefined}
                      onKeyDown={(e) => navigate(e, entry, i)}
                      onClick={(e) => {
                        if (e.detail && sortable && !allowClick.current) return
                        // A switch may still be reading the canvas on the second click.
                        if (e.detail === 2) setEditingId(id)
                        else if (!busy) onSelect(id)
                      }}
                    >
                      {starred && <Star size={13} fill="currentColor" />}
                      <span className="truncate">{name}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="vb-more"
                    aria-haspopup="menu"
                    aria-expanded={menu?.id === id}
                    aria-label={'Manage version ' + name}
                    title="Manage version"
                    tabIndex={-1}
                    disabled={busy}
                    onClick={(e) => open(e, entry)}
                  >
                    <ChevronDown size={14} />
                  </button>
                </div>
              )
            })}
          </div>
        </div>
        {overflow && (
          <button
            type="button"
            aria-label="Scroll versions right"
            className="vb-scroll"
            onClick={() => scroll(1)}
          >
            <ChevronRight size={15} />
          </button>
        )}
      </div>
      <button
        className="vb-history"
        type="button"
        aria-label="Version history"
        title="Version history"
        disabled={busy}
        onClick={() => onHistory()}
      >
        <History size={16} />
        <span>Version history</span>
      </button>
      {chosen && !busy && (
        <TabMenu
          entry={chosen}
          anchor={menu.anchor}
          x={menu.x}
          active={chosen.id === activeId}
          close={close}
          action={(type, entry) => (type === 'rename' ? setEditingId(entry.id) : onAction(type, entry))}
        />
      )}
    </footer>
  )
}
