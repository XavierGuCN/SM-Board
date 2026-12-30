import React, { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Maximize2, Minus, Plus } from 'lucide-react'
import { graphOf } from './geometry'
import { useGlobalBadges } from './DisplayPreferences'
import { Drawing } from './Graph'
import { clamp } from './model'
import './version-graph.css'

// Each preview has its own SVG marker and clip path namespace, while inheriting
// the editor's theme. Moving the viewport never rebuilds the diagram.
const StaticDrawing = memo(Drawing)

const kinds = {
  added: { symbol: '+', label: 'Added' },
  removed: { symbol: '−', label: 'Removed' },
  changed: { symbol: 'Δ', label: 'Changed' },
}

function markerIndex(graph, items, side) {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
  const groups = new Map(graph.groups.map((g) => [g.id, g]))
  const edges = new Map(graph.edges.map((e) => [e.id, e]))
  const marks = new Map()
  const locations = new Map()
  for (const item of items) {
    const id = item[side + 'Id']
    if (id == null) continue
    const loc = []
    const push = (type, id, rect) => {
      if (!rect) return
      const key = JSON.stringify([type, id])
      loc.push(rect)
      if (!marks.has(key)) marks.set(key, { type, id, key, rect, kind: item.kind, items: new Set() })
      const mark = marks.get(key)
      if (item.kind !== 'changed') mark.kind = item.kind
      mark.items.add(item.key)
    }
    if (item.type === 'edge') {
      const edge = edges.get(id)
      if (edge) {
        const mid = edge.mid ?? edge.wireMid ?? edge.points[0]
        push('edge', id, { x: mid.x, y: mid.y, w: edge.labelWidth, h: edge.labelHeight, path: edge.path })
        const boxId = item[side + 'BoxId']
        if (boxId && item.kind === 'changed') push('text', boxId, nodes.get(boxId))
      }
    } else if (item.type === 'group') push('group', id, groups.get(id))
    else if (item.type === 'project') {
      const stateId = item[side + 'StateId']
      push('state', stateId, nodes.get(stateId))
    } else if (item.type === 'output' || item.type === 'signal') {
      // A signal header is repeated in every state. Mark it once; values are
      // specific to their own state. Never reveal a hidden row to compare it.
      const value = item.type === 'output'
      const n = value ? nodes.get(id) : graph.nodes.find((n) => n.outputs?.length)
      if (n) {
        const signals = new Set(item.signalIds)
        for (const o of n.outputs ?? []) {
          if (!signals.has(o.id)) continue
          const w = value ? o.chipWidth : n.w - 24
          push(item.type, [n.id, o.id], {
            x: value ? n.right - 16 - w / 2 : n.x,
            y: n.top + o.y,
            w,
            h: o.chipHeight,
          })
        }
        if (value && !loc.length) push('state', id, n)
      }
    } else if (item.type === 'text') push('text', id, nodes.get(id))
    else push('state', id, nodes.get(id))
    locations.set(item.key, loc)
  }
  return { marks: [...marks.values()], locations }
}

const Marks = memo(function Marks({ index, focus, z }) {
  if (!index) return null
  const pad = Math.min(3, 2 / z)
  return index.marks.map(({ type, id, key, rect, kind, items }) => {
    const { x, y, w, h, path } = rect
    const active = items.has(focus)
    const stroke = 'var(--vg-' + kind + ')'
    const size = active ? 9 : 7
    const left = x - w / 2 - pad,
      top = y - h / 2 - pad
    return (
      <g
        key={key}
        data-diff-type={type}
        data-diff-id={id}
        data-diff-kind={kind}
        data-focused={active || undefined}
        fill="none"
        stroke={stroke}
        strokeWidth={active ? 3 : 1.6}
      >
        {path && !w && <path d={path} vectorEffect="non-scaling-stroke" opacity=".65" />}
        {!!w && (
          <rect
            x={left}
            y={top}
            width={w + 2 * pad}
            height={h + 2 * pad}
            rx="5"
            vectorEffect="non-scaling-stroke"
          />
        )}
        <g transform={'translate(' + left + ',' + (w ? top : y) + ') scale(' + 1 / z + ')'}>
          <circle r={size} stroke="var(--canvas)" strokeWidth="1" fill={stroke} />
          <text
            stroke="none"
            fill="var(--vg-symbol)"
            textAnchor="middle"
            y="3.5"
            fontFamily="system-ui"
            fontSize={kind === 'changed' ? 10 : 13}
            fontWeight="700"
          >
            {kinds[kind].symbol}
          </text>
        </g>
      </g>
    )
  })
})

