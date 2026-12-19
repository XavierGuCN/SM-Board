import React, { useState } from 'react'
import {
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignHorizontalSpaceBetween,
  AlignVerticalSpaceBetween,
  Group,
  Ungroup,
  ChevronRight,
} from 'lucide-react'
import { arrangeSelection, groupSelection, selectedGroup } from './arrange.js'
import './arrange.css'
import { defaultShape } from './model'
import { idsOf } from './editing'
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

export function selectionActions({ doc, selection, commit, notify }) {
  const ids = idsOf(selection)
  const selected = new Set(ids)
  const states = doc.states.filter((s) => selected.has(s.id))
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
    if (next !== doc) commit(next)
    else notify?.('The selected states already match this layout.')
  }
  function regroup(ungroup) {
    const next = groupSelection(doc, ids, ungroup)
    if (next === doc) return
    commit(next)
    notify?.(ungroup ? 'States ungrouped' : 'Created ' + next.groups.at(-1).name)
  }
  const reference = states.find((state) => state.id === selection.referenceId)
  return {
    states,
    reference,
    shape: shapes.size === 1 ? [...shapes][0] : null,
    setShape,
    group,
    grouped,
    arrange,
    regroup,
  }
}

export function AlignmentGrid({ reference, arrange, menu }) {
  return (
    <>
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
  const { states, reference, shape, setShape, group, grouped, arrange, regroup } = selectionActions({
    doc,
    selection,
    commit,
    notify,
  })
  return (
    <>
      <section className="form-group arrange">
        <AlignmentGrid reference={reference} arrange={arrange} />
        <div className="section-heading arrange-spacing">
          <h3>Distribute evenly</h3>
        </div>
        <div className="arrange-grid arrange-pair" role="group" aria-label="Distribute evenly">
          {spacing.map(([key, label, Icon]) => (
            <button
              className="arrange-action"
              key={key}
              aria-label={'Distribute ' + label.toLowerCase()}
              disabled={states.length < 3}
              onClick={() => arrange(key)}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
        {states.length < 3 && <p className="arrange-hint">Select at least 3 states to space them evenly.</p>}
        <ShapePicker value={shape} onChange={setShape} />
      </section>
      <section className="form-group arrange">
        {group && <GroupName key={group.id} doc={doc} group={group} commit={commit} />}
        <div className={'arrange-groups' + (group ? ' named' : '')}>
          {!group && (
            <button
              className="outline-btn"
              title="Group (Ctrl+G)"
              aria-keyshortcuts="Control+G Meta+G"
              disabled={states.length < 2}
              onClick={() => regroup(false)}
            >
              <Group size={16} />
              Group
            </button>
          )}
          {grouped && (
            <button
              className="outline-btn"
              title="Ungroup (Ctrl+Shift+G)"
              aria-keyshortcuts="Control+Shift+G Meta+Shift+G"
              onClick={() => regroup(true)}
            >
              <Ungroup size={16} />
              Ungroup
            </button>
          )}
        </div>
      </section>
      <section className="form-group arrange">
        <div className="section-heading">
          <h3>Selected states</h3>
          <span className="count">{states.length}</span>
        </div>
        {states.map((s) => (
          <div className="state-row" key={s.id}>
            <button
              className="nav-state"
              title={s.code + ' · ' + s.name}
              onClick={() => choose({ kind: 'state', id: s.id })}
            >
              <span className="code truncate">{s.code}</span>
              <span className="state-list-name truncate">{s.name}</span>
              <ChevronRight className="push" size={14} />
            </button>
          </div>
        ))}
      </section>
    </>
  )
}
