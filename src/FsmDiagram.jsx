import React, { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Focus, Minus, Plus, Workflow } from 'lucide-react'
import { Drawing } from './Graph'
import { graphOf } from './geometry'
import { useGlobalBadges } from './DisplayPreferences'
import { clamp } from './model'
import './fsm-diagram.css'

const Diagram = memo(Drawing)

// Like version previews, keep marker and clip path IDs separate from the main
// canvas. The shadow tree inherits the board palette through CSS variables.
const drawingStyles = `
  svg { display: block; }
  .global-badge:focus:not(:focus-visible) { outline: none; }
  .node, .edge, .global-box, .global-badge, [data-junction] { cursor: pointer; }
  .junction-halo { display: none; }
  .node:hover > rect, .global-box:hover > .text-base, .edge:hover .edge-line,
  .edge.active .edge-line, .edge.active .edge-bg, #tip1 path,
  .node.active > rect, .global-box.active > rect, .junction.active .junction-dot,
  .junction-stem[stroke="var(--ink)"] { stroke: var(--trace); }
  .node.active > .node-base, .global-box.active > .text-base, .edge.active .edge-line {
    stroke-width: max(2.5px, var(--trace-width));
  }
  .edge.active .edge-bg { stroke-width: 1.5; fill: var(--trace-fill); }
  .output.active > .output-chip {
    stroke: var(--trace);
    stroke-width: max(1.5px, var(--trace-width));
    fill: var(--trace-fill);
  }
  .output.active > text, .output.active tspan { fill: var(--trace); }
  .edge.active text, .global-badge:hover text, #tip1 path, .junction.active :is(.junction-dot, .junction-arrow) {
    fill: var(--trace);
  }
`

function hit(target, graph) {
  const data = target.closest(
    '[data-global-edge],[data-state],[data-edge],[data-text],[data-junction]',
  )?.dataset
  if (!data) return null
  if (data.state) {
    const signalId = target.closest('[data-signal]')?.dataset.signal
    if (!signalId) return { kind: 'state', id: data.state }
    if (target.closest('[data-field="name"]')) return { kind: 'signal', id: signalId }
    return { kind: 'state', id: data.state, signalId }
  }
  if (data.text) return target.closest('.global-box') ? { kind: 'text', id: data.text } : null
  const id = data.globalEdge || data.edge || graph.junctions.find((j) => j.key === data.junction)?.edgeIds[0]
  return id ? { kind: 'edge', id } : null
}

function include(box, node) {
  if (!node) return box
  const left = Math.min(box.x - box.w / 2, node.left)
  const right = Math.max(box.x + box.w / 2, node.right)
  const top = Math.min(box.y - box.h / 2, node.top)
  const bottom = Math.max(box.y + box.h / 2, node.bottom)
  return { x: (left + right) / 2, y: (top + bottom) / 2, w: right - left, h: bottom - top }
}

function outputFrame(node, signalId, size) {
  if (!node || centered(node, size, 1).z >= 0.7) return node
  // Very tall states may contain hundreds of signals. Keep the output legible.
  const row = node.outputs?.find((s) => s.id === signalId)
  return row ? { x: node.x, y: node.top + row.y, w: node.w, h: row.chipHeight + 8 } : node
}

