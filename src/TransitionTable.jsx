import React, { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Globe, GripVertical, ListTree, Plus, Printer, Redo2, Search, Trash2, Undo2, X } from 'lucide-react'
import { applyInlineEdit, describeField } from './inlineText'
import { createEditor, renderFormattedNote } from './richEditor'
import { conditionSummary, editableLabel, isUnconfirmedClock, oneClockLabel } from './conditionText'
import { useTableOrder } from './useTableOrder'
import { matchRows, transitionRows } from './transitionRows'
import { appendTableState } from './tableCreation'
import { editStateNumber } from './model.js'
import { enteredNumber, StateNumber } from './StateNumber'
import TableCondition from './TableCondition'
import TextInspector from './TextInspector'
import './transition-table.css'

const Table = createContext(null)
const labels = {
  code: 'State ID',
  name: 'State name',
  text: 'Global condition',
  label: 'Transition condition',
}
const fieldKey = (kind, id, field, occurrence = '') => [kind, id, field, occurrence].join('/')
const anchor = (id) => 'state/' + id

export function Formatted({ rich }) {
  const host = useRef()
  useLayoutEffect(() => renderFormattedNote(host.current, rich), [rich])
  return <div className="formatted-text" ref={host} />
}

// Only one editor is mounted, even in a document with thousands of rows.
// A shared condition can appear on more than one row. Use an occurrence key
// for focus and the underlying box id for the edit itself.
function Field({ kind, item, field, occurrence = '', placeholder, oneClock }) {
  const ui = useContext(Table)
  const name = labels[field] ?? (kind === 'state' ? 'State note' : 'Transition note')
  const key = fieldKey(kind, item.id, field, occurrence)
  const active = key === ui.active
  const value = oneClock ? '' : field === 'label' ? editableLabel(item) : item[field]
  const display = oneClock ? (
    <span className="td-clock">{oneClockLabel}</span>
  ) : item.rich?.[field] && (field !== 'label' || item.label?.trim()) ? (
    <Formatted rich={item.rich[field]} />
  ) : (
    value
  )
  if (ui.readOnly)
    return (
      <div className="td-print-field" data-field={field}>
        {display}
      </div>
    )
  const select = () => !active && ui.open(key, { kind, id: item.id, field })
  return (
    <div
      className={'td-field' + (active ? ' is-writing' : '') + (!value ? ' is-empty' : '')}
      data-kind={kind}
      data-id={item.id}
      data-field={field}
      role={active ? undefined : 'button'}
      tabIndex={active ? undefined : 0}
      aria-label={
        active
          ? undefined
          : 'Edit ' + name.toLowerCase() + ' · ' + (oneClock ? oneClockLabel : value || placeholder)
      }
      onClick={select}
      onKeyDown={(e) => {
        if (!active && ['Enter', ' '].includes(e.key)) {
          e.preventDefault()
          select()
        }
      }}
    >
      {active ? (
        <>
          {field === 'code' ? (
            <StateNumber ref={ui.host} item={item} error={ui.error} />
          ) : (
            <div className="td-editor formatted-text" ref={ui.host} />
          )}
          {ui.error && (
            <p className="td-error" role="alert">
              {ui.error}
            </p>
          )}
        </>
      ) : (
        display || <span className="td-placeholder">{placeholder}</span>
      )}
    </div>
  )
}

function Grip({ kind, id, label, disabled }) {
  const { bind, finish } = useContext(Table)
  return (
    <button
      type="button"
      className="td-grip"
      aria-label={'Reorder ' + label}
      title={'Drag to reorder ' + label + ' · Alt + ↑ / ↓'}
      disabled={disabled}
      onFocus={finish}
      {...bind(kind, id)}
    >
      <GripVertical size={15} />
    </button>
  )
}

function DeleteButton({ item, label, edge, priority }) {
  const { requestDelete, finish } = useContext(Table)
  return (
    <button
      type="button"
      className="td-delete"
      aria-label={'Delete ' + label}
      title={'Delete ' + label}
      onFocus={finish}
      onClick={() => requestDelete(item, edge, priority)}
    >
      <Trash2 size={14} />
    </button>
  )
}

