import { useRef, useEffect } from 'react'
import { numberByPosition } from './numbering.js'

// Reorder descriptors only. Output values, visibility overrides and transitions
// are all keyed by ID and remain attached to the same state and signal.
function reordered(list, id, index) {
  const from = list.findIndex((item) => item.id === id)
  if (from < 0 || from === index || !Number.isInteger(index) || index < 0 || index >= list.length) return list
  const result = list.slice()
  result.splice(index, 0, ...result.splice(from, 1))
  return result
}

// Search only changes which slots participate. Reorder the current records
// in those slots before numbering the full list, including hidden states.
function reorderedVisible(list, id, index, ids) {
  if (!ids) return reordered(list, id, index)
  const visible = list.filter((item) => ids.has(item.id))
  const next = reordered(visible, id, index)
  if (next === visible) return list
  let i = 0
  return list.map((item) => (ids.has(item.id) ? next[i++] : item))
}

function movedStates(list, id, index, visibleIds) {
  const states = reorderedVisible(list, id, index, visibleIds)
  return states === list ? list : numberByPosition(states)
}

export function moveState(doc, id, index, visibleIds) {
  const states = movedStates(doc.states, id, index, visibleIds)
  return states === doc.states ? doc : { ...doc, states, useStateOrder: true }
}

export function moveSignal(doc, id, index) {
  const signals = reordered(doc.signals, id, index)
  return signals === doc.signals ? doc : { ...doc, signals }
}

// A filter changes which slots participate, not the positions of hidden signals.
// Take descriptors from the current draft so a reorder never undoes a recent edit.
export function moveVisibleSignal(doc, visibleSignals, id, index) {
  if (visibleSignals === doc.signals) return moveSignal(doc, id, index)
  const ids = new Set(visibleSignals.map((s) => s.id))
  const signals = reorderedVisible(doc.signals, id, index, ids)
  return signals === doc.signals ? doc : { ...doc, signals }
}

export function moveWithKeys(e, doc, id, move, horizontal = false) {
  moveItemWithKeys(e, doc.states, id, move, horizontal)
}

function moveItemWithKeys(e, list, id, move, horizontal) {
  const back = horizontal ? 'ArrowLeft' : 'ArrowUp'
  const forward = horizontal ? 'ArrowRight' : 'ArrowDown'
  if (!e.altKey || (e.key !== back && e.key !== forward)) return
  e.preventDefault()
  const button = e.currentTarget
  const from = list.findIndex((s) => s.id === id)
  const to = from + (e.key === back ? -1 : 1)
  if (from < 0 || to < 0 || to >= list.length) return
  move(id, to)
  requestAnimationFrame(() => {
    if (!button.isConnected) return
    button.focus({ preventScroll: true })
    const scroll = button.closest('.sm-scroll')
    if (!scroll) return button.scrollIntoView({ block: 'nearest' })
    // Exclude the pinned row and column, which scrollIntoView considers visible.
    const corner = scroll.querySelector('thead th').getBoundingClientRect()
    const bounds = scroll.getBoundingClientRect()
    const cell = button.closest('th').getBoundingClientRect()
    if (horizontal) {
      const right = bounds.left + scroll.clientLeft + scroll.clientWidth
      if (cell.left < corner.right) scroll.scrollLeft += cell.left - corner.right
      else if (cell.right > right) scroll.scrollLeft += cell.right - right
    } else {
      const bottom = bounds.top + scroll.clientTop + scroll.clientHeight
      if (cell.top < corner.bottom) scroll.scrollTop += cell.top - corner.bottom
      else if (cell.bottom > bottom) scroll.scrollTop += cell.bottom - bottom
    }
  })
}

export function useSignalOrder(doc, move, horizontal = false, signals = doc.signals) {
  const drag = useOrderDrag(signals, move, horizontal)
  const sortable = signals.length > 1
  function bind(id) {
    if (!sortable) return {}
    return {
      ...drag.bind(id),
      'aria-keyshortcuts': horizontal ? 'Alt+ArrowLeft Alt+ArrowRight' : 'Alt+ArrowUp Alt+ArrowDown',
      onKeyDown: (e) => moveItemWithKeys(e, signals, id, move, horizontal),
    }
  }
  return { container: drag.container, bind, sortable }
}

