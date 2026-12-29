import React, { useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { SourceFields } from './ConditionFields'
import { uid } from './model'
import { appendTableGlobal, appendTableState, appendTableTransition } from './tableCreation'

// Keep the draft local. Adding an edge and its optional new target is one undo step.
export default function TableCondition({ doc, from, save, cancel }) {
  const dialog = useRef()
  const sourceIndex = doc.states.findIndex((state) => state.id === from)
  const source = doc.states[sourceIndex]
  const global = !source
  const title = global ? 'Add global condition' : 'Add outgoing condition'
  const newValue = doc.states.some((state) => state.id === '__new__') ? '' : '__new__'
  const [target, setTarget] = useState((global ? doc.initial : doc.states[sourceIndex + 1]?.id) || newValue)
  const [condition, setCondition] = useState('')
  const [note, setNote] = useState('')
  const [scope, setScope] = useState(() => ({ id: uid() }))
  const [error, setError] = useState('')
  const scopeDoc = { states: doc.states, texts: [scope], transitions: [{ from: scope.id, to: target }] }
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    el.querySelector('textarea').focus()
    return () => el.close()
  }, [])
  function submit(e) {
    e.preventDefault()
    if (global && !condition.trim()) return setError('Enter a global condition.')
    if (global && scope.sourceIds?.length === 0) return setError('Choose at least one source state.')
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(condition + note))
      return setError('Remove invalid control characters.')
    const values = { note: note.trim() ? note : '' }
    const rule = { ...values, text: condition, sourceIds: scope.sourceIds, sourceMode: scope.sourceMode }
    // A user-supplied condition already provides the first state's global.
    if (!doc.states.length) {
      const { next } = appendTableState(doc, rule)
      const edge = next.transitions.at(-1)
      save(next, edge.from, edge.id)
      return
    }
    const { next: base, id: to } = target === newValue ? appendTableState(doc) : { next: doc, id: target }
    const { next, id } = global
      ? appendTableGlobal(base, { ...rule, to })
      : appendTableTransition(base, { ...values, from, to, label: condition })
    save(next, global ? id : target === newValue ? to : null, next.transitions.at(-1).id)
  }
  return (
    <dialog
      ref={dialog}
      className="sf-dialog td-create"
      aria-labelledby="td-create-title"
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        cancel()
      }}
    >
      <form
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.key !== 'Enter') return
          if (e.metaKey || e.ctrlKey) {
            e.preventDefault()
            e.currentTarget.requestSubmit()
          } else if (e.target.type === 'search') e.preventDefault()
        }}
        onChange={() => setError('')}
      >
        <header className="dialog-title">
          <h2 id="td-create-title">{title}</h2>
          <button type="button" className="small-icon" aria-label="Close" onClick={cancel}>
            <X size={17} />
          </button>
        </header>
        <div className="td-create-fields">
          {source && (
            <p className="td-from">
              From{' '}
              <span className="code">
                {source.code} · {source.name}
              </span>
            </p>
          )}
          <label className="stack">
            Condition
            <textarea
              className="field code"
              aria-label="Condition"
              rows={2}
              value={condition}
              maxLength={4096}
              placeholder={global ? 'Enter a global condition' : 'Leave blank for One Clock'}
              onChange={(e) => setCondition(e.target.value)}
            />
          </label>
          <label className="stack">
            Target state
            <select
              className="field code"
              aria-label="Target state"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            >
              {doc.states.map((state) => (
                <option key={state.id} value={state.id}>
                  {state.code} · {state.name}
                  {from === state.id ? ' (self-loop)' : ''}
                </option>
              ))}
              <option value={newValue}>+ New state</option>
            </select>
          </label>
          {global && doc.states.length > 0 && (
            <SourceFields
              doc={scopeDoc}
              item={scope}
              commit={(next) => setScope(next.texts[0])}
              hint={
                scope.sourceIds
                  ? 'Only the selected states use this condition.'
                  : 'Includes all current and future states.'
              }
            />
          )}
          {!doc.states.length && (
            <p className="helper">This creates the initial state. Future states will use this condition.</p>
          )}
          <label className="stack">
            Transition note
            <textarea
              className="field"
              aria-label="Transition note"
              rows={2}
              value={note}
              maxLength={32768}
              placeholder="Optional"
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
        </div>
        <footer className="actions">
          {error && (
            <p role="alert" className="td-error">
              {error}
            </p>
          )}
          <button type="button" className="outline-btn" onClick={cancel}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Add
          </button>
        </footer>
      </form>
    </dialog>
  )
}
