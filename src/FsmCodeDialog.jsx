import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  CircleAlert,
  CodeXml,
  Copy,
  Download,
  SlidersHorizontal,
  TriangleAlert,
  X,
} from 'lucide-react'
import { download, fileName } from './files.js'
import { fsmDefaults, generateFsmCode, indentSizes, normalizeIndentSize } from './fsmCode.js'
import { formatCode, legacyEncoding, resolveEncoding } from './stateEncoding.js'
import FsmDiagram from './FsmDiagram'
import FsmSource, { selectCode } from './FsmSource'
import './fsm-code.css'

const fields = { current: 'Current state', next: 'Next state', clock: 'Clock', reset: 'Reset (active low)' }
const styleKeys = { indentSize: 'stateflow.fsm.indentSize', beginEnd: 'stateflow.fsm.beginEnd' }

function initialOptions() {
  let size,
    beginEnd = true
  try {
    size = Number(localStorage.getItem(styleKeys.indentSize))
    beginEnd = localStorage.getItem(styleKeys.beginEnd) !== 'false'
  } catch {}
  return { ...fsmDefaults, indentSize: normalizeIndentSize(size), beginEnd }
}

function IssueCount({ items, severity }) {
  const count = items.filter((d) => d.severity === severity).length
  const Icon = severity === 'error' ? CircleAlert : TriangleAlert
  return count > 0 ? (
    <span data-severity={severity}>
      <Icon size={15} />
      {count}{' '}
      <span>
        {severity}
        {count === 1 ? '' : 's'}
      </span>
    </span>
  ) : null
}

function PaneDivider() {
  const [width, setWidth] = useState(39)
  function resize(el, percent) {
    const value = Math.round(Math.max(26, Math.min(62, percent)))
    setWidth(value)
    el.parentElement.style.setProperty('--diagram-width', value + '%')
  }
  return (
    <div
      className="fsm-divider"
      role="separator"
      aria-label="Resize diagram"
      aria-orientation="vertical"
      aria-valuemin={26}
      aria-valuemax={62}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize · Double-click to reset"
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const rect = e.currentTarget.parentElement.getBoundingClientRect()
        resize(e.currentTarget, (100 * (e.clientX - rect.left - e.currentTarget.clientWidth / 2)) / rect.width)
      }}
      onDoubleClick={(e) => resize(e.currentTarget, 39)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        resize(e.currentTarget, width + (e.key === 'ArrowLeft' ? -2 : 2))
      }}
    />
  )
}

