import React, { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { clamp } from './model.js'
import { conditionSummary } from './conditionText.js'
import { orderedRules } from './priorities.js'
import { includesSource } from './conditionSources.js'
import './transition-coverage.css'

// Count each ordered pair once, including overlaps between ordinary and global
// conditions. Build a temporary union per destination rather than an N×N map.
function countSources(to, { direct, rules }, size) {
  if (!rules.length) return direct.size
  if (rules.some((rule) => !rule.ids || rule.ids.size === size)) return size - 1
  const unique = new Set(direct.keys())
  for (const rule of rules) {
    for (const id of rule.ids) unique.add(id)
  }
  unique.delete(to)
  return unique.size
}

function indexEdges(doc) {
  const columns = new Map(doc.states.map((state) => [state.id, { state, direct: new Map(), rules: [] }]))
  let hasGlobal = false
  for (const { edge, box, priority, sourceIds } of orderedRules(doc)) {
    const column = columns.get(edge.to)
    if (!column || edge.from === edge.to) continue
    const condition = { priority, text: conditionSummary(edge, box) }
    if (box) {
      column.rules.push({ ids: sourceIds, condition })
      hasGlobal = true
    } else {
      if (!column.direct.has(edge.from)) column.direct.set(edge.from, [])
      column.direct.get(edge.from).push(condition)
    }
  }
  let directCount = 0
  let totalCount = 0
  for (const [to, column] of columns) {
    directCount += column.direct.size
    totalCount += countSources(to, column, columns.size)
  }
  return { columns, hasGlobal, directCount, totalCount }
}

// Resolve labels for rendered cells only, preserving G order for overlapping scopes.
function conditionsFor({ direct, rules }, from, includeGlobal) {
  const local = direct.get(from)
  if (!includeGlobal || !rules.length) return local
  const applicable = rules.filter((rule) => includesSource(rule.ids, from))
  if (!applicable.length) return local
  return applicable.map((rule) => rule.condition).concat(local ?? [])
}

const fullName = (state) => state.code + ' · ' + state.name

function Endpoint({ label, state }) {
  return (
    <div className="tt-endpoint">
      <span>{label}</span>
      <b>{state.code}</b>
      <span>{state.name}</span>
    </div>
  )
}

function CellDetails({ preview, setPreview }) {
  const { cell, from, to, conditions } = preview
  const ref = useRef(null)
  useLayoutEffect(() => {
    const tip = ref.current
    const rect = cell.getBoundingClientRect()
    const margin = 10
    const above = rect.top - margin
    const below = window.innerHeight - rect.bottom - margin
    const right = window.innerWidth - margin
    tip.style.maxHeight = ''
    tip.scrollTop = 0
    tip.scrollLeft = 0
    const scrollable = () => tip.scrollWidth > tip.clientWidth || tip.scrollHeight > tip.clientHeight
    const { width, height } = tip.getBoundingClientRect()
    let x = clamp(rect.left + (rect.width - width) / 2, margin, right - width)
    let y
    // Keep the hovered cell clear. Long lists can use the full height beside it.
    // Leave no gap for scrollable lists so the pointer can enter them directly.
    if (
      height + margin > Math.max(above, below) &&
      Math.max(rect.left - margin, right - rect.right) >= width + margin
    ) {
      const gap = scrollable() ? 0 : margin
      x = right - rect.right >= width + margin ? rect.right + gap : rect.left - width - gap
      y = clamp(rect.top, margin, window.innerHeight - height - margin)
    } else {
      const down = below >= height + margin || below >= above
      const space = down ? below : above
      const gap = !scrollable() && height + margin <= space ? margin : 0
      tip.style.maxHeight = space + 'px'
      y = down ? rect.bottom + gap : rect.top - Math.min(height, space) - gap
    }
    tip.style.left = x + 'px'
    tip.style.top = y + 'px'
    tip.toggleAttribute('data-scroll', scrollable())
    cell.setAttribute('aria-describedby', tip.id)
    return () => cell.removeAttribute('aria-describedby')
  }, [cell])
  return (
    <div
      ref={ref}
      id="tt-details"
      className="tt-tooltip"
      role="tooltip"
      onPointerLeave={(e) => {
        if (e.pointerType !== 'touch') setPreview(null)
      }}
    >
      <div className="tt-route">
        <Endpoint label="From" state={from} />
        <Endpoint label="To" state={to} />
      </div>
      {conditions ? (
        <div className="tt-conditions">
          {conditions.map(({ priority, text }) => (
            <div key={priority} className="tt-condition">
              <b>{priority}</b>
              <span>
                {from.id === to.id && 'Global hold · '}
                {text}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="tt-none">No transition</div>
      )}
    </div>
  )
}

function Heading({ state, scope }) {
  return (
    <th scope={scope} title={fullName(state)}>
      <b className="truncate">{state.code}</b>
      {scope === 'row' && <span className="truncate">{state.name}</span>}
    </th>
  )
}

// Render enough rows for the 900px viewport plus one block above it
// and another to cover partial blocks at the bottom.
const rowHeight = 30
const block = 10

// Moving between cells should only redraw the tooltip, even in a large matrix.
const Matrix = memo(function Matrix({ states, columns, includeGlobal, setPreview }) {
  const [start, setStart] = useState(0)
  const end =
    states.length > 60 ? Math.min(start + Math.ceil(900 / rowHeight) + 2 * block, states.length) : states.length
  const currentHeader = useRef(null)
  function highlight(cell) {
    const header = cell?.closest('table')?.tHead.rows[0].cells[cell.cellIndex]
    currentHeader.current?.removeAttribute('data-active')
    currentHeader.current = header
    header?.setAttribute('data-active', '')
  }
  function inspect(cell, tap = false) {
    if (!cell) return setPreview(null)
    const from = columns.get(cell.parentElement.dataset.from).state
    const column = columns.get(cell.dataset.to)
    const conditions = conditionsFor(column, from.id, includeGlobal)
    if (from.id === column.state.id && !conditions) return setPreview(null)
    setPreview((prev) => (tap && prev?.cell === cell ? null : { cell, from, to: column.state, conditions }))
  }
  function trackScroll(e) {
    if (states.length <= 60) return
    const first = Math.floor(e.currentTarget.scrollTop / rowHeight / block)
    setStart(Math.max(0, (first - 1) * block))
  }
  return (
    <div className="sm-scroll tt-scroll" tabIndex={0} onScroll={trackScroll}>
      <table
        className="tt-matrix"
        aria-label="Transitions by source and target state"
        aria-rowcount={states.length + 1}
        style={{ '--tt-height': rowHeight + 'px' }}
      >
        <thead>
          <tr>
            <th scope="col" className="tt-corner" aria-label="From rows, To columns">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <path d="M0 0L100 100" vectorEffect="non-scaling-stroke" />
              </svg>
              <span>From</span>
              <span>To</span>
            </th>
            {states.map((s) => (
              <Heading state={s} scope="col" key={s.id} />
            ))}
          </tr>
        </thead>
        <tbody
          onPointerOver={(e) => {
            if (e.pointerType === 'touch') return
            const cell = e.target.closest('td[data-to]')
            highlight(cell)
            inspect(cell)
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === 'touch') return
            highlight(null)
            if (!e.relatedTarget?.closest?.('.tt-tooltip')) setPreview(null)
          }}
          onClick={(e) => {
            if (e.nativeEvent.pointerType !== 'touch') return
            e.stopPropagation()
            inspect(e.target.closest('td[data-to]'), true)
          }}
        >
          {start > 0 && <Spacer rows={start} />}
          {states.slice(start, end).map((from, i) => (
            <tr key={from.id} aria-rowindex={start + i + 2} data-from={from.id}>
              <Heading state={from} scope="row" />
              {states.map((to) => {
                const conditions = conditionsFor(columns.get(to.id), from.id, includeGlobal)
                const summary = conditions?.map(({ priority, text }) => priority + ' ' + text).join(', ')
                // A global hold can explain why a state did not advance. It
                // never contributes to the coverage count or a green cell.
                if (from.id === to.id) {
                  return (
                    <td
                      key={to.id}
                      data-to={to.id}
                      className="tt-ignored"
                      aria-label={'Self-loop, excluded' + (summary ? '. Global hold, ' + summary : '')}
                    >
                      —
                    </td>
                  )
                }
                return (
                  <td
                    key={to.id}
                    data-to={to.id}
                    className={conditions ? 'tt-connected' : undefined}
                    aria-label={conditions ? 'Transition, ' + summary : 'No transition'}
                  >
                    {conditions ? '✓' : ''}
                  </td>
                )
              })}
            </tr>
          ))}
          {end < states.length && <Spacer rows={states.length - end} />}
        </tbody>
      </table>
    </div>
  )
})

function Spacer({ rows }) {
  return <tr aria-hidden="true" style={{ height: rows * rowHeight }} />
}

export default function TransitionCoverage({ doc, close, readOnly = false }) {
  const dialog = useRef(null)
  const [includeGlobal, setIncludeGlobal] = useState(true)
  const [preview, setPreview] = useState(null)
  const { columns, hasGlobal, directCount, totalCount } = useMemo(() => indexEdges(doc), [doc])
  const showGlobals = includeGlobal && hasGlobal
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    const hidePreview = () => setPreview(null)
    window.addEventListener('resize', hidePreview)
    return () => {
      window.removeEventListener('resize', hidePreview)
      el.close()
    }
  }, [])
  const size = doc.states.length
  const count = showGlobals ? totalCount : directCount
  return (
    <dialog
      ref={dialog}
      className="sm-dialog tt-dialog"
      style={{ '--tt-columns': size }}
      aria-labelledby="tt-title"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={() => setPreview(null)}
    >
      <div className="sm-inner" onScrollCapture={() => setPreview(null)}>
        <header className="sm-header">
          <div className="sm-titleblock">
            <h2 id="tt-title">Transition coverage</h2>
            <p>
              {size} {size === 1 ? 'state' : 'states'} · {count} covered {count === 1 ? 'pair' : 'pairs'}
            </p>
          </div>
          {hasGlobal && (
            <label className="tt-global" title="Include each global condition for its selected source states">
              <input
                type="checkbox"
                checked={includeGlobal}
                onChange={(e) => setIncludeGlobal(e.target.checked)}
              />
              Include global conditions
            </label>
          )}
          <button type="button" className="sm-dismiss" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
        </header>
        {size ? (
          <>
            <Matrix states={doc.states} columns={columns} includeGlobal={showGlobals} setPreview={setPreview} />
            <footer className="tt-legend">
              <span>
                <b className="tt-connected" aria-hidden="true">
                  ✓
                </b>{' '}
                Transition
              </span>
              <span>
                <b aria-hidden="true" /> No transition
              </span>
              <span>
                <b className="tt-ignored" aria-hidden="true">
                  —
                </b>{' '}
                Self-loop excluded
              </span>
            </footer>
          </>
        ) : (
          <div className="sm-empty">
            <strong>No states yet</strong>
            {!readOnly && <p>Add states to the canvas to see their transitions.</p>}
          </div>
        )}
      </div>
      {preview && <CellDetails preview={preview} setPreview={setPreview} />}
    </dialog>
  )
}
