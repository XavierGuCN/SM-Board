import React, { useLayoutEffect, useMemo, useState } from 'react'
import {
  Binary,
  Check,
  Plus,
  ArrowLeft,
  ArrowRight,
  PanelRightClose,
  Rows3,
  MoveRight,
  GitMerge,
  AlignVerticalSpaceAround,
  MessageSquareText,
  Highlighter,
  SlidersHorizontal,
  Trash2,
  Tags,
  Search,
  X,
  Table2,
  ChevronRight,
} from 'lucide-react'
import { conditionSummary, isUnconfirmedClock } from './conditionText.js'
import { numberByPosition } from './numbering'
import { StateIdField } from './StateNumber'
import { orderedRules, priorityMode, rulesForState } from './priorities.js'
import { applyVerticalGap } from './geometry'
import {
  defaultVerticalGap,
  maxVerticalGap,
  priorityModes,
  editStateNumber,
  toggled,
  toggleSignal,
  toggleAllSignals,
} from './model'
import './state-color.css'
import './state-encoding.css'
import { encodingModes, resolveEncoding } from './stateEncoding.js'
import './condition-display.css'
import './shapes.css'
import { ShapePicker } from './Shape'
import { NoteField, NoteForm } from './NoteForm'
import { AnchorFields } from './AnchorFields'
import { ConditionFields } from './ConditionFields'
import { editRemark } from './annotations'
import { moveState, moveWithKeys, useOrderDrag, moveSignal, useSignalOrder } from './order'
import EdgeForm from './EdgeForm'
import OutputPreset, { OutputAction } from './OutputPreset'
import { outputAction } from './outputAction.js'
import { ActionHighlight, useOutputMark } from './ActionHighlight'
import { JunctionArrows, useGlobalBadges } from './DisplayPreferences'
import {
  initialOutput,
  isComplex,
  isCounter,
  presetOptions,
  setOutputNote,
  setOutputValue,
} from './outputBehavior.js'
import { Arrange } from './Arrange.jsx'

function Switch({ active, label, toggle, disabled, title, children }) {
  return (
    <button
      className="switch-row"
      aria-label={label}
      role="switch"
      aria-checked={active}
      onClick={toggle}
      disabled={disabled}
      title={title}
    >
      {children}
      {label}
      <span className="switch-track">
        <span />
      </span>
    </button>
  )
}

