import React, { useId, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { sourceRule, sourceRules, sourceSet, toggleSourceRule, updateSources } from './conditionSources.js'
import { setTextAnchor } from './annotations.js'
import { uid } from './model.js'
import { changedEdge } from './editing.js'
import './condition-fields.css'

// The target belongs to a wire, the anchor to its source box. Rebinding is
// explicit so changing a target never silently replaces a manually chosen pin.
export function GlobalTarget({ doc, item, commit, to, onChange }) {
  const inputId = useId()
  const anchor = item.anchor && doc.states.find((s) => s.id === item.anchor.id)
  return (
    <div className="stack condition-target">
      <div className="condition-target-heading">
        <label htmlFor={inputId}>Target state</label>
        {to && (
          <button
            className="text-btn"
            type="button"
            disabled={anchor?.id === to}
            onClick={() => commit(setTextAnchor(doc, item.id, to))}
          >
            Follow target
          </button>
        )}
      </div>
      <select
        id={inputId}
        aria-label="Target state"
        className="field code"
        aria-describedby={inputId + '-hint'}
        disabled={!doc.states.length}
        value={to ?? ''}
        onChange={(e) => onChange(e.target.value)}
      >
        {!to && (
          <option value="" disabled>
            {doc.states.length ? 'Choose a target' : 'Add a state first'}
          </option>
        )}
        {doc.states.map((s) => (
          <option value={s.id} key={s.id}>
            {s.code} · {s.name}
          </option>
        ))}
      </select>
      <span className="condition-anchor-hint" id={inputId + '-hint'} role="tooltip">
        {anchor ? 'Anchored to ' + anchor.code + ' · ' + anchor.name : 'Free position'}
      </span>
    </div>
  )
}

export function RtlCondition({ item, update }) {
  return (
    <label className="stack rtl-condition">
      RTL condition
      <textarea
        rows={2}
        aria-label="RTL condition"
        className="field code"
        value={item.rtlCondition ?? ''}
        placeholder="Optional · defaults to diagram text"
        maxLength={4096}
        spellCheck={false}
        onChange={(event) => update(event.target.value || undefined)}
      />
    </label>
  )
}

export function ConditionFields({ doc, item, commit }) {
  const outgoing = doc.transitions.filter((edge) => edge.from === item.id)

  function changeTarget(to) {
    if (outgoing.length) commit(changedEdge(doc, outgoing[0].id, { to, route: 'auto' }))
    else commit({ ...doc, transitions: [...doc.transitions, { id: uid(), from: item.id, to, label: '' }] })
  }

  return (
    <>
      <RtlCondition
        item={item}
        update={(rtlCondition) => {
          const texts = doc.texts.map((box) => (box.id === item.id ? { ...box, rtlCondition } : box))
          commit({ ...doc, texts }, item.id + '-rtl')
        }}
      />
      {outgoing.length <= 1 ? (
        <GlobalTarget {...{ doc, item, commit }} to={outgoing[0]?.to} onChange={changeTarget} />
      ) : (
        <p className="helper">Edit the {outgoing.length} targets under Outgoing transitions.</p>
      )}
      <SourceFields doc={doc} item={item} commit={commit} />
    </>
  )
}

export function SourceFields({
  doc,
  item,
  commit,
  hint = 'Shift-click a state on the canvas to add or remove it.',
}) {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const { states } = doc
  const activeRule = sourceRule(item)
  const selected = sourceSet(doc, item)
  const count = selected?.size ?? states.length
  const viewingSources = expanded && count > 0
  const toggleLabel = viewingSources ? 'Show all states' : 'Show selected sources'
  const term = query.trim().toLowerCase()
  const matches = term ? states.filter((s) => (s.code + ' ' + s.name).toLowerCase().includes(term)) : states
  const matchedCount = selected ? matches.filter((s) => selected.has(s.id)).length : matches.length
  const outgoing = doc.transitions.filter((edge) => edge.from === item.id)
  function bulk(include) {
    commit(
      updateSources(
        doc,
        item,
        matches.map((s) => s.id),
        include,
      ),
    )
  }
  function ruleHint() {
    if (activeRule === 'all') return 'Includes all current and future states.'
    const anchor = states.find((s) => s.id === item.anchor?.id)
    if (anchor) return 'Includes the anchor (' + anchor.code + ') and all states after it in State order.'
    if (!outgoing.length) return 'Choose an anchor or target to set the starting state.'
    if (outgoing.length > 1)
      return 'Each target includes itself and all states after it. Uncheck to use the combined list.'
    return 'Includes the target and all states after it in State order.'
  }

  return (
    <div className="condition-scope" role="group" aria-label="Source states">
      <div className="section-heading">
        <h3>Source states</h3>
        <button
          type="button"
          className="count source-count"
          title={toggleLabel}
          aria-label={toggleLabel + ' (' + count + '/' + states.length + ')'}
          aria-expanded={viewingSources}
          disabled={!count}
          onClick={() => setExpanded(!viewingSources)}
        >
          {count}/{states.length}
          <ChevronDown size={12} />
        </button>
        {!activeRule && !viewingSources && (
          <div className="source-actions">
            {term && (
              <button
                className="text-btn"
                type="button"
                disabled={matchedCount === matches.length}
                onClick={() => bulk(true)}
              >
                Select matches
              </button>
            )}
            <button className="text-btn" type="button" disabled={!matchedCount} onClick={() => bulk(false)}>
              {term ? 'Clear matches' : 'Clear'}
            </button>
          </div>
        )}
      </div>
      <div className="source-rules">
        {Object.entries(sourceRules).map(([rule, label]) => (
          <label key={rule} className="source-rule">
            <input
              type="checkbox"
              checked={activeRule === rule}
              disabled={!!activeRule && activeRule !== rule}
              onChange={() => commit(toggleSourceRule(doc, item, rule))}
            />
            {label}
          </label>
        ))}
      </div>
      {activeRule && (
        <p className="helper source-rule-help" aria-live="polite">
          {ruleHint()}
        </p>
      )}
      {states.length > 0 && (
        <div className="source-picker">
          {!viewingSources && (states.length > 5 || query) && (
            <label className="source-search">
              <Search size={14} />
              <input
                type="search"
                placeholder="Search by ID or name"
                aria-label="Search source states"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          )}
          <div className="source-list" data-expanded={viewingSources || undefined}>
            {(viewingSources ? states.filter((s) => !selected || selected.has(s.id)) : matches).map((s) => (
              <label key={s.id} title={s.code + ' · ' + s.name} className="source-choice">
                <input
                  type="checkbox"
                  disabled={!!activeRule}
                  checked={!selected || selected.has(s.id)}
                  aria-label={s.code + ' ' + s.name}
                  onChange={(e) => commit(updateSources(doc, item, [s.id], e.target.checked))}
                />
                <span className="code truncate">{s.code}</span>
                <span className="truncate">{s.name}</span>
              </label>
            ))}
            {!viewingSources && !matches.length && <p className="helper">No matching states</p>}
          </div>
        </div>
      )}
      {!activeRule && (
        <p className="helper" aria-live="polite">
          {!states.length
            ? 'Add a state to choose sources and a target.'
            : !count
              ? 'Select a source to activate this condition.'
              : hint}
        </p>
      )}
    </div>
  )
}
