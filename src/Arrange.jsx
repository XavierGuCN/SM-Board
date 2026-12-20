import React, { useRef, useState } from 'react'
import {
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignHorizontalSpaceBetween,
  AlignVerticalSpaceBetween,
  LayoutArrowDown,
  Group,
  Ungroup,
  ChevronRight,
} from 'lucide-react'
import { arrangeSelection, groupSelection, selectedGroup } from './arrange.js'
import './arrange.css'
import { defaultShape } from './model'
import { idsOf } from './editing'
import { transitionPriorities } from './priorities.js'
import { ShapePicker } from './Shape'

const align = [
  ['left', 'Left', AlignStartVertical],
  ['center', 'Center', AlignCenterVertical],
  ['right', 'Right', AlignEndVertical],
  ['top', 'Top', AlignStartHorizontal],
  ['middle', 'Middle', AlignCenterHorizontal],
  ['bottom', 'Bottom', AlignEndHorizontal],
]
export const spacing = [
  ['horizontal', 'Horizontally', AlignHorizontalSpaceBetween],
  ['vertical', 'Vertically', AlignVerticalSpaceBetween],
]

function GroupName({ doc, group, commit }) {
  const [value, setValue] = useState(null)
  function validate(name) {
    if (!name.trim()) return 'Enter a group name.'
    if (/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(name)) return 'Use a single line for the group name.'
    if (doc.groups.some((g) => g.id !== group.id && g.name === name.trim()))
      return 'This group name is already in use.'
  }
  function update(name) {
    setValue(name)
    if (validate(name) || name.trim() === group.name) return
    const groups = doc.groups.map((g) => (g.id === group.id ? { ...g, name: name.trim() } : g))
    commit({ ...doc, groups }, 'group-name-' + group.id)
  }
  const error = value === null ? '' : validate(value)
  return (
    <>
      <label className="label" htmlFor="group-name">
        Group name
      </label>
      <input
        className="field"
        id="group-name"
        aria-label="Group name"
        maxLength={80}
        value={value ?? group.name}
        onChange={(e) => update(e.target.value)}
        onBlur={() => setValue(null)}
        aria-invalid={!!error}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
        }}
      />
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

