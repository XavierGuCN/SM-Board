import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FileText, Plus } from 'lucide-react'
import { clamp } from './model.js'
import './canvas-comments.css'

// Keep the affordances screen-sized, entirely outside the exported diagram
// and independent of node dimensions, automatic routing and hit testing.
function commentPins(doc, graph, view, hovered, width, height, readOnly) {
  const { z } = view
  const outside = new Set(graph.nodes.map((n) => n.noteFor))
  const hidden = new Set(doc.hiddenNotes)
  const pins = []
  function add(item, kind, point, w, h) {
    const key = kind + ':' + item.id
    const saved = !!item.note?.trim()
    if (!saved && (readOnly || key !== hovered)) return
    const x = view.x + point.x * z,
      y = view.y + point.y * z
    const left = x - (w * z) / 2,
      right = 2 * x - left
    const top = y - (h * z) / 2,
      bottom = 2 * y - top
    if (right < -24 || left > width + 24 || bottom < -24 || top > height + 24) return
    // Leave the middle of each side clear for ports and quick-add arrows.
    const corner = Math.min(top + 2, y - 24)
    const candidates =
      kind === 'state'
        ? [
            [right + 14, corner],
            [left - 14, corner],
            [right - 12, top - 14],
            [left + 12, top - 14],
          ]
        : [
            [right + 15, y],
            [left - 15, y],
            [x, top - 15],
            [x, bottom + 15],
            [right + 10, top - 12],
          ]
    pins.push({ key, kind, item, saved, left, right, top, bottom, candidates })
  }
  for (const n of graph.nodes) {
    if (n.kind !== 'text' && !outside.has(n.id) && !hidden.has(n.id)) add(n, 'state', n, n.w, n.h)
  }
  for (const e of graph.edges) add(e, 'edge', e.mid, e.labelWidth, e.labelWidth ? e.labelHeight : 0)
  if (!pins.length) return pins

  const blocked = [...graph.nodes, ...graph.badges]
  for (const edge of graph.edges) {
    if (edge.labelWidth) blocked.push({ ...edge.mid, w: edge.labelWidth, h: edge.labelHeight })
    for (const seg of edge.segments) {
      blocked.push({
        x: seg.x,
        y: seg.y,
        w: seg.axis === 'h' ? seg.length : 0,
        h: seg.axis === 'v' ? seg.length : 0,
      })
    }
  }
  for (const j of graph.junctions) blocked.push({ ...j, w: 14, h: 14 })
  // A temporary + should never move an existing comment icon.
  pins.sort((a, b) => Number(b.saved) - Number(a.saved))
  for (const pin of pins) {
    const visible = pin.candidates.filter(([x, y]) => x > 10 && x < width - 10 && y > 10 && y < height - 10)
    const free = visible.find(
      ([x, y]) =>
        !blocked.some(
          (r) =>
            Math.abs(view.x + r.x * z - x) < (r.w * z) / 2 + 11 &&
            Math.abs(view.y + r.y * z - y) < (r.h * z) / 2 + 11,
        ),
    )
    const [x, y] = free ?? visible[0] ?? pin.candidates[0]
    Object.assign(pin, { x, y })
    blocked.push({ x: (x - view.x) / z, y: (y - view.y) / z, w: 20 / z, h: 20 / z })
  }
  return pins
}

function Preview({ pin, children }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const box = ref.current
    const { clientWidth: w, clientHeight: h } = box.parentElement
    box.style.maxHeight = ''
    const { offsetWidth: width, offsetHeight: height } = box
    const right = Math.max(pin.right + 6, pin.x + 15)
    const left = Math.min(pin.left - 6, pin.x - 15) - width
    const below = Math.max(pin.bottom + 6, pin.y + 15)
    const above = Math.min(pin.top - 6, pin.y - 15) - height
    let x = pin.x - width / 2,
      y = pin.y - height / 2
    if (right + width < w - 8) x = right
    else if (left >= 8) x = left
    else if (below + height <= h - 8) y = below
    else if (above >= 72) y = above
    else {
      // Even a long note on a narrow screen must leave its edit button reachable.
      const down = h - pin.y > pin.y - 64
      const available = down ? h - pin.y - 23 : pin.y - 87
      box.style.maxHeight = Math.max(38, available) + 'px'
      y = down ? pin.y + 15 : pin.y - box.offsetHeight - 15
    }
    box.style.left = clamp(x, 8, w - width - 8) + 'px'
    const last = h - box.offsetHeight - 8
    box.style.top = clamp(y, Math.min(72, last), last) + 'px'
  }, [pin, children])
  return (
    <div
      className={pin.key ? 'comment-preview' : 'comment-preview clock-preview'}
      role="tooltip"
      data-comment-key={pin.key}
      ref={ref}
    >
      {children}
    </div>
  )
}