function ChangeStrip({ items, identical, index, go }) {
  if (!items.length)
    return (
      <div className="vg-empty" role="status">
        {identical ? 'No changes. Choose another version to compare.' : 'No behavioral changes'}
      </div>
    )
  const current = items[index]
  const kind = kinds[current.kind]
  const value = (x) => (x == null ? '—' : x === '' ? 'Empty string' : x)
  return (
    <div className="vg-changes" role="group" aria-label="Diagram changes">
      <button aria-label="Previous change" onClick={() => go((index + items.length - 1) % items.length)}>
        <ChevronLeft size={17} />
      </button>
      <span className="vg-count">
        {index + 1} / {items.length}
      </span>
      <div className="vg-scroll" key={current.key} aria-live="polite">
        <button className="vg-change" onClick={() => go(index)} title="Locate change in both diagrams">
          <span className={'vg-kind ' + current.kind}>
            {kind.symbol} {kind.label}
          </span>
          <strong className="truncate" title={current.title}>
            {current.section} · {current.title}
          </strong>
          {current.fields.map((f, i) => (
            <span key={i} className="vg-field">
              {f.label}{' '}
              <code>
                {value(f.before)} → {value(f.after)}
              </code>
              {f.detail && <b>{f.detail}</b>}
            </span>
          ))}
        </button>
      </div>
      <button aria-label="Next change" onClick={() => go((index + 1) % items.length)}>
        <ChevronRight size={17} />
      </button>
    </div>
  )
}

function Preview({ graph, name, viewBox, index, focus, z }) {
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
                <Marks index={index} focus={focus} z={z} />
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

export default function VersionGraph({ before, after, beforeName, afterName, items, identical }) {
  const panes = useRef(null)
  const drag = useRef(null)
  const { enabled: showGlobalBadges } = useGlobalBadges()
  const graphs = useMemo(
    () => [before, after].filter(Boolean).map((doc) => graphOf(doc, null, showGlobalBadges)),
    [before, after, showGlobalBadges],
  )
  const [{ width, height }, setSize] = useState({ width: 1, height: 1 })
  const [view, setView] = useState(null)
  const fit = useMemo(() => fitted(graphs, width, height), [graphs, width, height])
  const { x, y, z } = view || fit
  const viewBox = [x - width / z / 2, y - height / z / 2, width / z, height / z].join(' ')

  const indexes = useMemo(
    () => items && graphs.map((g, i) => markerIndex(g, items, i ? 'after' : 'before')),
    [graphs, items],
  )
  const [focusedItem, setFocus] = useState(null)
  const selected = useMemo(() => {
    if (!items || !focusedItem) return -1
    const exact = items.findIndex((item) => item.key === focusedItem.key)
    // Filtering may remove a state's appearance row but keep its output
    // or encoding. Retain that object and keep the original key for return.
    const stateRelated = (item) => ['state', 'encoding', 'output'].includes(item.type)
    if (exact >= 0 || !stateRelated(focusedItem)) return exact
    return items.findIndex((item) => stateRelated(item) && item.id === focusedItem.id)
  }, [focusedItem, items])
  const focus = items?.[selected]?.key
  function locate(i) {
    const key = items[i].key
    setFocus(items[i])
    const rects = indexes.flatMap((index) => index.locations.get(key) ?? [])
    if (!rects.length) {
      setView(null)
      return
    }
    const left = Math.min(...rects.map((r) => r.x - r.w / 2)),
      right = Math.max(...rects.map((r) => r.x + r.w / 2))
    const top = Math.min(...rects.map((r) => r.y - r.h / 2)),
      bottom = Math.max(...rects.map((r) => r.y + r.h / 2))
    setView({
      x: (left + right) / 2,
      y: (top + bottom) / 2,
      z: Math.min(Math.max(z, 1), width / (right - left + 80), height / (bottom - top + 80)),
    })
  }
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
        <Preview
          graph={graphs[0]}
          index={indexes?.[0]}
          focus={focus}
          z={z}
          name={beforeName || before.name}
          viewBox={viewBox}
        />
        {after && (
          <Preview
            graph={graphs[1]}
            index={indexes?.[1]}
            focus={focus}
            z={z}
            name={afterName || after.name}
            viewBox={viewBox}
          />
        )}
      </div>
      <div className="vg-footer">
        {items && <ChangeStrip items={items} identical={identical} index={Math.max(0, selected)} go={locate} />}
        <div className="vg-tools" role="group" aria-label="Diagram preview">
          {!items && <span>{after ? 'Linked pan and zoom' : 'Drag to pan'} · Ctrl + scroll to zoom</span>}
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
    </div>
  )
}
