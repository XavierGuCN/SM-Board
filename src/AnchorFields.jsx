import React from 'react'
import { ChevronRight } from 'lucide-react'
import { setRemarkMode, setTextAnchor } from './annotations.js'
import './anchors.css'

const modes = [
  ['hover', 'Hover'],
  ['anchored', 'Anchored'],
  ['free', 'Free'],
]

export function AnchorFields({ doc, item, commit, remark = false, choose, locate }) {
  const box = remark ? doc.texts.find((t) => t.noteFor === item.id) : item
  const mode = !box ? 'hover' : box.anchor ? 'anchored' : 'free'
  const label = remark ? 'Note position' : 'Position'

  function change(next) {
    if (next === mode) return
    if (remark) commit(setRemarkMode(doc, item.id, next))
    else commit(setTextAnchor(doc, item.id, next === 'anchored' ? item.noteFor : null))
  }

  return (
    <>
      <div className="label-row">
        <span>{label}</span>
        {remark && box && (
          <button
            className="text-btn remark-format"
            onClick={() => {
              choose({ kind: 'text', id: box.id })
              locate(box.id)
            }}
          >
            Style note
            <ChevronRight size={13} />
          </button>
        )}
      </div>
      <div className="note-border anchor-modes" role="group" aria-label={label}>
        {modes.map(([key, name]) =>
          key === 'hover' && !remark ? null : (
            <button
              key={key}
              aria-pressed={mode === key}
              disabled={key === 'anchored' && !doc.states.length}
              onClick={() => change(key)}
            >
              {name}
            </button>
          ),
        )}
      </div>
      {mode === 'anchored' && (
        <label className="anchor-target">
          Anchor to
          <select
            className="field"
            aria-label="Anchor to"
            value={box.anchor.id}
            onChange={(e) => commit(setTextAnchor(doc, box.id, e.target.value))}
          >
            {doc.states.map((state) => (
              <option key={state.id} value={state.id}>
                {state.code} · {state.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {mode === 'hover' ? (
        <p className="helper text-connect-hint">
          Hover over the state to read its note. Click the note icon to edit.
        </p>
      ) : (
        <p className="helper text-connect-hint">
          {!doc.states.length
            ? 'Add a state to use it as an anchor.'
            : mode === 'anchored'
              ? 'Moves with the anchor state. Drag to adjust the offset.'
              : 'Stays in place when states move. Drag to reposition.'}
        </p>
      )}
    </>
  )
}