function frame(graph, selection, size) {
  if (!selection) return null
  const node = (id) => graph.nodes.find((n) => n.id === id)
  if (selection.kind === 'signal') {
    // Register declarations have no owner state. Locate a visible occurrence,
    // leaving the diagram unchanged when the project hides this signal.
    const first = graph.nodes.find((n) => n.outputs?.some((s) => s.id === selection.id))
    return outputFrame(first, selection.id, size)
  }
  if (selection.signalId) {
    const first = node(selection.id)
    if (first && selection.stateIds) {
      const group = selection.stateIds.reduce((box, id) => include(box, node(id)), first)
      if (centered(group, size, 1).z >= 0.65) return group
    }
    return outputFrame(first, selection.signalId, size)
  }
  if (selection.kind !== 'edge') return node(selection.id)
  const edge = graph.edges.find((e) => e.id === selection.id)
  if (!edge) return null
  // Show both endpoints when possible. On long return paths, prioritize
  // readability of the condition over fitting the full span of the graph.
  const label = { ...edge.mid, w: edge.labelWidth, h: edge.labelHeight }
  const withSource = include(label, node(edge.from))
  const full = include(withSource, node(edge.to))
  if (centered(full, size, 1).z >= 0.5) return full
  if (edge.global || centered(withSource, size, 1).z >= 0.7) return withSource
  return label
}

function centered({ x, y, w, h }, size, maxZoom) {
  const z = Math.min(
    maxZoom,
    Math.max(1, size.w - 42) / Math.max(1, w),
    Math.max(1, size.h - 42) / Math.max(1, h),
  )
  return { x, y, z }
}

function gesture(pointers) {
  const [a, b] = pointers.values()
  return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.hypot(a.x - b.x, a.y - b.y) } : a
}

