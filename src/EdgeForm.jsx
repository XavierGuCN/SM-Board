import React, { useMemo } from 'react'
import { ArrowDownUp, Trash2 } from 'lucide-react'
import { transitionPriorities, movePriority } from './priorities'
import { changedEdge, reversePatch } from './editing'
import { editableLabel, oneClockLabel } from './conditionText.js'
import { edgeDetails } from './geometry'
import { junctionPreference, setJunction } from './junctions.js'
import { LineChoices, changeLineStyle } from './LineChoices'
import { NoteField } from './NoteForm'
import { GlobalTarget, RtlCondition } from './ConditionFields'

const ports = { auto: 'Auto', top: 'Top', right: 'Right', bottom: 'Bottom', left: 'Left' }
const routes = {
  auto: 'Auto',
  horizontal: 'Horizontal',
  vertical: 'Vertical',
  above: 'Route above',
  below: 'Route below',
  left: 'Route left',
  right: 'Route right',
}

function JunctionFields({ junction, nodes, apply }) {
  const { dx, dy, edgeIds, disabled, manual, incoming } = junction
  const owner = junction.to ?? junction.from
  const target = junction.preference?.anchor?.id ?? owner
  const state = (id) => nodes.find((n) => n.id === id)
  function offset(axis, value) {
    const initial = String(Number(value.toFixed(3)))
    const [positive, negative] = axis === 'X' ? ['right', 'left'] : ['bottom', 'top']
    return (
      <label>
        {axis}
        <input
          key={initial}
          aria-label={(incoming ? 'Merge junction ' : 'Junction ') + axis + ' offset'}
          className="field code"
          type="number"
          step="any"
          min={junction.side === positive ? 10 : -1e8}
          max={junction.side === negative ? -10 : 1e8}
          defaultValue={initial}
          onBlur={({ currentTarget: field }) => {
            const next = field.valueAsNumber
            if (!Number.isFinite(next) || !field.validity.valid || next === Number(initial)) {
              field.value = initial
              return
            }
            apply(
              junctionPreference(junction, state(target), axis === 'X' ? next : dx, axis === 'Y' ? next : dy),
            )
          }}
          onKeyDown={(event) => {
            if (!['Enter', 'Escape'].includes(event.key)) return
            event.preventDefault()
            event.stopPropagation()
            if (event.key === 'Escape') event.currentTarget.value = initial
            event.currentTarget.blur()
          }}
        />
        <span>px</span>
      </label>
    )
  }
  return (
    <section className="form-group junction-fields">
      <div className="junction-heading">
        <label>
          <input
            type="checkbox"
            checked={!disabled}
            onChange={(e) => apply(e.target.checked ? null : { disabled: true })}
          />
          {incoming ? 'Merge junction' : 'Shared junction'}
        </label>
        <button className="text-btn" disabled={!manual || disabled} onClick={() => apply(null)}>
          {incoming ? 'Reset merge' : 'Reset junction'}
        </button>
      </div>
      {!disabled && (
        <>
          <label className="anchor-target">
            Anchor to
            <select
              className="field"
              aria-label={incoming ? 'Merge junction anchor' : 'Junction anchor'}
              value={target}
              onChange={(e) => apply(junctionPreference(junction, state(e.target.value)))}
            >
              {nodes
                .filter((n) => n.kind !== 'text')
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.code} · {n.name}
                    {n.id === owner ? ' (port)' : ''}
                  </option>
                ))}
            </select>
          </label>
          <div className="junction-offsets">
            {junction.trunkAxis !== 'x' && offset('X', dx)}
            {junction.trunkAxis !== 'y' && offset('Y', dy)}
          </div>
        </>
      )}
      <p className="edge-help">
        {edgeIds.length} {incoming ? 'transitions end' : 'branches start'} at this port.
        {!disabled && ' Shift-drag a junction onto a state to anchor it.'}
        {junction.trunkAxis
          ? ' The offset moves the whole trunk.'
          : !disabled && ' X and Y are measured from the port.'}
      </p>
    </section>
  )
}

