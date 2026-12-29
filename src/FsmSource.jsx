import React, { memo, useLayoutEffect, useMemo, useRef } from 'react'
import { FileCode2 } from 'lucide-react'
import { highlightVerilog } from './verilogHighlight.js'

const links = ['Parameters', 'Part 1', 'Part 2', 'Part 3']

export function selectCode(node) {
  const range = document.createRange()
  range.selectNodeContents(node)
  const selection = window.getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
}

export function matches(target, selection) {
  if (!target || !selection) return false
  if (selection.kind === 'text' && target.boxId === selection.id) return true
  if (selection.kind === 'signal' && target.signalId === selection.id) return true
  if (target.kind !== selection.kind || target.signalId !== selection.signalId) return false
  return target.id === selection.id || !!target.stateIds?.includes(selection.id)
}

function primaryLine(lines, focus) {
  if (!focus) return null
  const { target, line } = focus
  if (line) return lines[line - 1]
  if (target.kind === 'state' && target.signalId) {
    // Redundant, empty and Hold cells point at the output's always block
    // or the counter's explicit fallback. Invalid names have a declaration only.
    let fallback
    for (const l of lines) {
      if (l.role === 'branch' && matches(l.target, target)) {
        if (!l.references || l.references.some((ref) => ref.id === target.id)) return l
      }
      if (l.target?.kind !== 'signal' || l.target.id !== target.signalId) continue
      if (l.role === 'output-hold' || l.role === 'output-declaration') fallback = l
    }
    return fallback
  }
  if (target.kind === 'state') return lines.find((l) => l.role === 'case' && matches(l.target, target))
  return lines.find((l) => matches(l.target, target))
}

// Split syntax tokens at the exact character offsets reported by the checks.
// The RT03 reminder is already a real Verilog comment. Other inline messages
// are CSS decorations and stay out of the copied source.
function contents(line, tokens, selectedIssue) {
  const marks = (line.issues || []).filter((i) => i.start !== undefined)
  if (line.reference) marks.push(line.reference)
  if (line.references) marks.push(...line.references)
  marks.sort((a, b) => a.start - b.start)
  let index = 0
  const elements = []
  let start = 0
  for (const { kind, text } of tokens) {
    const end = start + text.length
    while (start < end) {
      while (index < marks.length && marks[index].end <= start) index++
      const next = marks[index]
      const mark = next?.start <= start ? next : null
      const stop = Math.min(end, mark?.end ?? next?.start ?? end)
      const value = line.text.slice(start, stop)
      elements.push(
        kind === 'plain' && !mark ? (
          value
        ) : (
          <span
            key={start}
            className={'sv-' + kind}
            data-ref={mark?.id}
            data-issue={mark?.index}
            data-current-issue={mark && mark === selectedIssue ? 'true' : undefined}
            data-severity={mark?.severity}
            title={mark?.message || (mark?.id ? 'Locate ' + value : undefined)}
          >
            {value}
          </span>
        ),
      )
      start = stop
    }
  }
  return elements
}

// Output matrices can generate thousands of rows. Leave unaffected blocks
// mounted and untouched when jumping between an output cell and its code.
const blockSize = 128
const CodeBlock = memo(function CodeBlock({ lines, highlighted, active, currentIssue, selection }) {
  const tokens = useMemo(
    () => lines.map((line) => contents(line, highlighted[line.number - 1])),
    [lines, highlighted],
  )
  return lines.map((line, i) => {
    const selected = active === line
    const issue =
      selected && currentIssue
        ? currentIssue
        : line.issues?.find((d) => d.severity === 'error') || line.issues?.[0]
    return (
      <React.Fragment key={line.number}>
        <span
          className={'fsm-line' + (selected ? ' active' : matches(line.target, selection) ? ' related' : '')}
          data-line={line.number}
          data-kind={line.target?.kind}
          data-object={line.target?.id}
          data-signal={line.target?.signalId}
          data-role={line.role}
          data-severity={issue?.severity}
          data-message={issue?.rule === 'RT03' ? undefined : issue?.message}
          title={issue?.message}
          aria-current={selected ? 'location' : undefined}
        >
          {selected && currentIssue ? contents(line, highlighted[line.number - 1], currentIssue) : tokens[i]}
        </span>
        {'\n'}
      </React.Fragment>
    )
  })
})