export default function CanvasComments({ doc, graph, view, enabled, onEdit, renderNote, readOnly = false }) {
  const layer = useRef(null)
  const [hovered, setHovered] = useState(null)
  const [preview, setPreview] = useState(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const visible = enabled && doc.showNotes
  useLayoutEffect(() => {
    const el = layer.current
    const { clientWidth: w, clientHeight: h } = el
    setSize((previous) => (previous.w === w && previous.h === h ? previous : { w, h }))
  }, [view])
  const pins = useMemo(
    () => (visible ? commentPins(doc, graph, view, hovered, size.w, size.h, readOnly) : []),
    [visible, doc, graph, view, hovered, size, readOnly],
  )
  const active = pins.find((pin) => pin.key === hovered && pin.saved)
  // Confirmation is independent of note visibility. Give its tooltip priority
  // while the pointer is on the mark, even if the edge also has a note.
  const clock =
    enabled &&
    hovered?.startsWith('clock:') &&
    graph.edges.find((e) => e.clockWidth && 'clock:' + e.id === hovered)
  const x = clock && view.x + clock.mid.x * view.z
  const y = clock && view.y + clock.mid.y * view.z

  useEffect(() => {
    setPreview(null)
    if (!active) return
    const timer = setTimeout(() => setPreview(active.key), 500)
    return () => clearTimeout(timer)
  }, [active])

  useEffect(() => {
    setHovered(null)
    if (!enabled) return
    const workspace = layer.current.parentElement
    // Give the pointer time to cross the narrow gap. An invisible bridge
    // would steal clicks from the connection points and line handles.
    let leave
    function clear(e) {
      if (e?.pointerType === 'touch') return
      clearTimeout(leave)
      leave = null
      setHovered(null)
    }
    function move(e) {
      if (e.type === 'pointermove' && (e.buttons || e.pointerType === 'touch')) return
      const trigger = e.target.closest('[data-comment-key]')
      if (e.type === 'pointerdown' && !trigger && e.pointerType !== 'touch') return clear()
      const clock = e.target.closest('[data-clock-edge]')?.dataset.clockEdge
      if (clock) {
        clearTimeout(leave)
        leave = null
        setHovered('clock:' + clock)
        return
      }
      if (!visible) return clear()
      const state = e.target.closest('.node')?.dataset.state
      const edge = e.target.closest('.edge')
      let key = trigger?.dataset.commentKey
      if (state) key = 'state:' + state
      else if (edge && (e.target.closest('.edge-label') || !edge.querySelector('.edge-label'))) {
        key = 'edge:' + edge.dataset.edge
      }
      if (key) {
        clearTimeout(leave)
        leave = null
        setHovered(key)
      } else if (!leave) leave = setTimeout(clear, 160)
    }
    function focus(e) {
      if (!e.target.closest('[data-clock-edge]')) return
      if (e.type === 'focusin') move(e)
      else clear()
    }
    workspace.addEventListener('focusin', focus)
    workspace.addEventListener('focusout', focus)
    workspace.addEventListener('pointermove', move)
    workspace.addEventListener('pointerdown', move)
    workspace.addEventListener('pointerleave', clear)
    window.addEventListener('blur', clear)
    return () => {
      clearTimeout(leave)
      workspace.removeEventListener('focusin', focus)
      workspace.removeEventListener('focusout', focus)
      workspace.removeEventListener('pointermove', move)
      workspace.removeEventListener('pointerdown', move)
      workspace.removeEventListener('pointerleave', clear)
      window.removeEventListener('blur', clear)
    }
  }, [enabled, visible, view])

  return (
    <div className="canvas-comments" ref={layer}>
      {pins.map(({ key, kind, item, saved, x, y }) => (
        <button
          key={key}
          type="button"
          className={'comment-pin' + (saved ? ' saved' : '')}
          style={{ left: x, top: y }}
          data-comment-state={kind === 'state' ? item.id : undefined}
          data-comment-edge={kind === 'edge' ? item.id : undefined}
          data-comment-key={key}
          aria-label={
            (readOnly ? 'View ' : saved ? 'Edit ' : 'Add ') +
            (kind === 'state' ? 'state' : 'transition') +
            ' note'
          }
          onFocus={() => setHovered(key)}
          onBlur={() => setHovered((current) => (current === key ? null : current))}
          onClick={() => {
            setHovered(null)
            onEdit({ kind, id: item.id, field: 'note' }, { x, y })
          }}
        >
          {saved ? <FileText size={13} /> : <Plus size={13} />}
        </button>
      ))}
      {active && preview === active.key && (
        <Preview pin={active}>{renderNote?.(active.item) ?? active.item.note}</Preview>
      )}
      {clock && (
        <Preview
          pin={{
            x,
            y,
            left: x - (clock.labelWidth * view.z) / 2,
            right: x + (clock.labelWidth * view.z) / 2,
            top: y - (clock.labelHeight * view.z) / 2,
            bottom: y + (clock.labelHeight * view.z) / 2,
          }}
        >
          Condition unchanged. The default is One Clock.
          <small>double click to confirm the “One Clock” Condition.</small>
        </Preview>
      )}
    </div>
  )
}