function LineStyle({ item, patch, selectStyle, canStraighten }) {
  const style = item.style || 'auto'
  const fixedPort = [item.fromPort, item.toPort].some((side) => side && side !== 'auto')
  return (
    <section className="form-group line-style">
      <div className="label">Line style</div>
      <div className="line-choices" role="group" aria-label="Line style">
        <LineChoices item={item} canStraighten={canStraighten} onSelect={selectStyle} />
      </div>
      {style === 'auto' && !fixedPort && (
        <label className="auto-route">
          Routing
          <select
            className="field"
            aria-label="Routing"
            value={item.route || 'auto'}
            onChange={(e) => patch({ route: e.target.value })}
          >
            {Object.entries(routes)
              .filter(([id]) => item.from !== item.to || ['auto', 'above', 'below'].includes(id))
              .map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </select>
        </label>
      )}
      {style === 'auto' && item.from !== item.to && (
        <p className="edge-help">
          Lines bend at right angles unless the endpoints align and the path is clear. Drag a segment to adjust
          the path.
        </p>
      )}
      {style === 'curve' && (
        <>
          <div className="label-row">
            <label htmlFor="curvature">Curvature</label>
            <output className="code">{item.controls ? 'Manual' : (item.curvature ?? 50)}</output>
            <button className="text-btn" onClick={() => selectStyle('curve')}>
              Reset curve
            </button>
          </div>
          <input
            id="curvature"
            aria-label="Curvature"
            type="range"
            min="-300"
            max="300"
            value={item.curvature ?? 50}
            onChange={(e) => patch({ curvature: Number(e.target.value), controls: undefined }, 'curve')}
          />
          <p className="edge-help">Use the slider or drag the two control points on the canvas.</p>
        </>
      )}
      {style === 'polyline' && (
        <>
          <div className="label-row">
            <span>Drag a segment</span>
            <button
              className="text-btn"
              disabled={!canStraighten && !item.tracks && !item.bends}
              onClick={() => selectStyle('polyline')}
            >
              Reset path
            </button>
          </div>
          <p className="edge-help">
            Move horizontal segments up or down and vertical segments left or right. Endpoints stay fixed.
          </p>
        </>
      )}
      {style === 'straight' && (
        <p className="edge-help">
          {item.from === item.to
            ? 'Self-loops wrap around the state.'
            : 'Drag the midpoint to turn this line into a polyline.'}
        </p>
      )}
    </section>
  )
}

export default function EdgeForm({ doc, item, commit, remove, choose, selection, editNote }) {
  const texts = (doc.texts ?? []).filter((t) => t.role !== 'note')
  const fromText = texts.find((t) => t.id === item.from)
  const { junctions, canStraighten, nodes } = useMemo(() => edgeDetails(doc, item.id), [doc, item.id])
  const priorities = transitionPriorities(doc)
  const priority = priorities.get(item.id)
  const { siblings, rank } = priority
  const patch = (data, group) =>
    commit(changedEdge(doc, item.id, data), group ? item.id + '-' + group : undefined)
  const details = (
    <section className="form-group edge-details">
      <label className="stack">
        Transition condition
        <textarea
          rows={3}
          id="edge-label"
          aria-label="Transition condition"
          className="field code"
          value={editableLabel(item)}
          placeholder={
            item.rtlCondition?.trim()
              ? 'Optional diagram text'
              : fromText?.text?.trim() || fromText?.rtlCondition?.trim()
                ? 'Optional edge condition'
                : oneClockLabel
          }
          maxLength={4096}
          spellCheck={false}
          onChange={(e) => patch({ label: e.target.value, oneClockConfirmed: undefined }, 'label')}
        />
      </label>
      <RtlCondition
        item={item}
        update={(rtlCondition) => patch({ rtlCondition, oneClockConfirmed: undefined }, 'rtl')}
      />
      {item.labelRatio !== undefined && (
        <div className="label-position">
          <span>Label position · {Math.round(item.labelRatio * 100)}%</span>
          <button
            className="text-btn"
            aria-label="Reset label position"
            title="Restore automatic label placement"
            onClick={() => patch({ labelRatio: undefined })}
          >
            Reset
          </button>
        </div>
      )}
      <label className="stack">
        Transition priority
        <select
          className="field code"
          aria-label="Transition priority"
          value={rank}
          onChange={(e) => commit(movePriority(doc, priority, Number(e.target.value)))}
        >
          {siblings.map((edge, i) => (
            <option key={edge.id} value={i + 1}>
              {priorities.get(edge.id).label}
              {i === 0 ? ' (highest)' : ''}
            </option>
          ))}
        </select>
      </label>
      {fromText && <p className="edge-help">Global conditions share one priority order. G1 is highest.</p>}
      <NoteField kind="edge" item={item} editNote={editNote} onChange={(note) => patch({ note }, 'note')} />
    </section>
  )
  return (
    <>
      {selection?.label && details}
      {fromText && (
        <section className="form-group">
          <button
            className="outline-btn condition-jump"
            onClick={() => choose({ kind: 'text', id: fromText.id })}
          >
            Edit sources
            <span className="truncate">
              {fromText.sourceMode === 'following'
                ? 'All following states'
                : fromText.sourceIds === undefined
                  ? 'All states'
                  : fromText.sourceIds.length
                    ? fromText.sourceIds.length + ' selected'
                    : 'No sources'}
            </span>
          </button>
        </section>
      )}
      {junctions.map((junction) => (
        <JunctionFields
          key={junction.key}
          junction={junction}
          nodes={nodes}
          apply={(preference) => commit(setJunction(doc, junction, preference))}
        />
      ))}
      <LineStyle
        item={item}
        patch={patch}
        canStraighten={canStraighten}
        selectStyle={(style) => commit(changeLineStyle(doc, item, style, canStraighten))}
      />
      <section className="form-group edge-ends">
        {['from', 'to'].map((key) => {
          const start = key === 'from'
          const port = key + 'Port',
            ratio = key + 'Ratio'
          const name = start ? 'Start' : 'End'
          const position = item[port] || 'auto'
          const percent = Math.round((item[ratio] ?? 0.5) * 100)
          return (
            <div key={key} className="edge-end">
              <div className="end-pair">
                {!start && fromText ? (
                  <GlobalTarget
                    doc={doc}
                    item={fromText}
                    commit={commit}
                    to={item.to}
                    onChange={(to) => patch({ to, route: 'auto' })}
                  />
                ) : (
                  <label className="stack">
                    {start ? (fromText ? 'Global condition' : 'Source state') : 'Target state'}
                    <select
                      aria-label={start ? 'Source state' : 'Target state'}
                      className="field code"
                      value={item[key]}
                      onChange={(e) => patch({ [key]: e.target.value, route: 'auto' })}
                    >
                      {doc.states.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} · {s.name}
                        </option>
                      ))}
                      {start && texts.length > 0 && (
                        <optgroup label="Global condition">
                          {texts.map((t, i) => (
                            <option key={t.id} value={t.id}>
                              Global condition {i + 1} ·{' '}
                              {t.text.trim().replace(/\s+/g, ' ') || 'No condition entered'}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </label>
                )}
                <label className="stack">
                  {name} side
                  <select
                    aria-label={name + ' side'}
                    className="field"
                    value={position}
                    onChange={(e) => patch({ [port]: e.target.value, [ratio]: undefined, route: 'auto' })}
                  >
                    {Object.entries(ports).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {position !== 'auto' && (
                <label className="port-range">
                  <span>{['top', 'bottom'].includes(position) ? 'From left' : 'From top'}</span>
                  <input
                    aria-label={name + ' offset'}
                    type="range"
                    min="0"
                    max="100"
                    value={percent}
                    onChange={(e) => patch({ [ratio]: Number(e.target.value) / 100 }, ratio)}
                  />
                  <span className="code">{percent}%</span>
                </label>
              )}
            </div>
          )
        })}
        <p className="edge-help">
          Drag the open start handle or filled end handle to change the connection point or state.
        </p>
        {!fromText && item.from !== item.to && (
          <button className="outline-btn" onClick={() => patch(reversePatch(item))}>
            <ArrowDownUp size={14} />
            Reverse direction
          </button>
        )}
      </section>
      {!selection?.label && details}
      <button className="remove-btn" onClick={remove}>
        <Trash2 size={15} />
        Delete transition
      </button>
    </>
  )
}
