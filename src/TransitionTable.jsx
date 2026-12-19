import React, { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Globe, ListTree, Plus, Printer, Search, X } from 'lucide-react'
import { applyInlineEdit, describeField } from './inlineText'
import { createEditor, renderFormattedNote } from './richEditor'
import { matchRows, transitionRows } from './transitionRows'
import { appendTableState } from './tableCreation'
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

function Formatted({ rich }) {
  const host = useRef()
  useLayoutEffect(() => renderFormattedNote(host.current, rich), [rich])
  return <div className="formatted-text" ref={host} />
}

// Only one editor is mounted, even in a document with thousands of rows.
// A shared condition can appear on more than one row. Use an occurrence key
// for focus and the underlying box id for the edit itself.
function Field({ kind, item, field, occurrence = '', placeholder }) {
  const ui = useContext(Table)
  const name = labels[field] ?? (kind === 'state' ? 'State note' : 'Transition note')
  const key = fieldKey(kind, item.id, field, occurrence)
  const active = key === ui.active
  const value = item[field]
  const display = item.rich?.[field] ? <Formatted rich={item.rich[field]} /> : value
  if (ui.print)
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
      aria-label={active ? undefined : 'Edit ' + name.toLowerCase() + ' · ' + (value || placeholder)}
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
          <div className="td-editor formatted-text" ref={ui.host} />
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

function Transitions({ rows, global = false, state }) {
  const { jump, print } = useContext(Table)
  if (!rows.length)
    return <p className="td-none">{global ? 'No global transitions' : 'No outgoing transitions'}</p>
  return (
    <table
      className="td-edges"
      aria-label={global ? 'Global transitions' : 'Outgoing transitions from ' + state.code}
    >
      <colgroup>
        <col />
        <col />
        <col />
        <col />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Priority</th>
          <th scope="col">Condition</th>
          <th scope="col">To</th>
          <th scope="col">Transition note</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ box, edge, priority, target, sources }) => (
          <tr className="td-transition" key={edge ? 'e/' + edge.id : 't/' + box.id} data-edge-id={edge?.id}>
            <th scope="row">{priority || '—'}</th>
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
              {edge && (!print || !box || edge.label) && (
                <Field
                  kind="edge"
                  field="label"
                  item={edge}
                  placeholder={box ? '+ Add edge condition' : 'Add condition'}
                />
              )}
              {box && <div className="td-sources">{sources}</div>}
            </td>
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
            <td className="td-note">
              {edge ? (
                <Field kind="edge" field="note" item={edge} placeholder="Add transition note" />
              ) : (
                <span className="td-placeholder">Not connected</span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Sections({ rows, filter = false }) {
  const { jump, addCondition, print } = useContext(Table)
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
            {!print && (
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
            <Field item={state} field="code" kind="state" />
            <Field item={state} field="name" kind="state" />
            {!!shared.length && (
              <div className="td-applicable">
                {shared.map(({ priority, edge, box }) => (
                  <button
                    key={edge.id}
                    type="button"
                    onClick={() => jump('global', edge.id)}
                    title={[box.text, edge.label].filter(Boolean).join(' · ')}
                  >
                    {priority}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="td-state-note">
            <Field item={state} field="note" kind="state" placeholder="Add state note" />
          </div>
          {(outgoing.length > 0 || print) && <Transitions state={state} rows={outgoing} />}
          {!print && (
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

export default function TransitionTable({ doc, commit, onCreate, close, compact }) {
  const dialog = useRef()
  const content = useRef()
  const host = useRef()
  const [search, setSearch] = useState('')
  const [current, setCurrent] = useState('global')
  const [edit, setEdit] = useState(null)
  const [editor, setEditor] = useState(null)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(null)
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
    if (!edit) return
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
      const next = applyInlineEdit(doc, edit.info, editor.getJSON())
      if (next !== doc) commit(next)
      discard()
      return next
    } catch (err) {
      setError(err.message)
      editor.view.focus()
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
  const context = { active: edit?.key, host, error, open, jump, addCondition }
  const stateAction = (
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
          (!e.target.closest('.td-field,.text-inspector,button') || e.target.closest('.td-add-state')) &&
          !finish()
        ) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      onKeyDownCapture={(e) => {
        if (creating || e.nativeEvent.isComposing) return
        const mod = e.metaKey || e.ctrlKey
        if (edit && e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          discard()
        } else if (
          edit &&
          e.key === 'Enter' &&
          (mod || (edit.info.single && host.current.contains(e.target)))
        ) {
          e.preventDefault()
          e.stopPropagation()
          finish()
        } else if (mod && e.key.toLowerCase() === 'p') {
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
          <p>Create the first state here, or start with a global condition.</p>
          <div className="td-start">
            {stateAction}
            <button className="outline-btn" type="button" onClick={() => addCondition()}>
              <Plus size={16} />
              Add global condition
            </button>
          </div>
        </div>
      ) : (
        <div className="td-layout">
          <div className="td-page" ref={content} onScroll={track}>
            <Table.Provider value={context}>
              <Sections rows={rows} filter={filter} />
            </Table.Provider>
          </div>
          {edit ? (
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
      {!empty && (
        <footer className="td-foot">
          <span>
            {edit
              ? 'Esc to cancel · Ctrl/⌘ Enter to save'
              : 'Click any condition, state ID, name or note to edit.'}
          </span>
          <span>Synced with diagram</span>
        </footer>
      )}
      {creating && (
        <TableCondition doc={doc} from={creating.from} save={saveCondition} cancel={() => setCreating(null)} />
      )}
      {print &&
        createPortal(
          <article className="td-print">
            <h1>{doc.name}</h1>
            <p>Transition table</p>
            <Table.Provider value={{ print: true }}>
              <Sections rows={index} />
            </Table.Provider>
          </article>,
          document.body,
        )}
    </dialog>
  )
}
