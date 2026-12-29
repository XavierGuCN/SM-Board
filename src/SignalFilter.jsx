import React, { useId, useRef, useState } from 'react'
import { Check, ListFilter, Search } from 'lucide-react'
import { isCounter } from './outputBehavior.js'

// This preference belongs to the local table view. The diagram, project data
// and version history have their own visibility settings.
export function useSignalView(projectId, temporary = false, revealId) {
  const filterKey = 'stateflow.matrix.hidden.' + projectId
  const axisKey = 'stateflow.matrix.axis'
  const [columns, setColumns] = useState(() => {
    if (temporary) return true
    try {
      return localStorage.getItem(axisKey) !== 'rows'
    } catch {
      return true
    }
  })
  const [hidden, setHidden] = useState(() => {
    if (temporary) return new Set()
    try {
      const initial = new Set(JSON.parse(localStorage.getItem(filterKey)))
      initial.delete(revealId)
      return initial
    } catch {
      return new Set()
    }
  })
  function orient(next) {
    setColumns(next)
    if (temporary) return
    try {
      localStorage.setItem(axisKey, next ? 'columns' : 'rows')
    } catch {}
  }
  function filter(next) {
    setHidden(next)
    if (temporary) return
    try {
      if (next.size) localStorage.setItem(filterKey, JSON.stringify([...next]))
      else localStorage.removeItem(filterKey)
    } catch {}
  }
  return { columns, orient, hidden, filter }
}

export default function SignalFilter({ signals, hidden, filter, count }) {
  const id = useId()
  const anchor = useRef(null)
  const panel = useRef(null)
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const matches = term
    ? signals.filter(
        (s) => s.name.toLowerCase().includes(term) || s.description?.toLowerCase().includes(term),
      )
    : signals

  function setVisible(items, visible) {
    const next = new Set(hidden)
    for (const s of items) {
      if (visible) next.delete(s.id)
      else next.add(s.id)
    }
    filter(next)
  }

  function only(items) {
    // The active category owns just its own rows, even when selecting a single match.
    const keep = new Set(items.map((s) => s.id))
    const next = new Set(hidden)
    for (const s of signals) {
      if (keep.has(s.id)) next.delete(s.id)
      else next.add(s.id)
    }
    filter(next)
  }

  function position(e) {
    if (e.newState !== 'open') return
    const rect = anchor.current.getBoundingClientRect()
    const style = panel.current.style
    style.setProperty('--sm-filter-top', rect.bottom + 7 + 'px')
    style.setProperty('--sm-filter-right', window.innerWidth - rect.right + 'px')
  }

  return (
    <>
      <button
        type="button"
        ref={anchor}
        className="sm-btn sm-filter-trigger"
        aria-label="Filter signals"
        data-active={count !== signals.length || undefined}
        popoverTarget={id}
      >
        <ListFilter size={15} /> Filter signals
        {count !== signals.length && <b>{count}</b>}
      </button>
      <div
        id={id}
        ref={panel}
        popover="auto"
        className="sm-filter-panel"
        role="group"
        aria-label="Signal filter"
        onBeforeToggle={position}
        onToggle={(e) => {
          if (e.newState === 'open') panel.current?.querySelector('input')?.focus({ preventScroll: true })
          else setQuery('')
        }}
      >
        <label className="sm-search">
          <Search size={15} />
          <input
            type="search"
            aria-label="Search signals"
            placeholder="Search by name or description"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="sm-filter-actions">
          <span aria-live="polite">
            {count}/{signals.length} selected
          </span>
          {term && (
            <button type="button" onClick={() => only(matches)} disabled={!matches.length}>
              Only matches
            </button>
          )}
          <button type="button" onClick={() => setVisible(matches, true)} disabled={!matches.length}>
            {term ? 'Select' : 'Select all'}
          </button>
          <button type="button" onClick={() => setVisible(matches, false)} disabled={!matches.length}>
            {term ? 'Deselect' : 'Clear all'}
          </button>
        </div>
        <div className="sm-filter-list">
          {matches.map((s) => (
            <div key={s.id} className="sm-filter-option">
              <label title={s.name + (s.description ? ' · ' + s.description : '')}>
                <input
                  type="checkbox"
                  checked={!hidden.has(s.id)}
                  aria-label={s.name}
                  onChange={(e) => setVisible([s], e.target.checked)}
                />
                <span className="truncate">{s.name}</span>
                <small>
                  {isCounter(s) && 'Counter · '}
                  {s.width} {s.width === 1 ? 'bit' : 'bits'}
                </small>
              </label>
              <button type="button" aria-label={'Show only ' + s.name} onClick={() => only([s])}>
                Only
              </button>
            </div>
          ))}
          {!matches.length && <p>No matching signals</p>}
        </div>
        <div className="sm-filter-bottom">
          <button
            type="button"
            onClick={() => {
              setVisible(signals, true)
              setQuery('')
            }}
          >
            Reset filter
          </button>
          <button type="button" className="sm-btn sm-primary" popoverTarget={id} popoverTargetAction="hide">
            <Check size={14} />
            Done
          </button>
        </div>
      </div>
    </>
  )
}