function SharedDeletion({ pending, cancel, confirm }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className="sf-dialog td-confirm"
      ref={ref}
      aria-labelledby="td-confirm-title"
      onCancel={(e) => {
        e.stopPropagation()
        e.preventDefault()
        cancel()
      }}
    >
      <div>
        <h2 id="td-confirm-title">Delete global condition?</h2>
        <p className="helper">
          This condition has {pending.count} transitions. Delete the condition and all its transitions, or
          remove only {pending.priority}.
        </p>
        <div className="actions">
          <button type="button" className="outline-btn" onClick={cancel}>
            Cancel
          </button>
          <button
            type="button"
            className="outline-btn"
            onClick={() => confirm({ kind: 'edge', id: pending.edge.id })}
          >
            Remove only {pending.priority}
          </button>
          <button type="button" className="primary" onClick={() => confirm(pending.item)}>
            Delete
          </button>
        </div>
      </div>
    </dialog>
  )
}

function Transitions({ rows, global = false, state }) {
  const { jump, readOnly } = useContext(Table)
  if (!rows.length)
    return <p className="td-none">{global ? 'No global transitions' : 'No outgoing transitions'}</p>
  const sortable = rows.filter((row) => row.edge).length > 1
  return (
    <table
      className="td-edges"
      aria-label={global ? 'Global transitions' : 'Outgoing transitions from ' + state.code}
    >
      <colgroup>
        <col className="td-rank-col" />
        <col className="td-target-col" />
        <col />
        {!readOnly && <col className="td-tools-col" />}
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Priority</th>
          <th scope="col">To</th>
          <th scope="col" colSpan={readOnly ? 1 : 2}>
            Condition
          </th>
        </tr>
      </thead>
      {rows.map(({ box, edge, priority, target, sources, oneClock }) => {
        const label = global
          ? 'global condition ' + (priority || box.text || 'without a target')
          : 'outgoing condition ' + priority + ' from ' + state.code
        return (
          <tbody className="td-transition" key={edge ? 'e/' + edge.id : 't/' + box.id} data-edge-id={edge?.id}>
            <tr className="td-main">
              <th scope="row">
                {!readOnly && edge && <Grip kind="edge" id={edge.id} label={label} disabled={!sortable} />}
                {priority || '—'}
              </th>
              <td className="td-destination">
                {target ? (
                  <button
                    type="button"
                    title={target.code + ' · ' + target.name}
                    aria-label={'Go to ' + target.code + ' · ' + target.name}
                    onClick={() => jump(anchor(target.id))}
                  >
                    {target.code}
                  </button>
                ) : (
                  '—'
                )}
              </td>
              <td className="td-condition">
                {box && (
                  <Field
                    kind="text"
                    field="text"
                    item={box}
                    occurrence={edge?.id}
                    placeholder="Add global condition"
                  />
                )}
                {box?.rtlCondition?.trim() && <div className="td-sources">Global RTL · {box.rtlCondition}</div>}
                {edge && (!readOnly || !box || oneClock || editableLabel(edge)?.trim()) && (
                  <Field
                    kind="edge"
                    field="label"
                    item={edge}
                    oneClock={isUnconfirmedClock(edge, box)}
                    placeholder="+ Add edge condition"
                  />
                )}
                {edge?.rtlCondition?.trim() && <div className="td-sources">RTL · {edge.rtlCondition}</div>}
                {box && <div className="td-sources">{sources}</div>}
              </td>
              {!readOnly && (
                <td className="td-tools">
                  <DeleteButton
                    item={box ? { kind: 'text', id: box.id } : { kind: 'edge', id: edge.id }}
                    label={label}
                    edge={edge}
                    priority={priority}
                  />
                </td>
              )}
            </tr>
            {(!readOnly || edge?.note || !edge) && (
              <tr>
                <td className="td-note" colSpan={readOnly ? 3 : 4}>
                  {edge ? (
                    <Field kind="edge" field="note" item={edge} placeholder="Add transition note" />
                  ) : (
                    <span className="td-placeholder">Not connected</span>
                  )}
                </td>
              </tr>
            )}
          </tbody>
        )
      })}
    </table>
  )
}