export default function FsmDiagram({ doc, selection, onSelect }) {
  const { enabled: showGlobalBadges } = useGlobalBadges()
  const graph = useMemo(() => graphOf(doc, null, showGlobalBadges), [doc, showGlobalBadges])
  const host = useRef(null)
  const pointers = useRef(new Map()).current
  const tap = useRef(null)
  const [root, setRoot] = useState(null)
  const [size, setSize] = useState({ w: 1, h: 1 })
  const [manual, setManual] = useState(null)
  const fit = useMemo(
    () => centered({ ...graph.bounds, w: graph.bounds.width, h: graph.bounds.height }, size, 1.2),
    [size, graph],
  )
  const { x, y, z } = manual || fit
  const selectedNodes = useMemo(
    () => (selection?.stateIds ? { kind: 'multi', ids: selection.stateIds } : selection),
    [selection],
  )
  const selectedEdge = selection?.kind === 'edge' && graph.edges.find((e) => e.id === selection.id)
  const source = selectedEdge?.global ? selectedEdge.from : undefined
  const grid = 22 * z * 2 ** Math.max(0, Math.ceil(Math.log2(0.65 / z)))

  useLayoutEffect(() => {
    const el = host.current
    setRoot(el.shadowRoot || el.attachShadow({ mode: 'open' }))
    const measure = () => {
      const { clientWidth: w, clientHeight: h } = el
      if (w && h) setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!selection?.locate || size.w < 2 || size.h < 2) return
    const target = frame(graph, selection, size)
    if (target) setManual((prev) => centered(target, size, Math.max(1.1, prev?.z || fit.z)))
  }, [selection, graph, size, fit])

  // Output highlights belong to the preview only, never the canvas or its exports.
  useLayoutEffect(() => {
    const signalId = selection?.kind === 'signal' ? selection.id : selection?.signalId
    if (!signalId || !root) return
    const row = '.output[data-signal="' + CSS.escape(signalId) + '"]'
    const selector =
      selection.kind === 'state'
        ? (selection.stateIds ?? [selection.id])
            .map((id) => '[data-state="' + CSS.escape(id) + '"] ' + row)
            .join(',')
        : row
    const matches = root.querySelectorAll(selector)
    for (const el of matches) el.classList.add('active')
    return () => {
      for (const el of matches) el.classList.remove('active')
    }
  }, [root, graph, selection])

  // Zoom around the cursor or pinch midpoint, preserving the world point there.
  const adjust = useCallback(
    (factor, before = { x: 0, y: 0 }, after = before) => {
      setManual((prev) => {
        const v = prev || fit
        const z = clamp(v.z * factor, fit.z / 2, 4)
        return { x: v.x + before.x / v.z - after.x / z, y: v.y + before.y / v.z - after.y / z, z }
      })
    },
    [fit],
  )
  function local(e) {
    const rect = host.current.getBoundingClientRect()
    return { x: e.clientX - rect.left - rect.width / 2, y: e.clientY - rect.top - rect.height / 2 }
  }
  useLayoutEffect(() => {
    const el = host.current
    function wheel(e) {
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size.h : 1
      const dy = e.deltaY * unit,
        dx = e.deltaX * unit
      if (e.ctrlKey || e.metaKey) adjust(Math.exp(-dy * 0.002), local(e))
      else adjust(1, e.shiftKey ? { x: dy || dx, y: 0 } : { x: dx, y: dy }, { x: 0, y: 0 })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [adjust, size])

  function begin(e) {
    if (e.button !== 0 && e.button !== 1) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = local(e)
    pointers.set(e.pointerId, p)
    tap.current = pointers.size === 1 && e.button === 0 ? { ...p, target: e.target } : null
  }
  function drag(e) {
    if (!pointers.has(e.pointerId)) return
    const p = local(e)
    if (tap.current && Math.hypot(p.x - tap.current.x, p.y - tap.current.y) < 4) return
    tap.current = null
    const before = gesture(pointers)
    pointers.set(e.pointerId, p)
    const after = gesture(pointers)
    adjust(before.span ? after.span / before.span : 1, before, after)
  }
  function choose(target) {
    const next = hit(target, graph)
    if (target.closest('[data-global-edge]') && next) {
      const bounds = frame(graph, next, size)
      if (bounds) setManual(centered(bounds, size, Math.max(z, 1.1)))
    }
    onSelect(next)
  }
  function end(e) {
    if (!pointers.delete(e.pointerId)) return
    if (tap.current && e.type === 'pointerup') choose(tap.current.target)
    tap.current = null
  }

  return (
    <section className="fsm-diagram" aria-label="State diagram">
      <div className="fsm-diagram-bar">
        <Workflow size={15} />
        <span>Diagram</span>
        <button
          type="button"
          title="Zoom out"
          aria-label="Zoom diagram out"
          onClick={() => adjust(0.8)}
          disabled={z <= fit.z / 2}
        >
          <Minus size={15} />
        </button>
        <button
          type="button"
          className="fsm-diagram-scale"
          title="Reset to 100%"
          aria-label="Reset diagram zoom"
          onClick={() => adjust(1 / z)}
        >
          {Math.round(z * 100) || '<1'}%
        </button>
        <button
          type="button"
          title="Zoom in"
          aria-label="Zoom diagram in"
          onClick={() => adjust(1.25)}
          disabled={z >= 4}
        >
          <Plus size={15} />
        </button>
        <button type="button" title="Fit to view" aria-label="Fit diagram" onClick={() => setManual(null)}>
          <Focus size={16} />
        </button>
      </div>
      <div
        ref={host}
        className="fsm-diagram-area"
        style={{
          backgroundSize: grid + 'px ' + grid + 'px',
          backgroundPosition: size.w / 2 - x * z + 'px ' + (size.h / 2 - y * z) + 'px',
          '--trace-width': 1.5 / z + 'px',
        }}
      >
        {root &&
          createPortal(
            graph.nodes.length ? (
              <svg
                width="100%"
                height="100%"
                viewBox={[x - size.w / (2 * z), y - size.h / (2 * z), size.w / z, size.h / z].join(' ')}
                aria-label="FSM diagram"
                onPointerDown={begin}
                onPointerMove={drag}
                onPointerUp={end}
                onPointerCancel={end}
                onLostPointerCapture={end}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-global-edge]')) {
                    e.preventDefault()
                    choose(e.target)
                  }
                }}
              >
                <style>{drawingStyles}</style>
                <Diagram graph={graph} zoom={z} selection={selectedNodes} from={source} readOnly />
              </svg>
            ) : (
              <span>No states yet</span>
            ),
            root,
          )}
      </div>
    </section>
  )
}