function FrameColor({ label, color, disabled, onChange }) {
  return (
    <label className="frame-color code" title={label}>
      <span style={{ backgroundColor: disabled ? 'transparent' : (color ?? 'var(--soft)') }} />
      {disabled ? 'None' : (color?.toUpperCase() ?? 'Theme')}
      <input
        type="color"
        aria-label={label}
        disabled={disabled}
        value={color ?? '#888888'}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}

function GroupFrame({ doc, group, commit }) {
  const { border = 'dashed', borderColor, fill } = group
  const previousFill = useRef()
  const custom = group.border !== undefined || borderColor !== undefined || fill !== undefined
  function update(change, picker) {
    const groups = doc.groups.map((g) => (g.id === group.id ? { ...g, ...change } : g))
    commit({ ...doc, groups }, picker && group.id + '-' + picker)
  }
  function reset() {
    previousFill.current = undefined
    update({ border: undefined, borderColor: undefined, fill: undefined })
  }
  function toggleFill() {
    if (fill !== 'none') previousFill.current = fill
    update({ fill: fill === 'none' ? previousFill.current : 'none' })
  }
  return (
    <div className="group-appearance">
      <div className="section-heading">
        <h3>Group frame</h3>
        <button className="text-btn push" disabled={!custom} aria-label="Reset group style" onClick={reset}>
          Reset
        </button>
      </div>
      <div className="frame-lines" role="radiogroup" aria-label="Group border">
        {['solid', 'dashed', 'dotted', 'none'].map((style) => (
          <label key={style}>
            <input
              type="radio"
              name="group-border"
              checked={border === style}
              onChange={() => update({ border: style === 'dashed' ? undefined : style })}
            />
            <span>
              <i style={{ borderTopStyle: style }} />
              {style[0].toUpperCase() + style.slice(1)}
            </span>
          </label>
        ))}
      </div>
      <div className="frame-property">
        Border color
        <FrameColor
          label="Group border color"
          color={borderColor}
          disabled={border === 'none'}
          onChange={(borderColor) => update({ borderColor }, 'borderColor')}
        />
      </div>
      <div className="frame-property">
        <label>
          <input type="checkbox" aria-label="Group fill" checked={fill !== 'none'} onChange={toggleFill} />
          Fill color
        </label>
        <FrameColor
          label="Group fill color"
          color={fill === 'none' ? undefined : fill}
          disabled={fill === 'none'}
          onChange={(fill) => update({ fill }, 'fill')}
        />
      </div>
    </div>
  )
}

// Ranks belong to outgoing transitions. One selected global box can have
// several ranks, or none before it is connected to a destination.
function mixedItems(doc, selected, states) {
  const items = new Map(states.map((s) => [s.id, s]))
  const ranks = new Map()
  const priorities = transitionPriorities(doc)
  for (const edge of doc.transitions) {
    if (!selected.has(edge.from) || items.has(edge.from)) continue
    if (!ranks.has(edge.from)) ranks.set(edge.from, [])
    ranks.get(edge.from).push(priorities.get(edge.id).label)
  }
  for (const box of doc.texts) {
    if (!selected.has(box.id) || box.role === 'note') continue
    items.set(box.id, {
      kind: 'text',
      id: box.id,
      code: ranks.get(box.id)?.join(', ') || 'Global',
      name: box.text.trim() || 'Global condition',
    })
  }
  return [...selected].map((id) => items.get(id)).filter(Boolean)
}

export function selectionActions({ doc, selection, commit, notify }) {
  const ids = idsOf(selection)
  const selected = new Set(ids)
  const states = doc.states.filter((s) => selected.has(s.id))
  const statesOnly = states.length === selected.size
  const items = statesOnly ? states : mixedItems(doc, selected, states)
  const shapes = new Set(states.map((s) => s.shape || defaultShape))
  function setShape(shape) {
    if (shapes.size === 1 && shapes.has(shape)) return
    commit({ ...doc, states: doc.states.map((s) => (selected.has(s.id) ? { ...s, shape } : s)) })
  }
  const groups = doc.groups || []
  const group = selectedGroup(groups, selected)
  const grouped = groups.some((g) => g.ids.some((id) => selected.has(id)))
  function arrange(action) {
    const next = arrangeSelection(doc, ids, action, selection.referenceId)
    if (next !== doc) return commit(next)
    const noun = statesOnly || action === 'auto' ? 'states' : 'items'
    notify?.('The selected ' + noun + ' already match this layout.')
  }
  function regroup(ungroup) {
    const next = groupSelection(doc, ids, ungroup)
    if (next === doc) return
    commit(next)
    notify?.(ungroup ? 'States ungrouped' : 'Created ' + next.groups.at(-1).name)
  }
  const reference = items.find((item) => item.id === selection.referenceId)
  return {
    items,
    statesOnly,
    canAutoLayout: states.length >= 2,
    reference,
    shape: shapes.size === 1 ? [...shapes][0] : null,
    setShape,
    group,
    grouped,
    arrange,
    regroup,
  }
}

export function AlignmentGrid({ reference, arrange, canAutoLayout, menu }) {
  return (
    <>
      {canAutoLayout && (
        <>
          <button
            className={menu ? undefined : 'outline-btn auto-layout'}
            role={menu ? 'menuitem' : undefined}
            title="Arrange selected states vertically with space for transition conditions"
            onClick={() => arrange('auto')}
          >
            <LayoutArrowDown size={16} />
            Auto layout
          </button>
          {menu && <hr />}
        </>
      )}
      <div className="section-heading">
        <h3>Align</h3>
        {reference && (
          <span className="align-reference truncate" title={reference.name}>
            to {reference.code}
          </span>
        )}
      </div>
      <div className="arrange-grid" role="group" aria-label="Align">
        {align.map(([key, label, Icon]) => (
          <button
            className="arrange-action"
            role={menu ? 'menuitem' : undefined}
            key={key}
            aria-label={'Align ' + label.toLowerCase()}
            onClick={() => arrange(key)}
          >
            <Icon size={17} />
            {label}
          </button>
        ))}
      </div>
    </>
  )
}

export function Arrange({ doc, selection, commit, choose, notify }) {
  const { items, statesOnly, canAutoLayout, reference, shape, setShape, group, grouped, arrange, regroup } =
    selectionActions({
      doc,
      selection,
      commit,
      notify,
    })
  const ungroup = (
    <button
      className="outline-btn"
      title="Ungroup (Ctrl+Shift+G)"
      aria-keyshortcuts="Control+Shift+G Meta+Shift+G"
      onClick={() => regroup(true)}
    >
      <Ungroup size={16} />
      Ungroup
    </button>
  )
  return (
    <>
      {group && (
        <section className="form-group arrange" key={group.id}>
          <GroupName doc={doc} group={group} commit={commit} />
          <GroupFrame doc={doc} group={group} commit={commit} />
          <div className="arrange-groups named">{ungroup}</div>
        </section>
      )}
      <section className="form-group arrange">
        <AlignmentGrid canAutoLayout={canAutoLayout} reference={reference} arrange={arrange} />
        <div className="section-heading arrange-spacing">
          <h3>Distribute evenly</h3>
        </div>
        <div className="arrange-grid arrange-pair" role="group" aria-label="Distribute evenly">
          {spacing.map(([key, label, Icon]) => (
            <button
              className="arrange-action"
              key={key}
              aria-label={'Distribute ' + label.toLowerCase()}
              disabled={items.length < 3}
              onClick={() => arrange(key)}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
        {items.length < 3 && (
          <p className="arrange-hint">
            Select at least 3 {statesOnly ? 'states' : 'items'} to space them evenly.
          </p>
        )}
        {statesOnly && <ShapePicker value={shape} onChange={setShape} />}
      </section>
      {statesOnly && !group && (
        <section className="form-group arrange">
          <div className="arrange-groups">
            <button
              className="outline-btn"
              title="Group (Ctrl+G)"
              aria-keyshortcuts="Control+G Meta+G"
              disabled={items.length < 2}
              onClick={() => regroup(false)}
            >
              <Group size={16} />
              Group
            </button>
            {grouped && ungroup}
          </div>
        </section>
      )}
      <section className="form-group arrange">
        <div className="section-heading">
          <h3>{statesOnly ? 'Selected states' : 'Selected items'}</h3>
          <span className="count">{items.length}</span>
        </div>
        {items.map(({ id, code, name, kind }) => (
          <div className="state-row" key={id}>
            <button
              className="nav-state"
              title={code + ' · ' + name}
              onClick={() => choose({ kind: kind || 'state', id })}
            >
              <span className="code truncate">{code}</span>
              <span className="state-list-name truncate">{name}</span>
              <ChevronRight className="push" size={14} />
            </button>
          </div>
        ))}
      </section>
    </>
  )
}
