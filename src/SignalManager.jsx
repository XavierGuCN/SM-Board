import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CircleAlert, Columns3, Download, Info, Plus, Rows3, Trash2, X } from 'lucide-react'
import { uid } from './model.js'
import { moveState, moveWithKeys, useOrderDrag, moveVisibleSignal, useSignalOrder } from './order.js'
import SignalFilter, { useSignalView } from './SignalFilter'
import OutputPreset, { OutputAction } from './OutputPreset'
import { useOutputMark } from './ActionHighlight'
import { outputAction } from './outputAction.js'
import { exportCSV } from './files.js'
import {
  initialOutput,
  isComplex,
  isCounter,
  presetOptions,
  removeOutput,
  setOutputNote,
  setOutputValue,
} from './outputBehavior.js'
import './signal-manager.css'

const RESET_PRESETS = ['0', '1'].map((value) => ({ value, label: value }))
const types = { all: 'All', counter: 'FSM Counter', output: 'FSM Output' }
const signalType = (signal) => (isCounter(signal) ? 'counter' : 'output')

function blankSignal(type = 'output') {
  return {
    name: '',
    ...(type === 'counter' ? { kind: 'counter', width: 16 } : { width: 1 }),
    defaultValue: '0',
    color: '#888888',
    description: '',
  }
}

function SignalType({ value, change, counts }) {
  return (
    <div className={counts ? 'sm-type-tabs' : 'sm-axis sm-type-picker'} role="group" aria-label="Signal type">
      {Object.entries(types).map(([kind, label]) =>
        kind === 'all' && !counts ? null : (
          <button
            type="button"
            key={kind}
            aria-label={label}
            aria-pressed={value === kind}
            onClick={() => change(kind)}
          >
            {label}
            {counts && <span>{counts[kind]}</span>}
          </button>
        ),
      )}
    </div>
  )
}

function saveSignal(doc, signal) {
  if (signal.id) {
    const toOutput = !isCounter(signal) && doc.signals.some((s) => s.id === signal.id && isCounter(s))
    const states = toOutput
      ? doc.states.map((s) =>
          s.values[signal.id]?.trim() === 'Unused' ? setOutputValue(s, signal.id, 'Hold') : s,
        )
      : doc.states
    return { ...doc, states, signals: doc.signals.map((s) => (s.id === signal.id ? signal : s)) }
  }
  const id = uid()
  return {
    ...doc,
    signals: [...doc.signals, { ...signal, id }],
    visible: [...doc.visible, id],
    states: doc.states.map((s) => setOutputValue(s, id, initialOutput(signal))),
  }
}

function removeSignal(doc, id) {
  return {
    ...doc,
    signals: doc.signals.filter((s) => s.id !== id),
    visible: doc.visible.filter((key) => key !== id),
    states: doc.states.map((s) => removeOutput(s, id)),
  }
}

// A free-form value is always editable, even when it's outside the common presets.
function ValueInput({ label, value, action, mark, fallback, options, onChange, fieldId }) {
  const selected = options.find((item) => item.value === value)
  return (
    <div
      className="sm-value"
      data-expanded={value.length > 8 || value.includes('\n') ? (selected ? 'preset' : 'text') : undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.querySelector('textarea').focus()
      }}
    >
      <OutputAction action={action} mark={mark} />
      <textarea
        data-marked={mark === 'value' || undefined}
        rows={Math.min(value.split('\n').length, 6)}
        aria-label={label}
        id={fieldId}
        autoComplete="off"
        spellCheck={false}
        maxLength={4096}
        title={selected?.label || value || fallback}
        value={value}
        placeholder={fallback}
        onFocus={(e) => {
          if (!value.includes('\n')) e.target.select()
        }}
        onChange={(e) => onChange(e.target.value)}
      />
      <OutputPreset {...{ label, options, value, onChange }} />
    </div>
  )
}

const ValueCell = memo(function ValueCell({
  name,
  stateId,
  signalId,
  value,
  action,
  mark,
  note,
  options,
  change,
}) {
  return (
    <td data-state-id={stateId} data-signal-id={signalId} tabIndex={-1}>
      <ValueInput
        label={name}
        value={value}
        action={action}
        mark={mark}
        fallback="Hold"
        options={options}
        onChange={(text) => change(stateId, signalId, setOutputValue, text)}
      />
      {isComplex(value) && (
        <textarea
          className="sm-behavior-note"
          aria-label={name + ' behavior note'}
          rows={Math.min(6, Math.max(2, note.split('\n').length))}
          maxLength={4096}
          placeholder="Describe behavior for the code comment"
          title="Shown as a TODO comment in generated code"
          value={note}
          onChange={(e) => change(stateId, signalId, setOutputNote, e.target.value)}
        />
      )}
    </td>
  )
})