function Sections({ rows, filter = false }) {
  const { jump, addCondition, readOnly } = useContext(Table)
  const { globals, sections } = rows
  if (filter && !globals.length && !sections.length)
    return <p className="td-empty">No matching states or transitions</p>
  return (
    <>
      {(!filter || globals.length > 0) && (
        <section className="td-globals" data-place="global">
          <h3>
            <Globe size={16} />
            Global transitions
            {!readOnly && (
              <button type="button" className="td-action" onClick={() => addCondition()}>
                <Plus size={14} />
                Add global condition
              </button>
            )}
          </h3>
          <Transitions rows={globals} global />
        </section>
      )}
      {sections.map(({ state, outgoing, shared }) => (
        <section className="td-state" key={state.id} data-place={anchor(state.id)} data-state-id={state.id}>
          <div className="td-state-title">
            {!readOnly && (
              <Grip kind="state" id={state.id} label={'state ' + state.code} disabled={sections.length < 2} />
            )}
            <Field item={state} field="code" kind="state" />
            <Field item={state} field="name" kind="state" />
            {!!shared.length && (
              <div className="td-applicable">
                {shared.map(({ priority, edge, box }) => (
                  <button
                    key={edge.id}
                    type="button"
                    onClick={() => jump('global', edge.id)}
                    title={(edge.to === state.id ? 'Global hold · ' : '') + conditionSummary(edge, box)}
                  >
                    {priority}
                    {edge.to === state.id && ' · Hold'}
                  </button>
                ))}
              </div>
            )}
            {!readOnly && <DeleteButton item={{ kind: 'state', id: state.id }} label={'state ' + state.code} />}
          </div>
          <div className="td-state-note">
            <Field item={state} field="note" kind="state" placeholder="Add state note" />
          </div>
          {(outgoing.length > 0 || readOnly) && <Transitions state={state} rows={outgoing} />}
          {!readOnly && (
            <button className="td-action td-add-outgoing" type="button" onClick={() => addCondition(state.id)}>
              <Plus size={14} />
              Add outgoing condition
            </button>
          )}
        </section>
      ))}
    </>
  )
}

