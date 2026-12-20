import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { moveState } from './order'
import { movePriority, transitionPriorities } from './priorities'

// States share one list, each state's P rows have their own parent, and
// all connected G rows share another. Unconnected boxes have no priority.
function group(handle, kind) {
  const selector = kind === 'state' ? '.td-state[data-state-id]' : '.td-transition[data-edge-id]'
  const row = handle.closest(selector)
  const rows = [...row.parentElement.children].filter((item) => item.matches(selector))
  return { handle, kind, selector, row, rows, from: rows.indexOf(row) }
}

function stop(drag) {
  if (!drag) return
  cancelAnimationFrame(drag.frame)
  drag.preview?.remove()
  delete drag.row.dataset.dragging
  if (drag.target) delete drag.target.dataset.drop
  if (drag.handle.hasPointerCapture(drag.pointer)) drag.handle.releasePointerCapture(drag.pointer)
}

function track(drag) {
  const { x, y, scroll, preview, row, selector } = drag
  const rect = scroll.getBoundingClientRect()
  const inside = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
  // Hit-test the full section, not just the grip. One row may contain a
  // paragraph or many outgoing conditions and the next just one line.
  const hit = inside ? document.elementFromPoint(x, y)?.closest(selector) : null
  const target = hit && hit !== row && hit.parentElement === row.parentElement ? hit : null
  if (target !== drag.target) {
    if (drag.target) delete drag.target.dataset.drop
    drag.target = target
    if (target) target.dataset.drop = drag.rows.indexOf(target) < drag.from ? 'before' : 'after'
  }
  preview.style.left = Math.max(5, Math.min(innerWidth - drag.width - 5, x + 13)) + 'px'
  preview.style.top = Math.max(5, Math.min(innerHeight - drag.height - 5, y + 14)) + 'px'
  const margin = Math.min(36, rect.height / 4)
  const speed = y < rect.top + margin ? y - rect.top - margin : Math.max(0, y - rect.bottom + margin)
  cancelAnimationFrame(drag.frame)
  if (!inside || !speed) return
  drag.frame = requestAnimationFrame(() => {
    const before = scroll.scrollTop
    scroll.scrollTop += speed / 2
    if (before !== scroll.scrollTop) track(drag)
  })
}

export function useTableOrder(doc, commit) {
  const active = useRef(null)
  const pendingFocus = useRef(null)
  const [announcement, setAnnouncement] = useState('')
  function cancel() {
    const drag = active.current
    active.current = null
    stop(drag)
  }
  useEffect(() => {
    const key = (e) => {
      if (e.key !== 'Escape' || !active.current) return
      e.stopPropagation()
      e.preventDefault()
      cancel()
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', cancel)
    return () => {
      cancel()
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', cancel)
    }
  }, [])

  // React can temporarily detach a moved button. Preserve keyboard undo
  // without scrolling the page away from the pointer's drop location.
  useLayoutEffect(() => {
    if (active.current && !active.current.handle.isConnected) cancel()
    if (!pendingFocus.current) return
    const { handle, dialog, keyboard } = pendingFocus.current
    pendingFocus.current = null
    const target = handle.isConnected ? handle : dialog
    target.focus({ preventScroll: true })
    if (keyboard && target === handle) handle.scrollIntoView({ block: 'nearest' })
  }, [doc])

  function move({ kind, id, rows, from, handle }, to, keyboard = false) {
    if (to < 0 || from === to || to >= rows.length || rows.some((r) => !r.isConnected)) return
    const visible = new Set(rows.map((row) => (kind === 'state' ? row.dataset.stateId : row.dataset.edgeId)))
    let next
    if (kind === 'state') {
      next = moveState(doc, id, to, visible)
      if (next === doc) return
      const position = next.states.findIndex((s) => s.id === id)
      setAnnouncement('Moved ' + next.states[position].name + ' to position ' + (position + 1))
    } else {
      // Resolve siblings at drop time, so an edit committed while taking
      // the handle stays attached to its edge and hidden slots stay put.
      const entries = transitionPriorities(doc)
      const source = entries.get(id)
      if (!source) return
      const siblings = source.siblings.filter((e) => visible.has(e.id))
      if (siblings.length !== rows.length || siblings[from]?.id !== id) return
      const priority = entries.get(siblings[to].id)
      setAnnouncement('Moved ' + source.label + ' to ' + priority.label)
      next = movePriority(doc, { siblings, rank: from + 1 }, to + 1)
    }
    pendingFocus.current = { handle, dialog: handle.closest('dialog'), keyboard }
    commit(next)
  }
  function down(e, kind, id) {
    if (!e.isPrimary || e.button !== 0) return
    cancel()
    const handle = e.currentTarget
    const list = group(handle, kind)
    if (list.rows.length < 2) return
    e.preventDefault()
    handle.setPointerCapture(e.pointerId)
    active.current = {
      ...list,
      id,
      pointer: e.pointerId,
      startY: e.clientY,
      scroll: handle.closest('.td-page'),
    }
  }
  function motion(e) {
    const drag = active.current
    if (!drag || e.pointerId !== drag.pointer) return
    drag.x = e.clientX
    drag.y = e.clientY
    if (!drag.preview) {
      if (Math.abs(drag.y - drag.startY) < 5) return
      drag.handle.focus({ preventScroll: true })
      const preview = document.createElement('span')
      preview.className = 'order-preview'
      preview.setAttribute('aria-hidden', 'true')
      const fields =
        drag.kind === 'state'
          ? ['[data-field=code]', '[data-field=name]']
          : ['th[scope=row]', '.td-condition [data-field]']
      preview.textContent = fields
        .map((s) => drag.row.querySelector(s)?.textContent)
        .filter(Boolean)
        .join(' · ')
      drag.handle.closest('dialog').appendChild(preview)
      drag.preview = preview
      drag.height = preview.offsetHeight
      drag.width = preview.offsetWidth
      drag.row.dataset.dragging = 'true'
    }
    track(drag)
  }
  function up(e) {
    const drag = active.current
    if (!drag || e.pointerId !== drag.pointer) return
    if (drag.preview) motion(e)
    else drag.handle.focus({ preventScroll: true })
    cancel()
    if (drag.target) move(drag, drag.rows.indexOf(drag.target))
  }
  function bind(kind, id) {
    return {
      'data-order-id': id,
      'aria-keyshortcuts': 'Alt+ArrowUp Alt+ArrowDown',
      onPointerDown: (e) => down(e, kind, id),
      onPointerMove: motion,
      onPointerUp: up,
      onPointerCancel: cancel,
      onLostPointerCapture: (e) => {
        if (active.current?.pointer === e.pointerId) cancel()
      },
      onKeyDown: (e) => {
        if (!e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
        e.preventDefault()
        cancel()
        const list = group(e.currentTarget, kind)
        move({ ...list, id }, list.from + (e.key === 'ArrowUp' ? -1 : 1), true)
      },
    }
  }
  return { bind, announcement }
}
