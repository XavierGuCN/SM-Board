import React, { useState } from 'react'
import { Search } from 'lucide-react'
import { followingLabel, setFollowing, setSources, sourceSet, updateSources } from './conditionSources.js'
import { uid } from './model.js'
import { changedEdge } from './editing.js'
import './condition-fields.css'

export function ConditionFields({ doc, item, commit }) {
  const { states } = doc
  const outgoing = doc.transitions.filter((edge) => edge.from === item.id)

  function changeTarget(to) {
    if (outgoing.length) commit(changedEdge(doc, outgoing[0].id, { to, route: 'auto' }))
    else commit({ ...doc, transitions: [...doc.transitions, { id: uid(), from: item.id, to, label: '' }] })
  }

  return (
    <>
      {outgoing.length <= 1 ? (
        <label className="stack condition-target">
          Target state
          <select
            className="field code"
            aria-label="Target state"
            disabled={!states.length}
            value={outgoing[0]?.to ?? ''}
            onChange={(e) => changeTarget(e.target.value)}
          >
            <option value="" disabled>
              {states.length ? 'Choose a target' : 'Add a state first'}
            </option>
            {states.map((s) => (
              <option value={s.id} key={s.id}>
                {s.code} · {s.name}
              </option>
            ))}
          </select>
        </label>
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
  const { states } = doc
  const following = item.sourceMode === 'following'
  const selected = sourceSet(doc, item)
  const count = selected?.size ?? states.length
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

  return (
    <div className="condition-scope" role="group" aria-label="Source states">
      <div className="section-heading">
        <h3>Source states</h3>
        <span className="count">
          {count}/{states.length}
        </span>
        {!following && (
          <div className="source-actions">
            <button
              className="text-btn"
              type="button"
              disabled={matchedCount === matches.length}
              onClick={() => bulk(true)}
            >
              {term ? 'Select matches' : 'Select all'}
            </button>
            <button className="text-btn" type="button" disabled={!matchedCount} onClick={() => bulk(false)}>
              {term ? 'Clear matches' : 'Clear'}
            </button>
          </div>
        )}
      </div>
      <label className="scope-following">
        <input
          type="checkbox"
          checked={following}
          onChange={(e) => commit(setFollowing(doc, item, e.target.checked))}
        />
        {followingLabel}
      </label>
      {following && (
        <p className="helper following-help" aria-live="polite">
          {!outgoing.length
            ? 'Choose a target to activate this rule.'
            : !count
              ? 'No states follow the target yet.'
              : outgoing.length > 1
                ? 'Each target uses the states listed after it. Uncheck to use the combined list for every target.'
                : 'Automatically includes all states listed after the target.'}
        </p>
      )}
      {states.length > 0 && (
        <div className="source-picker">
          {(states.length > 5 || query) && (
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
          <div className="source-list">
            {matches.map((s) => (
              <label key={s.id} title={s.code + ' · ' + s.name} className="source-choice">
                <input
                  type="checkbox"
                  disabled={following}
                  checked={!selected || selected.has(s.id)}
                  aria-label={s.code + ' ' + s.name}
                  onChange={(e) => commit(updateSources(doc, item, [s.id], e.target.checked))}
                />
                <span className="code truncate">{s.code}</span>
                <span className="truncate">{s.name}</span>
              </label>
            ))}
            {!matches.length && <p className="helper">No matching states</p>}
          </div>
        </div>
      )}
      {!following && count === states.length && (
        <label className="scope-future">
          <input
            type="checkbox"
            checked={!selected}
            onChange={(e) =>
              commit(setSources(doc, item, e.target.checked ? undefined : states.map((s) => s.id)))
            }
          />
          Include new states automatically
        </label>
      )}
      {!following && (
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