function Contents({ rows, current, jump, filter }) {
  const nav = useRef()
  useLayoutEffect(() => {
    nav.current.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [current])
  return (
    <nav ref={nav} className="td-index" aria-label="Table of contents">
      <h3>Contents</h3>
      <div>
        {(!filter || rows.globals.length > 0) && (
          <button
            type="button"
            aria-current={current === 'global' ? 'location' : undefined}
            onClick={() => jump('global')}
          >
            <Globe size={14} />
            Global transitions
          </button>
        )}
        {rows.sections.map(({ state }) => (
          <button
            type="button"
            key={state.id}
            aria-current={current === anchor(state.id) ? 'location' : undefined}
            onClick={() => jump(anchor(state.id))}
            title={state.code + ' · ' + state.name}
          >
            <b>{state.code}</b>
            <span className="truncate">{state.name}</span>
          </button>
        ))}
      </div>
    </nav>
  )
}

export default function TransitionTable({
  doc,
  commit,
  onCreate,
  close,
  compact,
  remove,
  history,
  canUndo,
  canRedo,
  readOnly = false,
}) {
  const dialog = useRef()
  const content = useRef()
  const host = useRef()
  const [search, setSearch] = useState('')
  const [current, setCurrent] = useState('global')
  const [edit, setEdit] = useState(null)
  const [editor, setEditor] = useState(null)
  const isNumber = edit?.info.field === 'code'
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(null)
  const [pending, setPending] = useState(null)
  const { bind, announcement } = useTableOrder(doc, commit)
  const [print, setPrint] = useState(false)
  const index = useMemo(() => transitionRows(doc), [doc])
  const rows = useMemo(() => matchRows(index, search, edit?.info), [index, search, edit])
  const empty = !index.globals.length && !doc.states.length
  const filter = !!search.trim()

  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  useLayoutEffect(() => {
    content.current?.scrollTo(0, 0)
    if (content.current) track()
  }, [search])
  useLayoutEffect(() => {
    if (empty) setSearch('')
    else if (!content.current.querySelector('[data-place="' + CSS.escape(current) + '"]')) track()
  }, [doc])
  useLayoutEffect(() => {
    if (!edit) return
    if (isNumber) {
      host.current.focus()
      host.current.select()
      host.current.scrollIntoView({ block: 'nearest' })
      return
    }
    const instance = createEditor(host.current, edit.info)
    setEditor(instance)
    const target = edit.newState ? host.current.closest('.td-state') : host.current
    target.scrollIntoView({ block: 'nearest' })
    return () => instance.destroy()
  }, [edit])

  function discard() {
    setError('')
    setEdit(null)
    setEditor(null)
  }
  function finish() {
    if (!edit) return doc
    try {
      const next = isNumber
        ? editStateNumber(doc, edit.info.item, enteredNumber(host.current))
        : applyInlineEdit(doc, edit.info, editor.getJSON())
      if (next !== doc) commit(next)
      discard()
      return next
    } catch (err) {
      setError(err.message)
      if (isNumber) host.current.focus()
      else editor.view.focus()
      return null
    }
  }
  function open(key, target) {
    const next = finish()
    if (!next) return
    setEdit({ key, info: describeField(next, target) })
  }
  function addState() {
    const base = finish()
    if (!base) return
    const { next, id } = appendTableState(base)
    onCreate(next, id)
    setSearch('')
    setCurrent(anchor(id))
    const info = describeField(next, { kind: 'state', field: 'name', id })
    setEdit({ key: fieldKey('state', id, 'name'), info, newState: true })
  }
  function addCondition(from) {
    if (finish()) setCreating({ from })
  }
  function saveCondition(next, nodeId, edgeId) {
    onCreate(next, nodeId)
    setCreating(null)
    jump(creating.from ? anchor(creating.from) : 'global', edgeId, 'nearest')
  }
  function requestDelete(item, edge, priority) {
    if (!finish()) return
    if (item.kind === 'text') {
      const count = doc.transitions.filter((t) => t.from === item.id).length
      if (count > 1) {
        setPending({ item, edge, priority, count })
        return
      }
    }
    deleteRow(item)
  }
  function deleteRow(item) {
    setPending(null)
    remove(item)
  }
  // Removing the focused row or closing its nested confirmation can leave
  // the document body focused. Keep undo and redo within the table.
  useLayoutEffect(() => {
    if (!dialog.current.contains(document.activeElement)) dialog.current.focus({ preventScroll: true })
  }, [doc, pending, creating, edit])
  function track() {
    const list = content.current
    const top = list.getBoundingClientRect().top
    let place = list.firstElementChild?.dataset.place
    for (const section of list.children) {
      if (section.getBoundingClientRect().top > top + 45) break
      place = section.dataset.place
    }
    if (list.scrollTop && list.scrollTop + list.clientHeight >= list.scrollHeight - 2) {
      // Several final sections may fit in the same viewport. Keep the
      // selected section highlighted when scrolling can't put it at the top.
      const selected = list.querySelector('[data-place="' + CSS.escape(current) + '"]')
      if (selected && selected.getBoundingClientRect().top >= top) return
      place = list.lastElementChild?.dataset.place
    }
    if (place && place !== current) setCurrent(place)
  }
  function jump(place, edge, block = 'start') {
    if (!finish()) return
    if (filter) setSearch('')
    requestAnimationFrame(() => {
      const selector = edge
        ? '[data-edge-id="' + CSS.escape(edge) + '"]'
        : '[data-place="' + CSS.escape(place) + '"]'
      const target = content.current?.querySelector(selector)
      if (!target) return
      target.scrollIntoView({ block })
      setCurrent(place)
      target.animate([{ backgroundColor: 'var(--hover)' }, { backgroundColor: 'transparent' }], {
        duration: 700,
      })
    })
  }
  function exit() {
    if (finish()) close()
  }
  // Print a clean copy outside the top-layer dialog. Its scroll viewport
  // would otherwise clip subsequent pages. Always include the whole machine.
  useLayoutEffect(() => {
    const before = () => flushSync(() => setPrint(true))
    const after = () => setPrint(false)
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
    }
  }, [])
  function printTable() {
    if (!finish()) return
    requestAnimationFrame(() => window.print())
  }
  const context = {
    readOnly,
    active: edit?.key,
    host,
    error,
    open,
    jump,
    addCondition,
    bind,
    finish,
    requestDelete,
  }
  const stateAction = !readOnly && (
    <button type="button" className="primary td-add-state" onFocus={finish} onClick={addState}>
      <Plus size={16} />
      Add state
    </button>
  )
  const contents = { rows, current, jump, filter }
  return (
    <dialog
      ref={dialog}
      className="td-dialog"
      aria-labelledby="td-title"
      onCancel={(e) => {
        e.preventDefault()
        if (edit) discard()
        else close()
      }}
      onPointerDownCapture={(e) => {
        // Commit a name before the header action so that adding another
        // state and undoing it preserves the previous state's edit.
        if (
          edit &&
          (!e.target.closest('.td-field,.text-inspector,button') ||
            e.target.closest('.td-add-state,.td-delete,.td-grip')) &&
          !finish()
        ) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      onKeyDownCapture={(e) => {
        if (creating || pending || e.nativeEvent.isComposing) return
        const mod = e.metaKey || e.ctrlKey
        const key = e.key.toLowerCase()
        if (
          mod &&
          !readOnly &&
          !edit &&
          !e.target.closest('input, textarea, [contenteditable]') &&
          (key === 'z' || key === 'y')
        ) {
          e.preventDefault()
          history(e.shiftKey || key === 'y')
        } else if (edit && e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          discard()
        } else if (
          edit &&
          (e.key === 'Enter' || (isNumber && e.key === 'Tab')) &&
          (mod || (edit.info.single && host.current.contains(e.target)))
        ) {
          e.preventDefault()
          e.stopPropagation()
          finish()
        } else if (mod && key === 'p') {
          e.preventDefault()
          printTable()
        }
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header className="td-top">
        <ListTree size={19} />
        <h2 id="td-title">Transition table</h2>
        <span className="td-total">
          {doc.states.length} {doc.states.length === 1 ? 'state' : 'states'} · {doc.transitions.length}{' '}
          {doc.transitions.length === 1 ? 'transition' : 'transitions'}
        </span>
        {!empty && (
          <>
            <label className="td-search">
              <Search size={15} />
              <input
                type="search"
                aria-label="Search transition table"
                placeholder="Search states, conditions, notes"
                value={search}
                onChange={(e) => {
                  if (finish()) setSearch(e.target.value)
                }}
              />
            </label>
            {stateAction}
            <button
              className="outline-btn td-print-action"
              aria-label="Print"
              title="Print full table or save as PDF"
              onClick={printTable}
            >
              <Printer size={15} />
              <span>Print</span>
            </button>
          </>
        )}
        <button type="button" className="square-btn" aria-label="Close" onClick={exit}>
          <X size={18} />
        </button>
      </header>
      {empty ? (
        <div className="td-empty">
          <strong>No states yet</strong>
          {!readOnly && (
            <>
              <p>Create the first state here, or start with a global condition.</p>
              <div className="td-start">
                {stateAction}
                <button className="outline-btn" type="button" onClick={() => addCondition()}>
                  <Plus size={16} />
                  Add global condition
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="td-layout">
          <div className="td-page" ref={content} onScroll={track}>
            <Table.Provider value={context}>
              <Sections rows={rows} filter={filter} />
            </Table.Provider>
          </div>
          {edit && !isNumber ? (
            <TextInspector
              editor={editor}
              advanced={edit.info.advanced}
              baseSize={edit.info.baseSize}
              onDone={finish}
              onCancel={discard}
              compact={compact}
            />
          ) : (
            !compact && <Contents {...contents} />
          )}
        </div>
      )}
      <span className="td-sr" role="status">
        {announcement}
      </span>
      {!readOnly && (
        <footer className="td-foot">
          <span>
            {edit
              ? 'Esc to cancel · Ctrl/⌘ Enter to save'
              : empty
                ? 'Synced with diagram'
                : 'Drag to reorder · Click text to edit'}
          </span>
          {!edit && (
            <div className="td-history">
              <button
                type="button"
                title="Undo (Ctrl/⌘ Z)"
                aria-label="Undo"
                disabled={!canUndo}
                onClick={() => history(false)}
              >
                <Undo2 size={15} />
                Undo
              </button>
              <button
                type="button"
                title="Redo (Ctrl/⌘ Shift Z)"
                aria-label="Redo"
                disabled={!canRedo}
                onClick={() => history(true)}
              >
                <Redo2 size={15} />
                Redo
              </button>
            </div>
          )}
        </footer>
      )}
      {pending && <SharedDeletion pending={pending} cancel={() => setPending(null)} confirm={deleteRow} />}
      {creating && (
        <TableCondition doc={doc} from={creating.from} save={saveCondition} cancel={() => setCreating(null)} />
      )}
      {print &&
        createPortal(
          <article className="td-print">
            <h1>{doc.name}</h1>
            <p>Transition table</p>
            <Table.Provider value={{ readOnly: true }}>
              <Sections rows={index} />
            </Table.Provider>
          </article>,
          document.body,
        )}
    </dialog>
  )
}