function DisplayMode({ label, icon, mode, autoHint, change, prefix, modes = priorityModes }) {
  return (
    <div className="switch-row priority-control" role="group" aria-label={label}>
      {icon}
      {label}
      <div className="priority-modes">
        {Object.entries(modes).map(([value, name]) => (
          <button
            key={value}
            aria-label={prefix && label + ' ' + name}
            aria-pressed={mode === value}
            title={value === 'auto' ? autoHint : undefined}
            onClick={() => mode !== value && change(value)}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}

function ConditionDisplay({ doc, commit }) {
  const badges = useGlobalBadges()
  const mode = priorityMode(doc)
  return (
    <>
      <Switch
        label="Show conditions"
        active={doc.showLabels !== false}
        toggle={() => commit({ ...doc, showLabels: doc.showLabels === false })}
      >
        <Tags />
      </Switch>
      <div className="condition-appearance">
        <label>
          <input
            type="checkbox"
            aria-label="Condition background"
            checked={doc.labelBackground !== false}
            onChange={(e) => commit({ ...doc, labelBackground: e.target.checked })}
          />
          Background
        </label>
        <label>
          <input
            type="checkbox"
            aria-label="Condition border"
            checked={doc.labelBorder === true}
            onChange={(e) => commit({ ...doc, labelBorder: e.target.checked })}
          />
          Border
        </label>
      </div>
      <DisplayMode
        label="Priorities"
        icon={
          <span className="code priority-label" aria-hidden="true">
            P1
          </span>
        }
        mode={mode}
        autoHint="Show priorities for multiple outgoing transitions, including global conditions"
        change={(priorityMode) => commit({ ...doc, priorityMode })}
      />
      <Switch
        label="Show global badges"
        active={mode !== 'off' && badges.enabled}
        toggle={badges.toggle}
        disabled={mode === 'off'}
        title={mode === 'off' ? 'Set Priorities to Auto or Always to show global badges' : undefined}
      >
        <span className="code priority-label" aria-hidden="true">
          G1
        </span>
      </Switch>
    </>
  )
}

function GapControl({ doc, commit, notify }) {
  const apply = (event) => {
    event.preventDefault()
    const gap = event.currentTarget.elements.gap.valueAsNumber
    commit(applyVerticalGap(doc, gap))
    notify('Vertical gap set to ' + gap + ' px')
  }
  return (
    <form className="gap-control" onSubmit={apply}>
      <label htmlFor="vertical-gap">
        <AlignVerticalSpaceAround size={17} />
        Vertical gap
      </label>
      <input
        id="vertical-gap"
        key={doc.verticalGap}
        name="gap"
        className="field code"
        type="number"
        defaultValue={doc.verticalGap ?? defaultVerticalGap}
        min={0}
        max={maxVerticalGap}
        required
      />
      <span>px</span>
      <button className="outline-btn" title="Apply the same gap between rows, keeping columns in place">
        Apply
      </button>
    </form>
  )
}

export function DisplayOptions({ doc, commit, showFlow, toggleFlow, manage, signalDrag, notify }) {
  const highlight = React.useContext(ActionHighlight)
  const arrows = React.useContext(JunctionArrows)
  const all = doc.visible.length === doc.signals.length
  return (
    <>
      <section className="toggles">
        <Switch
          label="Show notes"
          active={doc.showNotes}
          toggle={() => commit({ ...doc, showNotes: !doc.showNotes })}
        >
          <MessageSquareText />
        </Switch>
        <ConditionDisplay doc={doc} commit={commit} />
        <DisplayMode
          label="Junction markers"
          icon={<GitMerge />}
          modes={{ dot: 'Dot', arrow: 'Arrow' }}
          mode={arrows.enabled ? 'arrow' : 'dot'}
          change={arrows.toggle}
        />
        <Switch label="Flow animation" active={showFlow} toggle={toggleFlow}>
          <MoveRight />
        </Switch>
        {manage ? (
          <DisplayMode
            label="Block guides"
            icon={<Rows3 />}
            mode={doc.showBlocks === 'auto' ? 'auto' : doc.showBlocks ? 'always' : 'off'}
            autoHint="Show block guides only while dragging states"
            change={(mode) => commit({ ...doc, showBlocks: mode === 'auto' ? 'auto' : mode === 'always' })}
            prefix
          />
        ) : (
          <Switch
            label="Show block guides"
            active={doc.showBlocks === true}
            toggle={() => commit({ ...doc, showBlocks: doc.showBlocks !== true })}
          >
            <Rows3 />
          </Switch>
        )}
        {manage && <GapControl {...{ doc, commit, notify }} />}
      </section>
      {(manage || !!doc.signals.length) && (
        <section className="signal-section" ref={signalDrag?.container}>
          <div className="section-heading">
            <h3>Output signals</h3>
            <span className="count">{doc.signals.length}</span>

            <div className="push" />
            {!!doc.signals.length && (
              <button className="text-btn" onClick={() => commit(toggleAllSignals(doc, !all))}>
                {all ? 'Clear all' : 'Select all'}
              </button>
            )}
            {manage && (
              <button
                className="small-icon"
                title="Add signal"
                aria-label="Add signal"
                onClick={() => manage('new')}
              >
                <Plus size={17} />
              </button>
            )}
          </div>
          <Switch label="Mark Changes" active={highlight.enabled} toggle={highlight.toggle}>
            <Highlighter />
          </Switch>
          {doc.signals.map((sig) => {
            const checked = doc.visible.includes(sig.id)
            return (
              <div className="signal-row" key={sig.id}>
                <button
                  role="checkbox"
                  aria-label={sig.name}
                  aria-checked={checked}
                  {...signalDrag?.bind(sig.id)}
                  title={[
                    sig.description || sig.name,
                    signalDrag?.sortable && 'Drag or press Alt + ↑ / ↓ to reorder',
                  ]
                    .filter(Boolean)
                    .join('\n')}
                  onClick={() => commit(toggleSignal(doc, sig.id))}
                >
                  <span className="checkbox">{checked && <Check size={13} strokeWidth="3" />}</span>
                  <span className="code truncate">{sig.name}</span>
                  {isCounter(sig) && <small className="counter-tag">Counter</small>}
                </button>
                {manage && (
                  <button
                    className="signal-edit"
                    aria-label={'Edit signal ' + sig.name}
                    title="Edit signal"
                    onClick={() => manage(sig.id)}
                  >
                    <span>
                      {sig.width} {sig.width === 1 ? 'bit' : 'bits'}
                    </span>
                    <span>Edit</span>
                  </button>
                )}
              </div>
            )
          })}
          {!doc.signals.length && (
            <p className="empty-copy">Add signals, then choose which ones to show on the diagram.</p>
          )}
          {manage && (
            <button className="outline-btn secondary-action signal-table" onClick={() => manage(null)}>
              <Table2 size={16} />
              Manage signals
            </button>
          )}
        </section>
      )}
    </>
  )
}

function Settings({
  doc,
  commit,
  choose,
  manage,
  locate,
  openOrder,
  openEncoding,
  notify,
  showFlow,
  toggleFlow,
}) {
  const reorder = (id, index) => commit(moveState(doc, id, index))
  const drag = useOrderDrag(doc.states, reorder)
  const signalDrag = useSignalOrder(doc, (id, index) => commit(moveSignal(doc, id, index)))
  const numbered = numberByPosition(doc.states)
  const encoding = useMemo(() => resolveEncoding(doc), [doc.states, doc.encoding])
  const [search, setSearch] = useState(null)
  const query = search?.trim().toLowerCase()
  const sortable = doc.states.length > 1 && !query
  const list = doc.states.filter(
    (s) => !query || [s.code, s.name].some((value) => value.toLowerCase().includes(query)),
  )
  return (
    <>
      <DisplayOptions {...{ doc, commit, showFlow, toggleFlow, manage, notify, signalDrag }} />
      <section className="state-section" ref={drag.container}>
        <div className="section-heading">
          <h3>States</h3>
          <span className="count">{doc.states.length}</span>
          <div className="push" />
          {numbered !== doc.states && (
            <button
              className="text-btn"
              title="Update all state numbers to match list order"
              onClick={() => {
                commit({ ...doc, states: numbered, useStateOrder: true })
                notify('States renumbered in list order. You can undo this.')
              }}
            >
              Renumber
            </button>
          )}
          {sortable && (
            <button
              className="text-btn"
              onClick={openOrder}
              aria-label="Reorder states"
              title="Reorder states"
            >
              Reorder
            </button>
          )}
          <button
            className="small-icon"
            onClick={() => setSearch(search === null ? '' : null)}
            aria-label={search === null ? 'Search states' : 'Close search'}
            title={search === null ? 'Search states' : 'Close search'}
          >
            {search === null ? <Search size={16} /> : <X size={16} />}
          </button>
        </div>
        {openEncoding && (
          <button className="encoding-trigger" aria-label="State Encoding" onClick={() => openEncoding()}>
            <Binary size={16} />
            State Encoding
            <span>
              {encodingModes[encoding.mode]} ·{' '}
              {encoding.valid ? encoding.width + (encoding.width === 1 ? ' bit' : ' bits') : 'Invalid'}
            </span>
            <ChevronRight size={14} />
          </button>
        )}
        {search !== null && (
          <input
            autoFocus
            type="search"
            className="field state-search"
            placeholder="Search by ID or name"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
        {list.map((s) => {
          const hidden = !doc.showNotes || doc.hiddenNotes.includes(s.id)
          return (
            <div className="state-row" key={s.id}>
              <button
                onClick={() => {
                  choose({ kind: 'state', id: s.id })
                  locate(s.id)
                }}
                className="nav-state"
                {...(sortable && {
                  ...drag.bind(s.id),
                  onKeyDown: (e) => moveWithKeys(e, doc, s.id, reorder),
                  'aria-keyshortcuts': 'Alt+ArrowUp Alt+ArrowDown',
                })}
                title={
                  s.code +
                  ' · ' +
                  s.name +
                  (sortable ? '. Drag or press Alt + ↑ / ↓ to reorder and renumber states.' : '')
                }
              >
                <span className="code truncate">{s.code}</span>
                <span className="state-list-name truncate">{s.name}</span>
              </button>
              {s.note && (
                <button
                  className={'small-icon note-eye' + (hidden ? ' visible' : '')}
                  aria-label={(hidden ? 'Show note for ' : 'Hide note for ') + s.code}
                  title={(hidden ? 'Show note for ' : 'Hide note for ') + s.code}
                  onClick={() =>
                    commit({
                      ...doc,
                      showNotes: true,
                      hiddenNotes: doc.showNotes
                        ? toggled(doc.hiddenNotes, s.id)
                        : doc.states.filter((t) => t.id !== s.id).map((t) => t.id),
                    })
                  }
                >
                  {hidden ? 'Show note' : 'Hide note'}
                </button>
              )}
            </div>
          )
        })}
        {list.length === 0 && (
          <p className="empty-copy">
            {search ? 'No matching states' : 'Double-click the canvas to add a state.'}
          </p>
        )}
      </section>
    </>
  )
}

const swatches = [
  ['Mist blue', '#90b8df'],
  ['Lavender', '#b3a4df'],
  ['Rose', '#da98ae'],
  ['Apricot', '#e7ab88'],
  ['Wheat', '#e3c77c'],
  ['Sage green', '#9ec4a0'],
  ['Teal', '#80bfbf'],
]

function StateColor({ tint, patch }) {
  const [typed, setTyped] = useState(null)
  const current = tint?.toLowerCase()
  const invalid = typed !== null && !/^#?[\da-f]{6}$/i.test(typed.trim())
  function choose(value, group) {
    setTyped(null)
    if (value !== current) patch({ tint: value }, group)
  }
  function type(value) {
    setTyped(value)
    const digits = value.trim().replace(/^#/, '').toLowerCase()
    if (/^[\da-f]{6}$/.test(digits) && '#' + digits !== current) patch({ tint: '#' + digits }, 'hex')
  }
  return (
    <div className="state-color" role="group" aria-label="State color">
      <div className="label-row">
        <label htmlFor="state-hex">State color</label>
        <div className="tint-field">
          <label
            className="tint-picker"
            title="Custom state color"
            style={{ backgroundColor: current ?? '#888888' }}
          >
            <input
              type="color"
              aria-label="Custom state color"
              value={current ?? '#888888'}
              onChange={(e) => choose(e.target.value, 'picker')}
            />
          </label>
          <input
            id="state-hex"
            className="code"
            aria-label="State color HEX"
            autoComplete="off"
            spellCheck={false}
            placeholder="#RRGGBB"
            value={typed ?? current ?? ''}
            aria-invalid={invalid}
            aria-describedby={invalid ? 'tint-error' : undefined}
            onChange={(e) => type(e.target.value)}
            onBlur={() => setTyped(null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && !invalid) e.currentTarget.blur()
            }}
          />
        </div>
      </div>
      <div className="tint-options">
        <button
          className="tint-reset"
          title="Reset color"
          aria-label="Reset color"
          aria-pressed={!tint}
          onClick={() => choose(undefined)}
        >
          Reset
        </button>
        {swatches.map(([name, color]) => (
          <button
            key={color}
            className="tint-swatch"
            title={name + ' ' + color}
            aria-label={name}
            aria-pressed={current === color}
            onClick={() => choose(color)}
          >
            <span style={{ backgroundColor: color }} />
          </button>
        ))}
      </div>
      {invalid && (
        <p className="err" id="tint-error" role="alert">
          Enter a six-digit hex color, such as #90b8df.
        </p>
      )}
    </div>
  )
}

function Outgoing({ doc, item, choose }) {
  const rules = orderedRules(doc)
  const outgoing = item.code
    ? rulesForState(rules, item.id)
    : rules.filter(({ edge }) => edge.from === item.id)
  if (!outgoing.length) return null
  const targets = new Map(doc.states.map((s) => [s.id, s]))
  return (
    <section className="form-group">
      <div className="section-heading">
        <h3>Outgoing transitions</h3>
        <span className="count">{outgoing.length}</span>
      </div>
      {outgoing.map(({ edge, box, priority }) => {
        const target = targets.get(edge.to)
        const oneClock = isUnconfirmedClock(edge, box)
        const condition = conditionSummary(edge, box)
        const hold = box && edge.to === item.id
        return (
          <button
            key={edge.id}
            className="route-row priority-row"
            title={`${priority}${hold ? ' · Global hold ·' : ''} ${condition} → ${target.code} · ${target.name}`}
            onClick={() => choose({ kind: 'edge', id: edge.id })}
          >
            <span className="count">{priority}</span>
            <span className="route-summary">
              <span className="truncate code" style={oneClock ? { color: 'var(--muted)' } : undefined}>
                {condition}
              </span>
              <span className="route-target">
                {hold ? <span>Global hold</span> : <ArrowRight size={13} />}
                <span className="truncate code">{target.code}</span>
                <span className="truncate">{target.name}</span>
              </span>
            </span>
            <ChevronRight size={14} />
          </button>
        )
      })}
    </section>
  )
}

function StateForm({ doc, item, commit, remove, manage, choose, locate, editNote, saveProject }) {
  const getMark = useOutputMark()
  const signalDrag = useSignalOrder(doc, (id, index) => commit(moveSignal(doc, id, index)))
  const [typed, setTyped] = useState(null)
  const patch = (data, group) =>
    commit(
      { ...doc, states: doc.states.map((s) => (s.id === item.id ? { ...s, ...data } : s)) },
      group ? item.id + '-' + group : undefined,
    )
  const nameError = (name) =>
    !name.trim()
      ? 'Enter a state name.'
      : doc.states.some((s) => s.id !== item.id && s.name === name.trim())
        ? 'This name is already in use.'
        : ''
  const hidden = doc.hiddenNotes.includes(item.id)
  const [codeError, setCodeError] = useState('')
  function updateCode(value, save = false, saveAs = false) {
    try {
      const next = editStateNumber(doc, item, value)
      setCodeError('')
      const snapshot = next === doc ? doc : commit(next)
      if (save) saveProject(snapshot, saveAs)
      return true
    } catch (error) {
      setCodeError(error.message)
      return false
    }
  }
  function updateName(v) {
    setTyped(v)
    if (!nameError(v) && v.trim() !== item.name) patch({ name: v.trim(), autoName: false }, 'name')
  }
  return (
    <>
      <section className="form-group">
        <StateIdField
          states={doc.states}
          item={item}
          onEdit={() => setCodeError('')}
          onCommit={updateCode}
          error={codeError}
        />
        {codeError && (
          <p className="err" role="alert">
            {codeError}
          </p>
        )}
        <label className="label name-label" htmlFor="state-name">
          State name
        </label>
        <div className="form-row">
          <input
            id="state-name"
            aria-label="State name"
            spellCheck={false}
            className="field code"
            value={typed ?? item.name}
            onChange={(e) => updateName(e.target.value)}
            maxLength={128}
            onBlur={() => setTyped(null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
            }}
          />
        </div>
        {typed !== null && nameError(typed) && <p className="err">{nameError(typed)}</p>}
        <button
          className="check-row"
          role="checkbox"
          aria-label="Initial state"
          aria-checked={doc.initial === item.id}
          disabled={doc.initial === item.id}
          title={
            doc.initial === item.id
              ? 'To change the initial state, select another state and check this option.'
              : 'Set as initial state'
          }
          onClick={() => commit({ ...doc, initial: item.id })}
        >
          <span className="checkbox">{doc.initial === item.id && <Check size={13} strokeWidth="3" />}</span>
          Initial state
        </button>
        <ShapePicker value={item.shape} onChange={(shape) => patch({ shape })} />
        <StateColor tint={item.tint} patch={patch} />
        <NoteField
          kind="state"
          item={item}
          editNote={editNote}
          onChange={(note) => commit(editRemark(doc, item.id, note), item.id + '-note')}
        >
          <button
            className="text-btn"
            aria-label="Toggle note"
            title={hidden || !doc.showNotes ? 'Show note for this state' : 'Hide note for this state'}
            onClick={() =>
              commit({
                ...doc,
                showNotes: true,
                hiddenNotes: doc.showNotes
                  ? toggled(doc.hiddenNotes, item.id)
                  : doc.states.filter((t) => t.id !== item.id).map((t) => t.id),
              })
            }
          >
            {hidden || !doc.showNotes ? 'Show' : 'Hide'}
          </button>
        </NoteField>
        <AnchorFields remark {...{ doc, item, commit, choose, locate }} />
      </section>
      <section className="form-group" ref={signalDrag.container}>
        <div className="section-heading">
          <h3>Outputs</h3>
          {signalDrag.sortable && <span className="signal-sort-hint">Drag to reorder</span>}
          <div className="push" />
          <button className="text-btn" onClick={() => manage(null)}>
            Manage
          </button>
        </div>
        {doc.signals.map((sig) => {
          const value = item.values[sig.id] ?? initialOutput(sig)
          const action = outputAction(doc, item, sig)
          const mark = getMark(sig, value, action)
          const note = item.outputNotes?.[sig.id] ?? ''
          const label = sig.name + ' output'
          const update = (edit, text) =>
            commit(
              { ...doc, states: doc.states.map((s) => (s.id === item.id ? edit(s, sig.id, text) : s)) },
              item.id + (edit === setOutputNote ? '-behavior-' : '-value-') + sig.id,
            )
          const change = (text) => update(setOutputValue, text)
          return (
            <div
              key={sig.id}
              className="value-row"
              data-expanded={value.length > (action ? 5 : 11) || value.includes('\n') || undefined}
            >
              <button
                className="output-name"
                aria-label={'Edit output for ' + sig.name}
                {...signalDrag.bind(sig.id)}
                title={
                  sig.name +
                  (signalDrag.sortable
                    ? '\nDrag or press Alt + ↑ / ↓ to reorder signals for all states.'
                    : '')
                }
                onClick={(event) => event.currentTarget.nextElementSibling.querySelector('textarea').focus()}
              >
                <span className="code truncate">{sig.name}</span>
                {isCounter(sig) && <small className="counter-tag">Counter</small>}
              </button>
              <div className="output-entry">
                <OutputAction action={action} mark={mark} />
                <textarea
                  data-marked={mark === 'value' || undefined}
                  rows={Math.min(value.split('\n').length, 6)}
                  className="field code"
                  aria-label={label}
                  spellCheck={false}
                  value={value}
                  title={value || 'Hold'}
                  placeholder="Hold"
                  maxLength={4096}
                  onChange={(e) => change(e.target.value)}
                />
                <OutputPreset label={label} options={presetOptions(sig)} value={value} onChange={change} />
              </div>
              {isComplex(value) && (
                <textarea
                  className="field behavior-note"
                  aria-label={sig.name + ' behavior note'}
                  rows={Math.min(6, Math.max(2, note.split('\n').length))}
                  maxLength={4096}
                  placeholder="Describe behavior for the code comment"
                  value={note}
                  onChange={(e) => update(setOutputNote, e.target.value)}
                />
              )}
            </div>
          )
        })}
        {!doc.signals.length && (
          <button className="outline-btn" onClick={() => manage('new')}>
            <Plus size={14} />
            Add signal
          </button>
        )}
      </section>
      <Outgoing doc={doc} item={item} choose={choose} />
      <button className="remove-btn" onClick={remove}>
        <Trash2 size={15} />
        Delete state
      </button>
    </>
  )
}

function TextForm({ doc, item, commit, remove, choose }) {
  function update(text) {
    const texts = doc.texts.map((t) => (t.id === item.id ? { ...t, text } : t))
    commit({ ...doc, texts }, item.id + '-text')
  }
  return (
    <>
      <section className="form-group">
        <label className="label" htmlFor="text-condition">
          Global condition
        </label>
        <textarea
          id="text-condition"
          className="field code"
          aria-label="Global condition"
          rows={3}
          maxLength={4096}
          spellCheck={false}
          placeholder="Enter a condition"
          value={item.text}
          onChange={(e) => update(e.target.value)}
        />
        <ConditionFields {...{ doc, item, commit }} />
      </section>
      <Outgoing doc={doc} item={item} choose={choose} />
      <section className="form-group">
        <AnchorFields {...{ doc, item, commit }} />
      </section>
      <button className="remove-btn" onClick={remove}>
        <Trash2 size={15} />
        Delete condition
      </button>
    </>
  )
}

export default function Sidebar(props) {
  const { doc, selection, choose, collapse, focusKey } = props
  const inspector = {
    multi: {
      form: Arrange,
      title:
        selection?.kind === 'multi' && doc.texts?.some((t) => selection.ids.includes(t.id))
          ? 'Align and distribute'
          : 'Align and group',
    },
    state: { items: doc.states, form: StateForm, title: 'State properties', field: 'state-code' },
    edge: { items: doc.transitions, form: EdgeForm, title: 'Transition properties', field: 'edge-label' },
    text: { items: doc.texts ?? [], form: TextForm, title: 'Global condition', field: 'text-condition' },
  }[selection?.kind]
  const item = selection?.kind === 'multi' ? selection : inspector?.items.find((i) => i.id === selection.id)
  const Form = item?.role === 'note' ? NoteForm : item ? inspector.form : Settings
  useLayoutEffect(() => {
    if (focusKey && item && inspector.field) {
      const field = document.getElementById(inspector.field)
      field?.focus()
      field?.select()
      if (inspector.field === 'edge-label')
        field?.closest('.edge-details')?.scrollIntoView({ block: 'nearest' })
    }
  }, [focusKey])
  return (
    <aside className="sidebar">
      <div className="side-header">
        {item ? (
          <button
            className="small-icon"
            title="Back to display settings"
            aria-label="Back to display settings"
            onClick={() => choose(null, true)}
          >
            <ArrowLeft size={18} />
          </button>
        ) : (
          <SlidersHorizontal size={18} />
        )}
        <h2>
          {item?.role === 'note'
            ? item.noteFor
              ? 'Note properties'
              : 'Text box properties'
            : item
              ? inspector.title
              : 'Display settings'}
        </h2>
        <button
          className="small-icon fold"
          onClick={collapse}
          title="Collapse sidebar"
          aria-label="Collapse sidebar"
        >
          <PanelRightClose size={17} />
        </button>
      </div>
      <div
        className="scroll-area"
        key={
          selection?.kind === 'multi'
            ? 'multi'
            : selection?.label
              ? 'label-' + selection.id
              : selection?.id || 'view'
        }
      >
        <Form {...props} item={item} />
      </div>
      {!item && (
        <div className="side-footer">
          <span>
            {doc.states.length} {doc.states.length === 1 ? 'state' : 'states'}
          </span>
          <span>
            {doc.transitions.length} {doc.transitions.length === 1 ? 'transition' : 'transitions'}
          </span>
        </div>
      )}
    </aside>
  )
}
