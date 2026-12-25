import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { calculateView, MiniMap, ZoomBar } from './Canvas'
import { Drawing } from './Graph'
import { LayoutGuides } from './LayoutGuides'
import CanvasComments from './CanvasComments'
import { renderNote } from './InlineEditor'
import { clamp } from './model'

// Panning only changes the parent transform, even on a large diagram.
const Diagram = React.memo(Drawing)

function inspect(target, graph) {
  const hit = target.closest(
    '[data-global-condition],[data-state],[data-edge],[data-junction],[data-text],[data-group]',
  )?.dataset
  if (!hit) return null
  if (hit.globalCondition) return { kind: 'text', id: hit.globalCondition, locate: true }
  if (hit.group) {
    const frame = graph.groups.find((g) => g.id === hit.group)
    return { kind: 'multi', ids: frame.ids, frameId: frame.id }
  }
  for (const kind of ['state', 'edge', 'junction', 'text']) if (hit[kind]) return { kind, id: hit[kind] }
  return null
}

function touchPosition(pointers) {
  const [a, b] = pointers.values()
  return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.hypot(a.x - b.x, a.y - b.y) } : a
}

// Pan and pinch both preserve the world point under the gesture's center.
function transform(view, z, from, to = from) {
  const ratio = z / view.z
  return { x: to.x - (from.x - view.x) * ratio, y: to.y - (from.y - view.y) * ratio, z }
}

export default function ViewerCanvas({ doc, graph, showFlow, panel, select, modal, children }) {
  const host = useRef(null)
  const fitted = useRef(true)
  const pointers = useRef(new Map()).current
  const tap = useRef(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState({ x: 0, y: 0, z: 1 })
  const [full, setFull] = useState(!!document.fullscreenElement)
  const selection = panel?.kind === 'display' || panel?.kind === 'search' ? panel.selection : panel
  const bounds = graph.bounds
  const fittedView = () => calculateView(bounds, size, false, true)
  const limit = (z) => clamp(z, Math.min(0.045, fittedView().z), 4)
  function move(newView) {
    fitted.current = false
    setView(newView)
  }
  function fit() {
    fitted.current = true
    setView(fittedView())
  }
  function zoomTo(z, origin = { x: size.w / 2, y: size.h / 2 }) {
    move((previous) => transform(previous, limit(z), origin))
  }
  useLayoutEffect(() => {
    const el = host.current
    const resize = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    const observer = new ResizeObserver(resize)
    resize()
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!size.w || !size.h) return
    if (fitted.current) fit()
  }, [size, graph])
  useLayoutEffect(() => {
    if (!selection || (!selection.locate && fitted.current)) return
    const edge = selection.kind === 'edge' && graph.edges.find((e) => e.id === selection.id)
    const point = edge ? edge.mid : graph.nodes.find((n) => n.id === selection.id)
    if (!point) return
    const { clientWidth: w, clientHeight: h } = host.current
    const x = view.x + point.x * view.z
    const y = view.y + point.y * view.z
    // Opening the inspector can hide the item just tapped on a panned canvas.
    // Leave the view alone unless the item was obscured or a link was followed.
    if (!selection.locate && x > 0 && x < w && y > 0 && y < h) return
    const z = selection.locate
      ? Math.min(Math.max(view.z, 1.1), Math.max(1, w - 36) / (edge?.labelWidth || point.w || 250))
      : view.z
    move({ x: w / 2 - point.x * z, y: h / 2 - point.y * z, z })
  }, [selection])

  useEffect(() => {
    const el = host.current
    function wheel(e) {
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size.h : 1
      if (e.ctrlKey || e.metaKey) {
        const { left, top } = el.getBoundingClientRect()
        const pivot = { x: e.clientX - left, y: e.clientY - top }
        move((v) => transform(v, limit(v.z * Math.exp(-e.deltaY * unit * 0.003)), pivot))
      } else {
        move((v) => ({
          ...v,
          x: v.x - (e.deltaX + (e.shiftKey ? e.deltaY : 0)) * unit,
          y: v.y - (e.shiftKey ? 0 : e.deltaY) * unit,
        }))
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [size, graph])

  useEffect(() => {
    const changed = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])
  function fullscreen() {
    const operation = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen()
    operation.catch(() => setFull(!!document.fullscreenElement))
  }
  useEffect(() => {
    function key(e) {
      if (modal || e.defaultPrevented || e.isComposing) return
      if (e.key === 'Escape') return select(null)
      if (e.target.closest('input,textarea,[contenteditable]')) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        return select({ kind: 'search' })
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key.toLowerCase() === 'f') fit()
      else if (e.key === '+' || e.key === '=') zoomTo(view.z + 0.1)
      else if (e.key === '-') zoomTo(view.z - 0.1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [modal, size, view, graph])

  function local(e) {
    const r = host.current.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  function begin(e) {
    if (e.button !== 0 && e.button !== 1) return
    host.current.setPointerCapture(e.pointerId)
    const p = local(e)
    pointers.set(e.pointerId, p)
    tap.current = pointers.size === 1 && e.button === 0 ? { ...p, target: inspect(e.target, graph) } : null
  }
  function drag(e) {
    if (!pointers.has(e.pointerId)) return
    const p = local(e)
    if (tap.current && Math.hypot(p.x - tap.current.x, p.y - tap.current.y) < 4) return
    tap.current = null
    const before = touchPosition(pointers)
    pointers.set(e.pointerId, p)
    const after = touchPosition(pointers)
    move((v) => transform(v, before.span ? limit((v.z * after.span) / before.span) : v.z, before, after))
  }
  function end(e) {
    if (!pointers.delete(e.pointerId)) return
    if (e.type === 'pointerup' && tap.current) select(tap.current.target)
    tap.current = null
  }
  // Thin the dotted grid as we zoom out, including fit scales below 5%.
  const grid = 22 * view.z * 2 ** Math.max(0, Math.ceil(Math.log2(0.65 / view.z)))
  const outside =
    bounds.left * view.z + view.x < 0 ||
    bounds.right * view.z + view.x > size.w ||
    bounds.top * view.z + view.y < 0 ||
    bounds.bottom * view.z + view.y > size.h
  return (
    <main className="workspace">
      <div
        ref={host}
        className="canvas"
        style={{
          backgroundSize: grid + 'px ' + grid + 'px',
          backgroundPosition: view.x + 'px ' + view.y + 'px',
        }}
        onPointerDown={begin}
        onPointerMove={drag}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-global-condition]')) {
            e.preventDefault()
            select(inspect(e.target, graph))
          }
        }}
      >
        <svg
          className={view.z < 0.25 ? 'drawing overview' : 'drawing'}
          style={view.z < 0.25 ? { '--overview-line': 0.38 / view.z + 'px' } : undefined}
          width="100%"
          height="100%"
          aria-label="State machine canvas"
        >
          <g transform={`translate(${view.x} ${view.y}) scale(${view.z})`}>
            <LayoutGuides
              graph={graph}
              selection={selection}
              showBlocks={doc.showBlocks !== false}
              zoom={view.z}
            />
            <Diagram graph={graph} selection={selection} zoom={view.z} showFlow={showFlow} readOnly />
          </g>
        </svg>
      </div>
      <CanvasComments {...{ doc, graph, view, renderNote }} enabled readOnly onEdit={select} />
      {children}
      <div className="bottom-left">
        <ZoomBar {...{ view, zoomTo, fit, full, fullscreen }} />
      </div>
      {outside && graph.nodes.length > 0 && <MiniMap {...{ graph, view, size, move }} />}
    </main>
  )
}
