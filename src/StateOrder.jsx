import React, { useState } from 'react'
import { Check, ChevronUp, ChevronDown } from 'lucide-react'
import { isAutoCode, numberByPosition } from './numbering'
import { moveState, moveWithKeys, useOrderDrag } from './order'
import './state-order.css'

export function StateOrder({ doc, close, save }) {
  const [draft, setDraft] = useState(() => {
    // Keep the original labels visible until the first move in a legacy list.
    if (!doc.states.every(isAutoCode) || !doc.states.some((s) => s.code === 'S0')) return doc
    const states = numberByPosition(doc.states)
    return states === doc.states ? doc : { ...doc, states, useStateOrder: true }
  })
  const [arrange, setArrange] = useState(false)
  const move = (id, index) => setDraft((prev) => moveState(prev, id, index))
  const drag = useOrderDrag(draft.states, move)
  const changed = draft.states.some((s, i) => doc.states[i].id !== s.id || doc.states[i].code !== s.code)
  function step(e, id, index) {
    const row = e.currentTarget.parentElement
    move(id, index)
    requestAnimationFrame(() => row.scrollIntoView({ block: 'nearest' }))
  }
  return (
    <div className="order-form">
      <p className="helper">
        Drag rows or use the arrows to reorder states. State numbers follow the new order, starting at S0.
      </p>
      <div className="order-list" ref={drag.container} role="list" aria-label="State order list">
        {draft.states.map((s, i) => (
          <div key={s.id} role="listitem" className="order-row">
            <button
              className="order-entry"
              {...drag.bind(s.id)}
              onKeyDown={(e) => moveWithKeys(e, draft, s.id, move)}
              title={s.code + ' · ' + s.name + ' · Drag or press Alt + ↑ / ↓ to reorder'}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            >
              <span className="order-index">{i}</span>
              <span className="code truncate order-code">{s.code}</span>
              <span className="code truncate order-name">{s.name}</span>
              {s.id === doc.initial && <span className="order-start">Initial</span>}
            </button>
            <button
              className="small-icon order-arrow"
              aria-label={`Move ${s.code} up`}
              title="Move up"
              disabled={i === 0}
              onClick={(e) => step(e, s.id, i - 1)}
            >
              <ChevronUp size={16} />
            </button>
            <button
              className="small-icon order-arrow"
              aria-label={`Move ${s.code} down`}
              title="Move down"
              disabled={i === draft.states.length - 1}
              onClick={(e) => step(e, s.id, i + 1)}
            >
              <ChevronDown size={16} />
            </button>
          </div>
        ))}
      </div>
      <button className="check-row" role="checkbox" aria-checked={arrange} onClick={() => setArrange(!arrange)}>
        <span className="checkbox">{arrange && <Check size={13} />}</span>
        Arrange vertically in this order
      </button>
      <div className="actions">
        <button className="text-btn order-reset" disabled={!changed} onClick={() => setDraft(doc)}>
          Reset
        </button>
        <div className="push" />
        <button className="outline-btn" onClick={close}>
          Cancel
        </button>
        <button className="primary" disabled={!changed && !arrange} onClick={() => save(draft, arrange)}>
          Apply order
        </button>
      </div>
    </div>
  )
}

export function PositionField({ doc, item, commit }) {
  if (doc.states.length < 2) return null
  const index = doc.states.findIndex((s) => s.id === item.id)
  return (
    <label className="state-order-select">
      State order
      <select
        className="field"
        aria-label="State order"
        value={index}
        onChange={(e) => commit(moveState(doc, item.id, Number(e.target.value)))}
      >
        {doc.states.map((_, i) => (
          <option key={i} value={i}>
            {i}
          </option>
        ))}
      </select>
      <span>0–{doc.states.length - 1}</span>
    </label>
  )
}
