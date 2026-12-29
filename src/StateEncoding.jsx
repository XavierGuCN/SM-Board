import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Binary, CircleAlert, Info, Search, X } from 'lucide-react'
import {
  encodingModes,
  formatCode,
  legacyEncoding,
  maxStateBits,
  parseCustomValue,
  resolveEncoding,
} from './stateEncoding.js'
import './state-encoding.css'

const count = (n, label) => n + ' ' + label + (n === 1 ? '' : 's')
const rawCodes = (result) => Object.fromEntries([...result.values].map(([id, n]) => [id, n.toString()]))
const help = {
  binary: 'Each code follows its state number. Reordering states updates their numbers and codes.',
  'one-hot': 'Only bit n is set for Sn. Unused bit positions stay empty.',
  gray: 'Starts at zero. Adjacent states in list order differ by one bit. Reordering states changes their codes.',
  custom: "Codes stay with each state when reordered. Enter decimal, hex (0xF), binary (0b11) or Verilog (4'hA).",
}

function makeCustom(width, codes) {
  const customByStateId = Object.fromEntries(
    Object.entries(codes).map(([id, raw]) => [id, parseCustomValue(raw) ?? (raw?.trim() ? '?' : '')]),
  )
  return { mode: 'custom', width: /^\d+$/.test(width) ? Number(width) : 0, customByStateId }
}

