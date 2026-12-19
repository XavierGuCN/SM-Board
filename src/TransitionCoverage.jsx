import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { transitionPriorities } from './priorities.js'
import { includesSource, sourceSet } from './conditionSources.js'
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
  const columns = new Map(doc.states.map((state) => [state.id, { direct: new Map(), rules: [] }]))
  const sources = new Map()
  for (const box of doc.texts) {
    if (box.role === 'note') continue
    sources.set(box.id, box)
  }
  const priorities = transitionPriorities(doc)
  let hasGlobal = false
  for (const edge of doc.transitions) {
    const column = columns.get(edge.to)
    if (!column || edge.from === edge.to) continue
    const source = sources.get(edge.from)
    const text = [source?.text, edge.label].filter(Boolean).join(' · ')
    const label = priorities.get(edge.id).label + '  ' + (text || 'No condition')
    if (source) {
      column.rules.push({ ids: sourceSet(doc, source, edge.to), label })
      hasGlobal = true
    } else {
      if (!column.direct.has(edge.from)) column.direct.set(edge.from, [])
      column.direct.get(edge.from).push(label)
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
  return (local || []).concat(applicable.map((rule) => rule.label))
}

const fullName = (state) => state.code + ' · ' + state.name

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

function Matrix({ states, columns, includeGlobal }) {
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
          onMouseOver={(event) => highlight(event.target.closest('td[data-to]'))}
          onMouseLeave={() => highlight(null)}
        >
          {start > 0 && <Spacer rows={start} />}
          {states.slice(start, end).map((from, i) => (
            <tr key={from.id} aria-rowindex={start + i + 2} data-from={from.id}>
              <Heading state={from} scope="row" />
              {states.map((to) => {
                // The diagonal is always excluded, including when a global rule targets this state.
                if (from.id === to.id) {
                  return (
                    <td key={to.id} data-to={to.id} className="tt-ignored" aria-label="Self-loop, excluded">
                      —
                    </td>
                  )
                }
                const conditions = conditionsFor(columns.get(to.id), from.id, includeGlobal)
                const title = conditions && fullName(from) + ' → ' + fullName(to) + '\n' + conditions.join('\n')
                return (
                  <td
                    key={to.id}
                    data-to={to.id}
                    className={conditions ? 'tt-connected' : undefined}
                    title={title}
                    aria-label={conditions ? 'Transition, ' + conditions.join(', ') : 'No transition'}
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
}

function Spacer({ rows }) {
  return <tr aria-hidden="true" style={{ height: rows * rowHeight }} />
}

export default function TransitionCoverage({ doc, close }) {
  const dialog = useRef(null)
  const [includeGlobal, setIncludeGlobal] = useState(true)
  const { columns, hasGlobal, directCount, totalCount } = useMemo(() => indexEdges(doc), [doc])
  const showGlobals = includeGlobal && hasGlobal
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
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
    >
      <div className="sm-inner">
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
            <Matrix states={doc.states} columns={columns} includeGlobal={showGlobals} />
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
            <p>Add states to the canvas to see their transitions.</p>
          </div>
        )}
      </div>
    </dialog>
  )
}
