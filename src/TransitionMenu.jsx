import React from 'react'
import { Check, RotateCcw, Trash2 } from 'lucide-react'
import { CanvasMenu } from './CanvasMenu'
import { changeLineStyle, LineChoices } from './LineChoices'
import { transitionPriorities } from './priorities'

function SharedLine({ doc, ids, selected, choose }) {
  const codes = new Map(doc.states.map((s) => [s.id, s.code]))
  const priorities = transitionPriorities(doc)
  const members = new Set(ids)
  return (
    <select
      className="field"
      aria-label="Transition on shared line"
      value={selected}
      onChange={(e) => choose(e.target.value)}
    >
      {doc.transitions
        .filter((e) => members.has(e.id))
        .map((e) => (
          <option key={e.id} value={e.id}>
            {codes.get(e.from) ?? 'Global'} → {codes.get(e.to)} · {priorities.get(e.id).label}
          </option>
        ))}
    </select>
  )
}

export function TransitionMenu({ at, close, doc, commit, remove, choose, canStraighten }) {
  const item = doc.transitions.find((edge) => edge.id === at.selection.id)
  if (!item) return null
  function selectStyle(style) {
    close()
    commit(changeLineStyle(doc, item, style, canStraighten))
  }
  return (
    <CanvasMenu at={at} close={close} className="edge-menu" label="Transition">
      {at.edgeIds?.length > 1 && <SharedLine doc={doc} ids={at.edgeIds} selected={item.id} choose={choose} />}
      <LineChoices item={item} menu canStraighten={canStraighten} onSelect={selectStyle} />
      <hr />
      <button role="menuitem" onClick={() => selectStyle('auto')}>
        <RotateCcw size={16} />
        Restore automatic routing
        {!item.style && (!item.route || item.route === 'auto') && <Check className="push" size={15} />}
      </button>
      <hr />
      <button
        role="menuitem"
        className="menu-delete"
        onClick={() => {
          close()
          remove()
        }}
      >
        <Trash2 size={16} />
        Delete
      </button>
    </CanvasMenu>
  )
}