export default function StateEncoding({ doc, commit, close, focusId }) {
  const dialog = useRef()
  const focused = useRef()
  const current = useMemo(() => resolveEncoding(doc), [doc])
  const legacy = useMemo(() => legacyEncoding(doc, current), [doc, current])
  const [mode, setMode] = useState(current.mode)
  const [base, setRadix] = useState(null)
  const radix = base ?? (mode === 'gray' ? 'bin' : 'hex')
  const [search, setSearch] = useState('')
  const [confirm, setConfirm] = useState('')
  // The first visit to Custom seeds a draft. Subsequent mode changes never
  // re-seed, even for partially filled tables or temporarily invalid input.
  const [codes, setCodes] = useState(doc.encoding?.customByStateId)
  const [width, setWidth] = useState(String(doc.encoding?.width ?? current.width))
  const [edited, setEdited] = useState(false)
  const custom = mode === 'custom'
  const dirty = edited || mode !== current.mode
  const draft = useMemo(() => makeCustom(width, codes ?? {}), [width, codes])
  const preview = useMemo(
    () => resolveEncoding({ states: doc.states, encoding: custom ? draft : { mode } }),
    [doc.states, custom, draft, mode],
  )
  const byId = new Map()
  let conflicts = 0
  for (const issue of preview.issues) {
    if (issue.rule === 'EN02') conflicts++
    for (const id of issue.ids) byId.set(id, issue.message)
  }
  const widthError = preview.issues.find((issue) => !issue.ids.length)
  const query = search.trim().toLowerCase()
  const rows = doc.states.filter(
    (state) => !query || [state.code, state.name].some((s) => s?.toLowerCase().includes(query)),
  )
  const before = legacy ?? current
  const changed = ({ id }) =>
    before.width !== preview.width || before.values.get(id) !== preview.values.get(id)
  const changes = doc.states.filter(changed).length
  const showIdColumn = legacy && mode !== 'binary'
  const value = (result, id) => formatCode(result.values.get(id), result.width, radix)

  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    if (focused.current) {
      focused.current.scrollIntoView({ block: 'center' })
      focused.current.querySelector('input')?.focus()
    }
    return () => el.close()
  }, [])

  function seed(result) {
    setWidth(String(result.width))
    setCodes(rawCodes(result))
  }
  function selectMode(next) {
    if (next === 'custom' && !codes) seed(preview)
    setMode(next)
  }
  function cancel() {
    if (confirm) setConfirm('')
    else if (dirty) setConfirm('cancel')
    else close()
  }
  function useLegacy() {
    if (edited && confirm !== 'legacy') return setConfirm('legacy')
    seed(legacy)
    setMode('custom')
    setEdited(true)
    setConfirm('')
  }
  function apply() {
    if (!preview.valid) return
    // Applying an automatic mode keeps the previous saved Custom table.
    // Discarding an edited but inactive draft must be a conscious action.
    if (edited && !custom && confirm !== 'automatic') return setConfirm('automatic')
    const encoding = custom ? draft : { ...doc.encoding, mode }
    if (dirty || !doc.encoding) commit({ ...doc, encoding })
    close()
  }

  return (
    <dialog
      className="sf-dialog encoding-dialog"
      ref={dialog}
      aria-label="State Encoding"
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          cancel()
        }
      }}
      onClick={(e) => {
        if (e.target === dialog.current) cancel()
      }}
    >
      <div>
        <header className="dialog-title">
          <h2>
            <Binary size={20} />
            State Encoding
          </h2>
          <button className="small-icon" aria-label="Close" onClick={cancel}>
            <X size={18} />
          </button>
        </header>
        <div className="encoding-controls" inert={!!confirm}>
          <div className="encoding-modes" role="group" aria-label="Encoding mode">
            {Object.entries(encodingModes).map(([key, label]) => (
              <button key={key} aria-pressed={mode === key} onClick={() => selectMode(key)}>
                {label}
              </button>
            ))}
          </div>
          <label className="encoding-width">
            Width
            {custom ? (
              <input
                className="field"
                aria-label="Custom width"
                inputMode="numeric"
                value={width}
                aria-invalid={!!widthError}
                title={'1–' + maxStateBits + ' bits'}
                onChange={(e) => {
                  setWidth(e.target.value)
                  setEdited(true)
                }}
              />
            ) : (
              <strong>{preview.width}</strong>
            )}
            {preview.width === 1 ? 'bit' : 'bits'}
          </label>
          <select
            className="field"
            aria-label="Display base"
            value={radix}
            onChange={(e) => setRadix(e.target.value)}
          >
            <option value="hex">Hex</option>
            <option value="bin">Bin</option>
            <option value="dec">Dec</option>
          </select>
          <label className="encoding-search">
            <Search size={15} />
            <input
              className="field"
              type="search"
              aria-label="Search by ID or name"
              placeholder="Search by ID or name"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>
        {legacy && (
          <div className="encoding-migration" inert={!!confirm}>
            <Info size={16} />
            <span>
              The previous generator used list order. Using State IDs changes{' '}
              {count(legacy.changed.length, 'code')}.
            </span>
            <button className="outline-btn" onClick={useLegacy}>
              Use old codes
            </button>
          </div>
        )}
        {widthError ? <p role="alert">{widthError.message}</p> : <p>{help[mode]}</p>}
        <div className="encoding-scroll" inert={!!confirm}>
          <table aria-label="State codes">
            <thead>
              <tr>
                <th>State ID</th>
                <th>State name</th>
                <th>{legacy ? 'Old list' : 'Current'}</th>
                <th aria-hidden="true" className="encoding-arrow" />
                {showIdColumn && <th>By State ID</th>}
                {custom && <th>Custom code</th>}
                <th>{legacy && !showIdColumn ? 'Preview · By State ID' : 'Preview'}</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((state) => {
                const { id, code, name } = state
                const error = byId.get(id)
                return (
                  <tr
                    key={id}
                    ref={id === focusId ? focused : undefined}
                    data-focused={id === focusId}
                    data-error={!!error}
                  >
                    <th scope="row">{code}</th>
                    <td>{name}</td>
                    <td>{value(before, id)}</td>
                    <td aria-hidden="true" className="encoding-arrow">
                      <ArrowRight size={14} />
                    </td>
                    {showIdColumn && <td>{value(current, id)}</td>}
                    {custom && (
                      <td>
                        <input
                          className="field"
                          aria-label={'Custom code for ' + code}
                          aria-invalid={!!error}
                          spellCheck={false}
                          autoComplete="off"
                          placeholder="Required"
                          value={codes?.[id] ?? ''}
                          onChange={(e) => {
                            setCodes({ ...codes, [id]: e.target.value })
                            setEdited(true)
                          }}
                        />
                      </td>
                    )}
                    <td className="encoding-value">{value(preview, id)}</td>
                    <td className="encoding-result">
                      {error ? (
                        <span>
                          <CircleAlert size={14} />
                          {error}
                        </span>
                      ) : changed(state) ? (
                        'Changed'
                      ) : (
                        ''
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!rows.length && <p className="empty-copy">{query ? 'No matching states' : 'No states yet'}</p>}
        </div>
        <footer>
          {confirm ? (
            <>
              <p role="alert">
                {confirm === 'legacy'
                  ? 'Replace this Custom draft with the old codes?'
                  : confirm === 'automatic'
                    ? 'Discard Custom edits and apply ' + encodingModes[mode] + '?'
                    : 'Discard unapplied changes?'}
              </p>
              <button className="outline-btn" onClick={() => setConfirm('')}>
                Keep editing
              </button>
              <button
                className="primary"
                onClick={confirm === 'legacy' ? useLegacy : confirm === 'automatic' ? apply : close}
              >
                {confirm === 'legacy'
                  ? 'Replace draft'
                  : confirm === 'automatic'
                    ? 'Discard and apply'
                    : 'Discard changes'}
              </button>
            </>
          ) : (
            <>
              <div role="status">
                <span>{count(doc.states.length, 'state')}</span>
                <span>{count(changes, 'code')} changed</span>
                <span data-error={conflicts > 0}>{count(conflicts, 'conflict')}</span>
                {preview.issues.length > conflicts && (
                  <span data-error="true">{count(preview.issues.length - conflicts, 'error')}</span>
                )}
              </div>
              <button className="outline-btn" onClick={cancel}>
                Cancel
              </button>
              <button
                className="primary"
                disabled={!preview.valid || (!dirty && !!doc.encoding)}
                onClick={apply}
              >
                Apply
              </button>
            </>
          )}
        </footer>
      </div>
    </dialog>
  )
}