function Matrix({ doc, signals, columns, setDoc, edit, clearFilter, readOnly, type, empty }) {
  const getMark = useOutputMark()
  const move = (id, index) => setDoc((prev) => moveState(prev, id, index))
  const drag = useOrderDrag(doc.states, move, !columns)
  const signalDrag = useSignalOrder(
    doc,
    (id, index) => setDoc((prev) => moveVisibleSignal(prev, signals, id, index)),
    columns,
    signals,
  )
  const change = useCallback(
    (stateId, signalId, update, value) => {
      setDoc((prev) => ({
        ...prev,
        states: prev.states.map((s) => (s.id === stateId ? update(s, signalId, value) : s)),
      }))
    },
    [setDoc],
  )

  if (empty) {
    return (
      <div className="sm-empty">
        <strong>{type === 'counter' ? 'No FSM counters yet' : 'No output signals yet'}</strong>
        {!readOnly && (
          <button type="button" className="sm-btn" onClick={() => edit(blankSignal(type))}>
            <Plus size={16} /> Add signal
          </button>
        )}
      </div>
    )
  }
  if (!signals.length) {
    return (
      <div className="sm-empty">
        <strong>No signals selected</strong>
        <button type="button" className="sm-btn" onClick={clearFilter}>
          Show all signals
        </button>
      </div>
    )
  }
  function stateHeader(s) {
    const sortable = !readOnly && doc.states.length > 1
    const keys = columns ? 'Alt+ArrowUp Alt+ArrowDown' : 'Alt+ArrowLeft Alt+ArrowRight'
    const hint = columns ? 'Drag vertically or press Alt + ↑ / ↓' : 'Drag horizontally or press Alt + ← / →'
    return (
      <th
        key={s.id}
        scope={columns ? 'row' : 'col'}
        className="sm-state-header"
        {...(sortable && drag.bind(s.id))}
        tabIndex={sortable ? 0 : undefined}
        aria-keyshortcuts={sortable ? keys : undefined}
        title={s.code + ' · ' + s.name + (sortable ? '\n' + hint + ' to reorder states' : '')}
        onKeyDown={sortable ? (e) => moveWithKeys(e, doc, s.id, move, !columns) : undefined}
      >
        <b className="sm-state">{s.code}</b>
        <span className="sm-state-name">{s.name}</span>
      </th>
    )
  }
  function signalHeader(signal) {
    const Tag = readOnly ? 'span' : 'button'
    const hint = columns ? 'Drag horizontally or press Alt + ← / →' : 'Drag vertically or press Alt + ↑ / ↓'
    return (
      <th key={signal.id} scope={columns ? 'col' : 'row'} className="sm-signal-header">
        <Tag
          className="sm-name"
          {...(!readOnly && {
            ...signalDrag.bind(signal.id),
            type: 'button',
            onClick: () => edit(signal),
            'aria-label': 'Edit signal ' + signal.name,
          })}
          title={[
            readOnly ? signal.name : 'Click to edit ' + signal.name,
            types[signalType(signal)] + ' · Reset value: ' + signal.defaultValue,
            signal.resetCondition && 'Reset condition: ' + signal.resetCondition,
            !readOnly && signalDrag.sortable && hint + ' to reorder signals',
            signal.description,
          ]
            .filter(Boolean)
            .join('\n')}
        >
          <span>
            <b>{signal.name}</b>
            <small>
              {isCounter(signal) && 'Counter · '}
              {signal.width} {signal.width === 1 ? 'bit' : 'bits'}
              {signal.description && ' · ' + signal.description}
            </small>
          </span>
        </Tag>
      </th>
    )
  }
  const rows = columns ? doc.states : signals
  const cols = columns ? signals : doc.states
  return (
    <div className="sm-scroll" key={columns ? 'cols' : 'rows'}>
      <table className="sm-matrix" aria-label="Outputs by state">
        <thead ref={columns ? signalDrag.container : drag.container}>
          <tr>
            <th scope="col">{columns ? 'State' : 'Signal'}</th>
            {cols.map(columns ? signalHeader : stateHeader)}
            {!cols.length && (
              <th scope="col">{readOnly ? 'No states' : 'Add states to the canvas to edit outputs.'}</th>
            )}
          </tr>
        </thead>
        <tbody ref={columns ? drag.container : signalDrag.container}>
          {!rows.length && (
            <tr>
              <td colSpan={cols.length + 1}>
                {readOnly ? 'No states' : 'Add states to the canvas to edit outputs.'}
              </td>
            </tr>
          )}
          {rows.map((row) => (
            <tr key={row.id}>
              {columns ? stateHeader(row) : signalHeader(row)}
              {!cols.length && <td>—</td>}
              {cols.map((col) => {
                const state = columns ? row : col
                const signal = columns ? col : row
                const value = state.values[signal.id] ?? initialOutput(signal)
                const action = outputAction(doc, state, signal)
                const mark = getMark(signal, value, action)
                const note = state.outputNotes?.[signal.id] ?? ''
                if (readOnly)
                  return (
                    <td key={col.id} className="sm-static-value" data-marked={mark === 'value' || undefined}>
                      <OutputAction action={action} mark={mark} />
                      {value || 'Hold'}
                      {isComplex(value) && note && <small className="sm-behavior-note">{note}</small>}
                    </td>
                  )
                return (
                  <ValueCell
                    key={col.id}
                    stateId={state.id}
                    signalId={signal.id}
                    name={state.name + ' · ' + signal.name}
                    value={value}
                    action={action}
                    mark={mark}
                    note={note}
                    options={presetOptions(signal)}
                    change={change}
                  />
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function SignalEditor({ signal, signals, form, setForm, direct, onSubmit, onRemove, onCancel }) {
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const customWidth = useRef(false)
  const counter = isCounter(form)
  const defaultLabel = counter ? 'Reset value' : 'Default value'
  const changingType = signal.id && isCounter(signal) !== counter
  const set = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    setError('')
    setDeleting(false)
  }
  const setType = (kind) => {
    if (kind === signalType(form)) return
    if (!signal.id && !customWidth.current) set('width', blankSignal(kind).width)
    set('kind', kind === 'output' && !signal.kind ? undefined : kind)
  }
  const submit = (e) => {
    e.preventDefault()
    if (deleting) return
    const name = form.name.trim()
    const width = Number(form.width)
    if (!name || /[\t\r\n]/.test(name)) return setError('Enter a signal name without tabs or line breaks.')
    if (signals.some((s) => s.id !== signal.id && s.name === name))
      return setError('A signal with this name already exists.')
    if (!Number.isInteger(width) || width < 1 || width > 64)
      return setError('Enter a whole number from 1 to 64 for the bit width.')
    const next = { ...form, name, width, defaultValue: form.defaultValue.trim() ? form.defaultValue : '0' }
    if (!counter || !next.resetCondition?.trim()) delete next.resetCondition
    if (!next.kind) delete next.kind
    onSubmit(next)
  }

  return (
    <form
      className="sm-form"
      onSubmit={submit}
      noValidate
      autoComplete="off"
      onKeyDown={(e) => {
        if (deleting && e.key === 'Escape') {
          e.preventDefault()
          setDeleting(false)
        }
      }}
    >
      <div className="sm-fields">
        <SignalType value={signalType(form)} change={setType} />
        <label className="sm-field">
          Signal name
          <input
            autoFocus
            spellCheck={false}
            placeholder="Signal name"
            maxLength={128}
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
          />
        </label>
        <div className="sm-pair">
          <label className="sm-field">
            Bit width
            <input
              type="number"
              min={1}
              max={64}
              step={1}
              value={form.width}
              onChange={(e) => {
                customWidth.current = true
                set('width', e.target.value)
              }}
            />
          </label>
          <div className="sm-field">
            <label htmlFor="sm-default">{defaultLabel}</label>
            <ValueInput
              fieldId="sm-default"
              label={defaultLabel}
              value={form.defaultValue}
              fallback="0"
              options={RESET_PRESETS}
              onChange={(v) => set('defaultValue', v)}
            />
          </div>
        </div>
        <p className="sm-explain">
          {counter
            ? 'New states default to Hold. Set each action in the table.'
            : 'Used on reset and as the initial value in new states.'}
        </p>
        {counter && (
          <div className="sm-field sm-condition">
            <label htmlFor="sm-reset-condition">Reset condition</label>
            <textarea
              id="sm-reset-condition"
              aria-describedby="sm-reset-hint"
              rows={1}
              spellCheck={false}
              placeholder="Optional, e.g. reset_counter"
              maxLength={4096}
              value={form.resetCondition ?? ''}
              onChange={(e) => set('resetCondition', e.target.value)}
            />
            <span className="sm-explain" id="sm-reset-hint">
              A synchronous reset takes priority over state actions.
            </span>
          </div>
        )}
        {changingType && (
          <p className="sm-type-warning">
            <CircleAlert size={15} />
            {counter
              ? 'Existing values will stay unchanged. Review the actions for each state.'
              : 'Unused becomes Hold. Review Increment and Reset actions. The counter reset condition will be removed.'}
          </p>
        )}
        <label className="sm-field">
          Description
          <textarea
            rows={2}
            maxLength={1024}
            placeholder="Optional"
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
          />
        </label>
      </div>
      {error && !deleting && (
        <p className="sm-error" role="alert">
          <CircleAlert size={15} />
          {error}
        </p>
      )}
      {deleting ? (
        <footer className="sm-footer sm-confirm">
          <p role="alert">Delete “{signal.name}” and its values in every state?</p>
          <button type="button" className="sm-btn" onClick={() => setDeleting(false)}>
            Keep
          </button>
          <button type="button" className="sm-btn sm-danger" onClick={onRemove}>
            Delete
          </button>
        </footer>
      ) : (
        <footer className="sm-footer">
          {signal.id && (
            <button type="button" className="sm-btn sm-remove" onClick={() => setDeleting(true)}>
              <Trash2 size={15} />
              Delete signal
            </button>
          )}
          <button type="button" className="sm-btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="sm-btn sm-primary">
            {signal.id ? (direct ? 'Save' : 'Apply to table') : 'Add signal'}
          </button>
        </footer>
      )}
    </form>
  )
}

function DiscardChanges({ editing, cancel, discard }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="sm-dialog sm-compact"
      aria-labelledby="sm-discard-title"
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        cancel()
      }}
    >
      <div className="sm-footer sm-confirm">
        <p id="sm-discard-title">
          {editing ? 'Discard changes to this signal?' : 'Discard unsaved changes to the output table?'}
        </p>
        <button type="button" className="sm-btn" onClick={cancel}>
          Keep editing
        </button>
        <button type="button" className="sm-btn sm-danger" onClick={discard}>
          Discard changes
        </button>
      </div>
    </dialog>
  )
}

// Matrix edits are immutable. Compare only changed rows so that typing a
// value and then restoring it does not leave a false unsaved warning.
function changedRows(rows, original) {
  return (
    rows !== original &&
    (rows.length !== original.length ||
      rows.some((row, i) => row !== original[i] && JSON.stringify(row) !== JSON.stringify(original[i])))
  )
}

export default function SignalManager({ doc, initial, cell, onClose, onSave, readOnly = false }) {
  const dialog = useRef(null)
  const [draft, setDraft] = useState(doc)
  const { columns, orient, hidden, filter } = useSignalView(doc.projectId, readOnly, cell?.signalId)
  const [type, setType] = useState('all')
  const total = draft.signals.length
  const counters = draft.signals.filter(isCounter).length
  const scoped = type === 'all' ? draft.signals : draft.signals.filter((s) => signalType(s) === type)
  const signals = hidden.size ? scoped.filter((s) => !hidden.has(s.id)) : scoped
  const filtered = signals.length < scoped.length
  const clearFilter = () => {
    const next = new Set(hidden)
    for (const s of scoped) next.delete(s.id)
    filter(next)
  }
  const [editing, setEditing] = useState(() =>
    readOnly ? null : initial === 'new' ? blankSignal() : doc.signals.find((s) => s.id === initial),
  )
  const [form, setForm] = useState(editing)
  const [confirming, setConfirming] = useState(false)
  const dirtyTable = useMemo(
    () =>
      !readOnly &&
      (changedRows(draft.signals, doc.signals) ||
        changedRows(draft.states, doc.states) ||
        changedRows(draft.visible, doc.visible) ||
        draft.useStateOrder !== doc.useStateOrder),
    [draft, doc, readOnly],
  )
  const dirtyForm = editing && Object.keys(form).some((key) => String(form[key]) !== String(editing[key]))
  const unsaved = Boolean(dirtyTable || dirtyForm)
  useEffect(() => {
    if (!unsaved) return
    const warn = (e) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])
  const edit = (signal) => {
    setEditing(signal)
    setForm(signal)
  }
  const discard = () => {
    setConfirming(false)
    if (initial || !editing) onClose()
    else setEditing(null)
  }
  const close = () => {
    if (editing ? dirtyForm : dirtyTable) setConfirming(true)
    else discard()
  }
  const commit = (next) => {
    if (initial) onSave(next)
    else {
      setDraft(next)
      setEditing(null)
    }
  }
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    if (cell) {
      const target = Array.from(el.querySelectorAll('td[data-state-id]')).find(
        (td) => td.dataset.stateId === cell.id && td.dataset.signalId === cell.signalId,
      )
      if (target) {
        target.classList.add('sm-lint-cell')
        target.scrollIntoView({ block: 'center', inline: 'center' })
        target.focus({ preventScroll: true })
      }
    } else el.querySelector('.sm-field input')?.focus()
    return () => el.close()
  }, [])

  return (
    <dialog
      className={'sm-dialog' + (editing ? ' sm-compact' : ' sm-wide')}
      ref={dialog}
      aria-labelledby="sm-title"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="sm-inner">
        <header className="sm-header">
          <div className="sm-titleblock">
            <h2 id="sm-title">
              {editing ? (editing.id ? 'Edit output signal' : 'Add output signal') : 'Output signals'}
            </h2>
            {unsaved && (
              <p className="sm-unsaved" role="status">
                Unsaved changes
              </p>
            )}
            {!editing && (
              <p>
                {draft.states.length} {draft.states.length === 1 ? 'state' : 'states'} ·{' '}
                {filtered ? signals.length + ' / ' : ''}
                {scoped.length} {scoped.length === 1 ? 'signal' : 'signals'}
                {filtered && (
                  <button type="button" className="sm-reset" onClick={clearFilter}>
                    Show all
                  </button>
                )}
              </p>
            )}
          </div>
          {!editing && scoped.length > 0 && (
            <div className="sm-tools">
              <div role="group" aria-label="Signal orientation" className="sm-axis">
                <button
                  type="button"
                  aria-pressed={columns}
                  onClick={() => orient(true)}
                  title="One signal per column, one state per row"
                >
                  <Columns3 size={15} />
                  Signals in columns
                </button>
                <button
                  type="button"
                  aria-pressed={!columns}
                  onClick={() => orient(false)}
                  title="One signal per row, one state per column"
                >
                  <Rows3 size={15} />
                  Signals in rows
                </button>
              </div>
              <SignalFilter signals={scoped} hidden={hidden} filter={filter} count={signals.length} />
              {!readOnly && (
                <button type="button" className="sm-btn sm-add" onClick={() => edit(blankSignal(type))}>
                  <Plus size={16} /> Add signal
                </button>
              )}
            </div>
          )}
          <button type="button" className="sm-dismiss" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
        </header>
        {editing ? (
          <SignalEditor
            signal={editing}
            signals={draft.signals}
            form={form}
            setForm={setForm}
            direct={!!initial}
            onCancel={close}
            onSubmit={(s) => {
              if (type !== 'all') setType(signalType(s))
              commit(saveSignal(draft, s))
            }}
            onRemove={() => commit(removeSignal(draft, editing.id))}
          />
        ) : (
          <>
            <SignalType
              value={type}
              change={setType}
              counts={{ all: total, counter: counters, output: total - counters }}
            />
            <Matrix
              doc={draft}
              type={type}
              empty={!scoped.length}
              signals={signals}
              columns={columns}
              setDoc={setDraft}
              edit={edit}
              clearFilter={clearFilter}
              readOnly={readOnly}
            />
            {(!readOnly || (draft.states.length > 0 && signals.length > 0)) && (
              <footer className="sm-footer">
                {draft.states.length > 0 && signals.length > 0 && (
                  <>
                    <button
                      type="button"
                      className="sm-btn sm-csv"
                      aria-label="Export CSV"
                      title="Export the visible signals in the current orientation"
                      onClick={() => exportCSV({ ...draft, signals }, !columns)}
                    >
                      <Download size={15} />
                      Export CSV
                    </button>
                    {!readOnly && (
                      <p className="sm-tip">
                        <Info size={14} />
                        <span>
                          Drag headers to reorder. Click a signal to edit it. Press Enter for a new line.
                        </span>
                      </p>
                    )}
                  </>
                )}
                {!readOnly && (
                  <>
                    <button type="button" className="sm-btn" onClick={close}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="sm-btn sm-primary"
                      onClick={() => (dirtyTable ? onSave(draft) : onClose())}
                    >
                      Save changes
                    </button>
                  </>
                )}
              </footer>
            )}
          </>
        )}
      </div>
      {confirming && (
        <DiscardChanges editing={editing} cancel={() => setConfirming(false)} discard={discard} />
      )}
    </dialog>
  )
}