// Keep the drag preview separate from project data. A drop commits exactly
// once, and leaving the list or pressing Escape discards the preview.
export function useOrderDrag(records, move, horizontal = false) {
  const container = useRef(null),
    active = useRef(null),
    ignoreClick = useRef(false)
  function cancel() {
    const g = active.current
    if (!g) return
    active.current = null
    cancelAnimationFrame(g.frame)
    g.preview?.remove()
    delete g.el.dataset.dragging
    if (g.indicator) delete g.indicator.dataset.drop
    if (g.el.hasPointerCapture(g.pointer)) g.el.releasePointerCapture(g.pointer)
  }
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape' && active.current) {
        e.preventDefault()
        e.stopPropagation()
        cancel()
      }
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', cancel)
    return () => {
      cancel()
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', cancel)
    }
  }, [])
  function mark(g) {
    const box = g.scroll.getBoundingClientRect()
    const pos = horizontal ? g.x : g.y
    const inside =
      g.x >= box.left - 18 && g.x <= box.right + 18 && g.y >= box.top - 18 && g.y <= box.bottom + 18
    const targets = g.items
    let index = g.from
    if (inside) {
      // At the centre of a neighbouring row, move into its old position.
      for (let i = 0; i < targets.length; i++) {
        if (i === g.from) continue
        const r = targets[i].getBoundingClientRect()
        const middle = horizontal ? r.left + r.width / 2 : r.top + r.height / 2
        if (i < g.from && pos <= middle + 5) {
          index = i
          break
        }
        if (i > g.from && pos >= middle - 5) index = i
      }
    }
    if (index !== g.index) {
      if (g.item.code) {
        const code = movedStates(records, g.id, index)[index].code
        const label = code === g.item.code ? code : g.item.code + ' → ' + code
        g.preview.textContent = label + ' · ' + g.item.name
        g.w = g.preview.offsetWidth
      }
      if (g.indicator) delete g.indicator.dataset.drop
      g.index = index
      g.indicator = index === g.from ? null : targets[index]
      if (g.indicator) g.indicator.dataset.drop = index < g.from ? 'before' : 'after'
    }
    // Keep the state list and its insertion line visible during the drag.
    const beside = g.item.code && g.scroll.classList.contains('scroll-area') && box.left > g.w + 16
    const x = beside ? box.left - g.w - 8 : g.x + 13
    const y = beside ? g.y - g.h / 2 : g.y + 14
    g.preview.style.left = Math.max(5, Math.min(innerWidth - g.w - 5, x)) + 'px'
    g.preview.style.top = Math.max(5, Math.min(innerHeight - g.h - 5, y)) + 'px'
    const corner = g.scroll.querySelector('thead th:first-child')?.getBoundingClientRect()
    const first = horizontal ? (corner?.right ?? box.left) : (corner?.bottom ?? box.top)
    const last = horizontal ? box.right : box.bottom
    const pad = Math.min(36, (last - first) / 4)
    g.velocity = !inside
      ? 0
      : pos < first + pad
        ? -Math.min(14, (first + pad - pos) / 2)
        : pos > last - pad
          ? Math.min(14, (pos - last + pad) / 2)
          : 0
  }
  function autoScroll(g) {
    if (active.current !== g) return
    const prop = horizontal ? 'scrollLeft' : 'scrollTop'
    const previous = g.scroll[prop]
    if (g.velocity) {
      g.scroll[prop] += g.velocity
      if (g.scroll[prop] !== previous) mark(g)
    }
    g.frame = requestAnimationFrame(() => autoScroll(g))
  }
  function down(e, id) {
    if (!e.isPrimary || e.button !== 0 || !container.current) return
    ignoreClick.current = false
    cancel()
    const el = e.currentTarget
    const items = [...container.current.querySelectorAll('[data-order-id]')]
    const from = items.indexOf(el)
    if (from < 0 || items.length < 2) return
    el.setPointerCapture(e.pointerId)
    active.current = {
      id,
      el,
      pointer: e.pointerId,
      from,
      index: from,
      items,
      startX: e.clientX,
      startY: e.clientY,
      scroll: container.current.closest('.scroll-area, .sm-scroll') || container.current,
    }
  }
  function motion(e) {
    const g = active.current
    if (!g || g.pointer !== e.pointerId) return
    g.x = e.clientX
    g.y = e.clientY
    if (!g.preview) {
      if (Math.abs(horizontal ? g.x - g.startX : g.y - g.startY) < 5) return
      ignoreClick.current = true
      const item = records.find((s) => s.id === g.id)
      g.el.dataset.dragging = 'true'
      const preview = document.createElement('span')
      preview.setAttribute('aria-hidden', 'true')
      preview.className = 'order-preview'
      preview.textContent = item.code ? item.code + '  ·  ' + item.name : item.name
      ;(g.el.closest('dialog') || document.body).appendChild(preview)
      g.preview = preview
      g.item = item
      g.w = preview.offsetWidth
      g.h = preview.offsetHeight
      g.frame = requestAnimationFrame(() => autoScroll(g))
    }
    mark(g)
  }
  function up(e) {
    const g = active.current
    if (!g || g.pointer !== e.pointerId) return
    if (g.preview) motion(e)
    const target = g.indicator?.dataset.orderId
    cancel()
    if (target)
      move(
        g.id,
        records.findIndex((s) => s.id === target),
      )
  }
  function bind(id) {
    return {
      'data-order-id': id,
      onPointerDown: (e) => down(e, id),
      onPointerMove: motion,
      onPointerUp: up,
      onPointerCancel: cancel,
      onLostPointerCapture: (e) => {
        if (active.current?.pointer === e.pointerId) cancel()
      },
      onClickCapture: (e) => {
        if (ignoreClick.current && e.detail) {
          e.preventDefault()
          e.stopPropagation()
        }
        ignoreClick.current = false
      },
    }
  }
  return { container, bind }
}
