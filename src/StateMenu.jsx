import React, { useState } from 'react'
import { ChevronDown, Group, Shapes, Trash2, Ungroup } from 'lucide-react'
import { AlignmentGrid, selectionActions, spacing } from './Arrange'
import { ShapePicker } from './Shape'
import { CanvasMenu } from './CanvasMenu'

export function StateMenu({ at, close, remove, ...props }) {
  const [expanded, setExpanded] = useState(false)
  const { items, statesOnly, canAutoLayout, reference, shape, setShape, group, grouped, arrange, regroup } =
    selectionActions(props)
  const multi = items.length > 1
  const noun = statesOnly ? 'states' : 'items'
  function run(action) {
    return (...args) => {
      close()
      action(...args)
    }
  }
  return (
    <CanvasMenu at={at} close={close} className="state-menu" label={multi ? 'Selected ' + noun : 'State'}>
      {multi && (
        <>
          <AlignmentGrid menu canAutoLayout={canAutoLayout} reference={reference} arrange={run(arrange)} />
          <hr />
          {spacing.map(([key, label, Icon]) => (
            <button
              key={key}
              role="menuitem"
              disabled={items.length < 3}
              title={items.length < 3 ? 'Select at least 3 ' + noun : undefined}
              onClick={run(() => arrange(key))}
            >
              <Icon size={16} />
              {'Distribute ' + label.toLowerCase()}
            </button>
          ))}
          <hr />
        </>
      )}
      {multi && statesOnly && (
        <>
          <button role="menuitem" disabled={!!group} onClick={run(() => regroup(false))}>
            <Group size={16} />
            Group
          </button>
          <button role="menuitem" disabled={!grouped} onClick={run(() => regroup(true))}>
            <Ungroup size={16} />
            Ungroup
          </button>
          <hr />
        </>
      )}
      {statesOnly && (
        <>
          <button role="menuitem" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            <Shapes size={16} />
            Change shape
            <ChevronDown className="push" size={15} />
          </button>
          {expanded && <ShapePicker menu value={shape} onChange={run(setShape)} />}
        </>
      )}
      <button role="menuitem" className="menu-delete" onClick={run(remove)}>
        <Trash2 size={16} />
        Delete
      </button>
    </CanvasMenu>
  )
}