export default function FsmSource({ result, source, filename, indentSize, focus, onFocus }) {
  const { lines, code, error, sections, diagnostics } = result
  const currentIssue = diagnostics[focus?.issue]
  const active = currentIssue?.line ? lines[currentIssue.line - 1] : primaryLine(lines, focus)
  const highlighted = useMemo(() => highlightVerilog(code), [code])
  const blocks = useMemo(() => {
    const chunks = []
    for (let i = 0; i < lines.length; i += blockSize) chunks.push(lines.slice(i, i + blockSize))
    return chunks
  }, [lines])
  const preview = useRef(null)
  function jump(number, issue, top = false) {
    const viewport = preview.current
    const target = source.current?.children[number - 1]
    if (!target || !viewport) return
    viewport.scrollTop = target.offsetTop - (top ? 6 : viewport.clientHeight * 0.35)
    const mark = issue
      ? target.querySelector('[data-issue="' + issue.index + '"]')
      : !top &&
        focus?.target.signalId &&
        target.querySelector('[data-ref="' + CSS.escape(focus.target.id) + '"]')
    viewport.scrollLeft = mark ? Math.max(0, mark.offsetLeft - viewport.clientWidth * 0.55) : 0
  }
  useLayoutEffect(() => {
    if (focus?.reveal && active) jump(active.number, currentIssue)
  }, [focus, active, currentIssue])

  function selectLine(number, reference, reveal = false, issue) {
    const line = lines[number - 1]
    if (!line?.target) return
    const target = reference ? { kind: 'state', id: reference, signalId: line.target.signalId } : line.target
    onFocus({ target: { ...target, locate: true }, line: number, reveal, issue })
  }
  function click(e) {
    if (!window.getSelection()?.isCollapsed) return
    const line = e.target.closest('[data-line]')
    if (line)
      selectLine(
        Number(line.dataset.line),
        e.target.dataset.ref,
        false,
        e.target.dataset.issue === undefined ? undefined : Number(e.target.dataset.issue),
      )
  }
  function keyDown(e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault()
      selectCode(source.current)
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
      const step = e.key === 'ArrowDown' ? 1 : -1
      const start = active?.number ?? (step > 0 ? 0 : lines.length + 1)
      for (let n = start + step; n > 0 && n <= lines.length; n += step)
        if (lines[n - 1].target) {
          e.preventDefault()
          selectLine(n, null, true)
          break
        }
    }
  }
  return (
    <section className="fsm-editor" aria-label="FSM code">
      <div className="fsm-file">
        <FileCode2 size={15} />
        <span className="truncate" title={filename}>
          {filename}
        </span>
        <nav aria-label="Jump to code section">
          {links.map((label, i) => (
            <button disabled={!code} key={label} onClick={() => jump(sections[i] + 1, null, true)}>
              {label}
              {label === 'Part 3' && <span className="fsm-beta">Beta</span>}
            </button>
          ))}
        </nav>
      </div>
      {error ? (
        <p role="alert" className="fsm-error">
          {error}
        </p>
      ) : (
        <pre
          ref={preview}
          tabIndex={0}
          aria-label="Verilog code preview"
          style={{ tabSize: indentSize }}
          onKeyDown={keyDown}
          onClick={click}
        >
          <code ref={source}>
            {blocks.map((block) => {
              const selected =
                active && active.number >= block[0].number && active.number <= block.at(-1).number
              const related = block.some((l) => matches(l.target, focus?.target))
              return (
                <CodeBlock
                  key={block[0].number}
                  lines={block}
                  highlighted={highlighted}
                  active={selected ? active : null}
                  currentIssue={selected ? currentIssue : null}
                  selection={related ? focus.target : null}
                />
              )
            })}
          </code>
        </pre>
      )}
    </section>
  )
}
