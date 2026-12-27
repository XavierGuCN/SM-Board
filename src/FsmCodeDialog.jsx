import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, CodeXml, Copy, Download, FileCode2, TriangleAlert, X } from 'lucide-react'
import { download, fileName } from './files.js'
import { fsmDefaults, generateFsmCode, indentSizes, normalizeIndentSize } from './fsmCode.js'
import { highlightVerilog } from './verilogHighlight.js'
import './fsm-code.css'

const fields = { current: 'Current state', next: 'Next state', clock: 'Clock', reset: 'Reset (active low)' }
const links = ['Parameters', 'Part 1', 'Part 2', 'Part 3']

const indentKey = 'stateflow.fsm.indentSize'

function initialOptions() {
  let size
  try {
    size = Number(localStorage.getItem(indentKey))
  } catch {}
  return { ...fsmDefaults, indentSize: normalizeIndentSize(size) }
}

function selectCode(node) {
  const range = document.createRange()
  range.selectNodeContents(node)
  const selection = window.getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
}

const Source = React.memo(function Source({ code, source }) {
  const lines = highlightVerilog(code)
  // Keep line numbers outside the text so selecting and copying a region
  // returns only the HDL. Tokens are text nodes, even for pasted markup.
  return (
    <code ref={source}>
      {lines.map((tokens, i) => (
        <React.Fragment key={i}>
          {i > 0 && '\n'}
          {i < lines.length - 1 && (
            <span className="fsm-line" data-line={i + 1}>
              {tokens.map(({ kind, text }, j) =>
                kind === 'plain' ? (
                  text
                ) : (
                  <span className={'sv-' + kind} key={j}>
                    {text}
                  </span>
                ),
              )}
            </span>
          )}
        </React.Fragment>
      ))}
    </code>
  )
})

export default function FsmCodeDialog({ doc, close }) {
  const dialog = useRef()
  const source = useRef()
  const timer = useRef()
  const [options, setOptions] = useState(initialOptions)
  const [feedback, setFeedback] = useState('')
  const { code, parts, error, warnings } = useMemo(() => generateFsmCode(doc, options), [doc, options])
  const filename = fileName(doc.name + '_fsm.sv')
  useLayoutEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])

  function changeIndent(e) {
    const indentSize = Number(e.target.value)
    setFeedback('')
    setOptions({ ...options, indentSize })
    try {
      localStorage.setItem(indentKey, String(indentSize))
    } catch {}
  }

  function jump(index) {
    if (!source.current) return
    const line = parts.slice(0, index).reduce((n, text) => n + text.split('\n').length + 1, 1)
    const target = source.current.querySelector('[data-line="' + line + '"]')
    const viewport = source.current.parentElement
    viewport.scrollTop = target.offsetTop - 6
    viewport.scrollLeft = 0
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
          <button className="small-icon" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <div className="fsm-fields">
          {Object.entries(fields).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                className="field"
                value={options[key]}
                placeholder={fsmDefaults[key]}
                spellCheck={false}
                autoCapitalize="none"
                autoComplete="off"
                maxLength={128}
                onChange={(e) => {
                  setFeedback('')
                  setOptions({ ...options, [key]: e.target.value })
                }}
              />
            </label>
          ))}
        </div>
        <div className="fsm-editor">
          <div className="fsm-file">
            <FileCode2 size={15} />
            <span className="truncate" title={filename}>
              {filename}
            </span>
            <nav aria-label="Jump to code section">
              {links.map((label, i) => (
                <button disabled={!code} key={label} onClick={() => jump(i)}>
                  {label}
                </button>
              ))}
            </nav>
            <label className="fsm-indent">
              <span>Indent</span>
              <select aria-label="Indentation" value={options.indentSize} onChange={changeIndent}>
                {indentSizes.map((size) => (
                  <option key={size} value={size}>
                    {size} {size === 1 ? 'space' : 'spaces'}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {error ? (
            <p role="alert" className="fsm-error">
              {error}
            </p>
          ) : (
            <pre
              tabIndex={0}
              aria-label="Verilog code preview"
              style={{ tabSize: options.indentSize }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
                  e.preventDefault()
                  selectCode(source.current)
                }
              }}
            >
              <Source code={code} source={source} />
            </pre>
          )}
        </div>
        {warnings.length > 0 && (
          <details className="fsm-warnings">
            <summary>
              <TriangleAlert size={14} />
              Review {warnings.length} {warnings.length === 1 ? 'warning' : 'warnings'}
            </summary>
            <ul>
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </details>
        )}
        <footer>
          <p role="status">
            {feedback === 'selected'
              ? 'Code selected. Press Ctrl+C or ⌘C to copy.'
              : 'Insert these blocks inside your module. Each condition is written on one line.'}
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
            Download .sv
          </button>
        </footer>
      </div>
    </dialog>
  )
}