export default function FsmCodeDialog({ doc, close, openEncoding }) {
  const dialog = useRef()
  const source = useRef()
  const timer = useRef()
  const [options, setOptions] = useState(initialOptions)
  const [feedback, setFeedback] = useState('')
  const [settings, setSettings] = useState(false)
  const [review, setReview] = useState(false)
  const [focus, setFocus] = useState(null)
  const result = useMemo(() => generateFsmCode(doc, options), [doc, options])
  const { code, errorField, diagnostics } = result
  const encoding = useMemo(() => resolveEncoding(doc), [doc])
  const legacy = useMemo(() => legacyEncoding(doc, encoding), [doc, encoding])
  const draft = diagnostics.some((issue) => issue.draft)
  const filename = fileName(doc.name + '_fsm.sv')
  useLayoutEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])

  function change(key, value) {
    setFeedback('')
    setOptions({ ...options, [key]: value })
    // Formatting can change line numbers. Keep the diagram object as anchor.
    if (focus) setFocus({ target: focus.target, reveal: true, issue: styleKeys[key] ? focus.issue : undefined })
    if (styleKeys[key]) {
      try {
        localStorage.setItem(styleKeys[key], String(value))
      } catch {}
    }
  }
  function pickObject(target) {
    if (!target) return setFocus(null)
    const related = (d) => d.target?.id === target.id || d.target?.boxId === target.id
    const omitted = diagnostics.find((d) => !d.line && related(d))
    if (omitted) setReview(true)
    setFocus({ target, reveal: true, issue: omitted?.index })
  }
  function pickIssue(d) {
    setFocus({ target: { ...d.target, locate: true }, line: d.line, issue: d.index, reveal: true })
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setFeedback('copied')
    } catch {
      if (!source.current) return
      selectCode(source.current)
      setFeedback('selected')
    }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setFeedback(''), 2500)
  }
  return (
    <dialog
      ref={dialog}
      className="sf-dialog fsm-dialog"
      aria-label="Generate FSM code"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div>
        <div className="dialog-title">
          <h2>
            <CodeXml size={20} />
            Generate FSM code
          </h2>
          <button
            className="fsm-settings-toggle"
            aria-expanded={settings}
            onClick={() => setSettings(!settings)}
          >
            <SlidersHorizontal size={15} />
            Signals
          </button>
          <button className="small-icon" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <div className="fsm-fields" data-expanded={settings}>
          {Object.entries(fields).map(([key, label]) => (
            <label key={key} className="fsm-name">
              {label}
              <input
                className="field"
                value={options[key]}
                placeholder={fsmDefaults[key]}
                aria-invalid={key === errorField}
                spellCheck={false}
                autoCapitalize="none"
                autoComplete="off"
                maxLength={128}
                onChange={(e) => change(key, e.target.value)}
              />
            </label>
          ))}
          <label className="fsm-indent">
            <span>Indent</span>
            <select
              className="field"
              aria-label="Indentation"
              value={options.indentSize}
              onChange={(e) => change('indentSize', Number(e.target.value))}
            >
              {indentSizes.map((size) => (
                <option key={size} value={size}>
                  {size} {size === 1 ? 'space' : 'spaces'}
                </option>
              ))}
            </select>
          </label>
          <label className="fsm-branch">
            <span>Single-statement branches</span>
            <span>
              <input
                type="checkbox"
                checked={options.beginEnd}
                aria-label="Use begin/end"
                onChange={(e) => change('beginEnd', e.target.checked)}
              />
              Use begin/end
            </span>
          </label>
        </div>
        {(legacy || errorField === 'encoding') && (
          <div className="fsm-encoding">
            {legacy && (
              <>
                <strong>Old list order → State ID</strong>
                <div tabIndex={0} aria-label="Changed state codes">
                  {legacy.changed.map(({ id, code }) => (
                    <span key={id}>
                      {code} {formatCode(legacy.values.get(id), legacy.width)} →{' '}
                      {formatCode(encoding.values.get(id), encoding.width)}
                    </span>
                  ))}
                </div>
              </>
            )}
            {openEncoding && (
              <button className="outline-btn" onClick={() => openEncoding(result.encodingTarget)}>
                State Encoding
              </button>
            )}
          </div>
        )}
        <div className="fsm-panes">
          <FsmDiagram doc={doc} selection={focus?.target} onSelect={pickObject} />
          <PaneDivider />
          <FsmSource
            {...{ result, source, filename, focus }}
            indentSize={options.indentSize}
            onFocus={setFocus}
          />
        </div>
        {review && diagnostics.length > 0 && (
          <section className="fsm-issues" id="fsm-issues" aria-label="Code diagnostics">
            {diagnostics.map((d) => {
              const Icon = d.severity === 'error' ? CircleAlert : TriangleAlert
              return (
                <button
                  key={d.index}
                  onClick={() => pickIssue(d)}
                  data-severity={d.severity}
                  aria-current={focus?.issue === d.index ? 'true' : undefined}
                >
                  <Icon size={15} />
                  <span>{d.line ? 'Line ' + d.line : 'Diagram'}</span>
                  <span>{d.message}</span>
                </button>
              )
            })}
          </section>
        )}
        <footer>
          {diagnostics.length > 0 && (
            <button
              className="fsm-review"
              aria-label={
                diagnostics.filter((d) => d.severity === 'error').length +
                ' errors, ' +
                diagnostics.filter((d) => d.severity === 'warning').length +
                ' warnings'
              }
              aria-expanded={review}
              aria-controls="fsm-issues"
              title="Review diagram and syntax checks"
              onClick={() => setReview(!review)}
            >
              <IssueCount items={diagnostics} severity="error" />
              <IssueCount items={diagnostics} severity="warning" />
              <ChevronDown size={14} />
            </button>
          )}
          <p role="status" className="truncate">
            {feedback === 'selected'
              ? 'Code selected. Press Ctrl+C or ⌘C to copy.'
              : (!review && diagnostics[focus?.issue]?.message) ||
                (draft
                  ? 'Review the flagged RTL conditions before using this draft.'
                  : diagnostics.length
                    ? 'Checks cover common condition and diagram issues. Verify the RTL in your simulator.'
                    : 'Select a state, transition or code line to locate its match.')}
          </p>
          <button className="outline-btn" onClick={copy} disabled={!code}>
            {feedback === 'copied' ? (
              <>
                <Check size={15} />
                Copied
              </>
            ) : (
              <>
                <Copy size={15} />
                Copy code
              </>
            )}
          </button>
          <button
            className="primary"
            disabled={!code}
            onClick={() => download(new Blob([code], { type: 'text/plain;charset=utf-8' }), filename)}
          >
            <Download size={15} />
            {draft ? 'Download draft .sv' : 'Download .sv'}
          </button>
        </footer>
      </div>
    </dialog>
  )
}
