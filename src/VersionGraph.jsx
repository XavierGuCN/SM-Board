import React, { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Maximize2, Minus, Plus } from 'lucide-react'
import { graphOf } from './geometry'
import { Drawing } from './Graph'
import { clamp } from './model'
import './version-graph.css'

// Each preview has its own SVG marker and clip path namespace, while inheriting
// the editor's theme. Moving the viewport never rebuilds the diagram.
const StaticDrawing = memo(Drawing)

function Preview({ graph, name, viewBox }) {
  const host = useRef(null)
  const [root, setRoot] = useState(null)
  useLayoutEffect(() => {
    const el = host.current
    setRoot(el.shadowRoot || el.attachShadow({ mode: 'open' }))
  }, [])
  return (
    <section className="vg-pane">
      <h3 className="truncate" title={name}>
        {name}
      </h3>
      <div className="vg-area" ref={host} role="img" aria-label={name + ' state diagram'}>
        {root &&
          createPortal(
            graph.nodes.length ? (
              <svg
                width="100%"
                height="100%"
                viewBox={viewBox}
                style={{ display: 'block', pointerEvents: 'none' }}
              >
                <StaticDrawing graph={graph} interactive={false} />
              </svg>
            ) : (
              <span>Empty diagram</span>
            ),
            root,
          )}
      </div>
    </section>
  )
}

// Use the same world coordinates in both panes so moving a single state
// does not also move or rescale every unchanged state on screen.
function fitted(graphs, width, height) {
  const bounds = graphs.filter((g) => g.nodes.length).map((g) => g.bounds)
  if (!bounds.length) return { x: 0, y: 0, z: 1 }
  const left = Math.min(...bounds.map((b) => b.left))
  const right = Math.max(...bounds.map((b) => b.right))
  const top = Math.min(...bounds.map((b) => b.top))
  const bottom = Math.max(...bounds.map((b) => b.bottom))
  return {
    x: (right + left) / 2,
    y: (bottom + top) / 2,
    z: Math.min(1, Math.max(1, width - 28) / (right - left), Math.max(1, height - 28) / (bottom - top)),
  }
}

export default function VersionGraph({ before, after, beforeName, afterName }) {
  const panes = useRef(null)
  const drag = useRef(null)
  const graphs = useMemo(() => [before, after].filter(Boolean).map((doc) => graphOf(doc)), [before, after])
  const [{ width, height }, setSize] = useState({ width: 1, height: 1 })
  const [view, setView] = useState(null)
  const fit = useMemo(() => fitted(graphs, width, height), [graphs, width, height])
  const { x, y, z } = view || fit
  const viewBox = [x - width / z / 2, y - height / z / 2, width / z, height / z].join(' ')

  function zoom(factor, px = 0, py = 0) {
    setView((prev) => {
      const v = prev || fit
      const next = clamp(v.z * factor, fit.z / 2, 4)
      const delta = 1 / v.z - 1 / next
      return { x: v.x + px * delta, y: v.y + py * delta, z: next }
    })
  }
  function pan(dx, dy) {
    setView((prev) => {
      const v = prev || fit
      return { x: v.x + dx / v.z, y: v.y + dy / v.z, z: v.z }
    })
  }
  useLayoutEffect(() => {
    setView(null)
    const area = panes.current.querySelector('.vg-area')
    const measure = () => {
      const { width, height } = area.getBoundingClientRect()
      if (width && height) {
        setSize((size) => (size.width === width && size.height === height ? size : { width, height }))
      }
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(area)
    return () => ro.disconnect()
  }, [graphs])
  useLayoutEffect(() => {
    const el = panes.current
    const wheel = (e) => {
      const area = e.target.closest('.vg-area')
      if (!area) return
      e.preventDefault()
      const rect = area.getBoundingClientRect()
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1
      if (e.ctrlKey || e.metaKey) {
        zoom(
          Math.exp(-(e.deltaY || e.deltaX) * unit * 0.00145),
          e.clientX - rect.left - rect.width / 2,
          e.clientY - rect.top - rect.height / 2,
        )
      } else {
        pan((e.shiftKey ? e.deltaY || e.deltaX : e.deltaX) * unit, e.shiftKey ? 0 : e.deltaY * unit)
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [fit])
  return (
    <div className="version-graph">
      <div
        className="vg-panes"
        ref={panes}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button > 1 || !e.target.closest('.vg-area')) return
          e.preventDefault()
          e.target.setPointerCapture(e.pointerId)
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
        }}
        onPointerMove={(e) => {
          const last = drag.current
          if (last?.id !== e.pointerId) return
          pan(last.x - e.clientX, last.y - e.clientY)
          last.x = e.clientX
          last.y = e.clientY
        }}
        onLostPointerCapture={(e) => {
          if (drag.current?.id === e.pointerId) drag.current = null
        }}
      >
        <Preview graph={graphs[0]} name={beforeName || before.name} viewBox={viewBox} />
        {after && <Preview graph={graphs[1]} name={afterName || after.name} viewBox={viewBox} />}
      </div>
      <div className="vg-tools" role="group" aria-label="Diagram preview">
        <span>{after ? 'Linked pan and zoom' : 'Drag to pan'} · Ctrl + scroll to zoom</span>
        <button
          type="button"
          aria-label="Zoom preview out"
          title="Zoom preview out"
          disabled={z <= fit.z / 2}
          onClick={() => zoom(0.8)}
        >
          <Minus size={16} />
        </button>
        <button type="button" aria-label="Actual size" title="Actual size" onClick={() => zoom(1 / z)}>
          {Math.round(z * 100) || '<1'}%
        </button>
        <button
          type="button"
          aria-label="Zoom preview in"
          title="Zoom preview in"
          disabled={z >= 4}
          onClick={() => zoom(1.25)}
        >
          <Plus size={16} />
        </button>
        <button type="button" aria-label="Fit preview" title="Fit preview" onClick={() => setView(null)}>
          <Maximize2 size={15} />
        </button>
      </div>
    </div>
  )
}
