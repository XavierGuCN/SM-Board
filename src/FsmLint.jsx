import React, { useMemo, useState } from 'react'
import { CircleAlert, TriangleAlert, Info, X, LocateFixed, ChevronRight, RotateCcw } from 'lucide-react'
import { transitionPriorities } from './priorities'
import { issueKey } from './lintSettings'
import './fsm-lint.css'

const levels = { error: 'Error', warning: 'Warning', info: 'Info' }
const icons = { error: CircleAlert, warning: TriangleAlert, info: Info }
const tabs = { all: 'All', error: 'Errors', warning: 'Warnings', info: 'Info', ignored: 'Ignored' }

export function LintSummary({ lint }) {
  const { open, toggle, groups, pending, failed } = lint
  const counts = Object.keys(levels).map((key) => [key, groups[key].length])
  const summary = failed
    ? 'Analysis incomplete'
    : counts.map(([k, n]) => n + ' ' + (n === 1 ? levels[k] : tabs[k])).join(', ')
  return (
    <button
      className="floating lint-summary"
      aria-label={'FSM Lint · ' + summary}
      aria-expanded={open}
      aria-busy={pending}
      title={'FSM Lint · ' + summary}
      onClick={toggle}
    >
      <TriangleAlert size={16} className="lint-error" />
      <strong>FSM Lint</strong>
      {failed ? (
        <span className="lint-error">Incomplete</span>
      ) : (
        counts.map(([k, n]) => (
          <span key={k} className={'lint-count lint-' + k}>
            {n}
            <span>{n === 1 ? levels[k] : tabs[k]}</span>
            <b>{levels[k][0]}</b>
          </span>
        ))
      )}
    </button>
  )
}

// Index the visible identifiers separately. No presentation strings participate
// in identity, comparison or persistence.
function objectNames(doc) {
  const states = new Map(doc.states.map((s) => [s.id, s.code]))
  const signals = new Map(doc.signals.map((s) => [s.id, s.name]))
  const priorities = transitionPriorities(doc)
  const boxes = new Map(),
    edges = new Map()
  for (const edge of doc.transitions) {
    const { box, label } = priorities.get(edge.id)
    if (box && !boxes.has(box.id)) boxes.set(box.id, label)
    edges.set(
      edge.id,
      box ? label + ' → ' + (states.get(edge.to) ?? '?') : (states.get(edge.from) ?? '?') + ' · ' + label,
    )
  }
  return ({ kind, id, signalId }) => {
    if (kind === 'edge') return edges.get(id) ?? 'Transition'
    if (kind === 'text') return boxes.get(id) ?? 'Global condition'
    if (kind === 'signal') return signals.get(id) ?? 'Output signals'
    if (kind === 'output') return (states.get(id) ?? 'State') + ' · ' + (signals.get(signalId) ?? 'Output')
    return states.get(id) ?? (kind === 'encoding' ? 'State Encoding' : 'Project')
  }
}

function Divider({ height, setHeight }) {
  function resize(e) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const rect = e.currentTarget.closest('.main').getBoundingClientRect()
    setHeight(Math.max(16, Math.min(65, Math.round(((rect.bottom - e.clientY) * 100) / rect.height))))
  }
  return (
    <div
      className="lint-divider"
      role="separator"
      tabIndex={0}
      aria-orientation="horizontal"
      aria-label="Resize FSM Lint"
      aria-valuenow={height}
      aria-valuemin={16}
      aria-valuemax={65}
      onPointerDown={(e) => {
        if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={resize}
      onDoubleClick={() => setHeight(28)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          setHeight(Math.max(16, Math.min(65, height + (e.key === 'ArrowUp' ? 4 : -4))))
        }
      }}
    />
  )
}

function Issue({ issue, selected, ignored, name, locate, ignore }) {
  const { rule, severity, message, detail, targets } = issue
  const [expanded, setExpanded] = useState(false)
  const [limit, setLimit] = useState(48)
  const Icon = icons[severity]
  const first = targets[0] ?? { kind: 'project' }
  const label = name(first)
  const more = targets.length > 1 || detail
  function go(target) {
    locate(issue, target)
    if (more) setExpanded(true)
  }
  return (
    <div className={'lint-issue' + (selected ? ' selected' : '')} data-rule={rule}>
      <div className="lint-row" onClick={() => go(first)}>
        <button
          className="lint-disclose"
          aria-expanded={expanded}
          aria-label={'Details for ' + rule + ' ' + label}
          disabled={!more}
          onClick={(e) => {
            e.stopPropagation()
            setExpanded(!expanded)
          }}
        >
          <ChevronRight size={14} />
        </button>
        <button
          className="lint-reason"
          title={message}
          aria-label={levels[severity] + ' ' + rule + ' · ' + label + ' · ' + message}
        >
          <span className={'lint-level lint-' + severity}>
            <Icon size={15} />
            <span>{levels[severity]}</span>
          </span>
          <span className="lint-rule">{rule}</span>
          <span className="lint-object">
            <span className="truncate" title={label}>
              {label}
            </span>
            {targets.length > 1 && <small>+{targets.length - 1}</small>}
          </span>
          <span className="lint-message">{message}</span>
        </button>
        <button className="lint-go" aria-label="Locate" title="Locate">
          <LocateFixed size={14} />
          <span>Locate</span>
        </button>
        <button
          className="lint-ignore"
          onClick={(e) => {
            e.stopPropagation()
            ignore(issue, ignored)
          }}
        >
          {ignored ? 'Restore' : 'Ignore'}
        </button>
      </div>
      {expanded && (
        <div className="lint-detail">
          {detail && <div>{detail}</div>}
          {targets.length > 1 && (
            <div className="lint-related">
              {targets.slice(0, limit).map((target, i) => (
                <button key={i} onClick={() => go(target)}>
                  {name(target)}
                </button>
              ))}
              {targets.length > limit && <button onClick={() => setLimit(limit + 48)}>Show more</button>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function LintPanel({ lint, doc, locate, canClose }) {
  const [filter, setFilter] = useState('all')
  const [limit, setLimit] = useState(80)
  const { groups, failed, retry, pending, selected, setSelected, toggleIgnore } = lint
  const issues = groups[filter]
  const name = useMemo(() => objectNames(doc), [doc.states, doc.transitions, doc.texts, doc.signals])
  function go(issue, target) {
    setSelected(issueKey(issue))
    locate(target)
  }
  return (
    <section
      className="lint-panel"
      aria-label="FSM Lint"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && canClose && !e.target.closest('input,textarea,select,[contenteditable]')) {
          e.stopPropagation()
          lint.toggle()
        }
        if (['Delete', 'Backspace', ' '].includes(e.key)) e.stopPropagation()
      }}
    >
      <Divider {...lint} />
      <div className="lint-head">
        <strong>FSM Lint</strong>
        <div className="lint-tabs" role="group" aria-label="Filter checks">
          {Object.entries(tabs).map(([k, label]) => (
            <button
              key={k}
              aria-pressed={filter === k}
              onClick={() => {
                setFilter(k)
                setLimit(80)
                setSelected(null)
              }}
            >
              {label} <span>{groups[k].length}</span>
            </button>
          ))}
        </div>
        <button className="small-icon" aria-label="Close FSM Lint" title="Close FSM Lint" onClick={lint.toggle}>
          <X size={16} />
        </button>
      </div>
      <div
        className="lint-list"
        key={filter}
        aria-busy={pending}
        inert={pending}
        onScroll={(e) => {
          const el = e.currentTarget
          if (issues.length > limit && el.scrollHeight - el.scrollTop - el.clientHeight < 200)
            setLimit(limit + 80)
        }}
      >
        {failed ? (
          <div className="lint-empty">
            Analysis incomplete{' '}
            <button onClick={retry}>
              <RotateCcw size={15} />
              Retry
            </button>
          </div>
        ) : issues.length === 0 ? (
          <div className="lint-empty">
            {pending ? 'Checking…' : filter === 'ignored' ? 'No ignored issues' : 'No issues found'}
          </div>
        ) : (
          issues
            .slice(0, limit)
            .map((issue) => (
              <Issue
                key={issueKey(issue)}
                issue={issue}
                selected={issueKey(issue) === selected}
                ignored={filter === 'ignored'}
                name={name}
                locate={go}
                ignore={toggleIgnore}
              />
            ))
        )}
        {issues.length > limit && (
          <button className="lint-more" onClick={() => setLimit(limit + 80)}>
            Show more
          </button>
        )}
      </div>
    </section>
  )
}

// Screen-space decorations. This SVG is a sibling of the actual drawing,
// never an input to the renderer, router, pointer picking or image export.
export function LintOverlay({ lint, graph, view }) {
  const { groups, focused } = lint
  const markers = useMemo(() => {
    const map = new Map()
    for (const issue of groups.all) {
      const visited = new Set()
      // One marker at the offending item. Causes and other affected branches
      // are navigation targets, not additional errors on those branches.
      const peers = ['ST02', 'ST03', 'ST09', 'EN02', 'RT04', 'RT05', 'RT07'].includes(issue.rule)
      for (const [i, { kind, id }] of issue.targets.entries()) {
        const primary = i === 0 || peers || (issue.rule === 'AL01' && kind === 'edge')
        if (!primary && issue !== focused) continue
        if (!id || kind === 'project' || kind === 'signal') continue
        const key = (kind === 'edge' ? 'edge:' : 'node:') + id
        if (visited.has(key)) continue
        visited.add(key)
        if (!map.has(key)) map.set(key, { severity: issue.severity, count: 0 })
        const m = map.get(key)
        if (primary) m.count++
        if (issue === focused) m.active = issue.severity
      }
    }
    return map
  }, [groups, focused])
  const nodes = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes])
  function mark(obj, edge) {
    const key = (edge ? 'edge:' : 'node:') + obj.id
    const marker = markers.get(key)
    if (!marker) return
    const { count, severity, active } = marker
    const z = view.z
    const center = edge ? obj.mid : obj
    const width = (edge ? obj.labelWidth : obj.w) || 0
    const height = (edge ? obj.labelHeight : obj.h) || 0
    const left = center.x - width / 2,
      top = center.y - height / 2
    let x = left * z - 14,
      y = top * z - 4
    if (edge) {
      // Short horizontal runs often leave no room beside a label. Prefer the
      // space above them and keep the arrow and both endpoints unobstructed.
      x = (left + width) * z + 14
      y = center.y * z
      const tight = [nodes.get(obj.from), nodes.get(obj.to)].some(
        (n) => n && y > n.top * z - 14 && y < n.bottom * z + 14 && x > n.left * z - 26 && x < n.right * z + 16,
      )
      const horizontal = Math.abs(obj.start.y - obj.end.y) < 2
      if (tight || horizontal) {
        x = center.x * z
        y = top * z - 13
      }
    }
    x += view.x
    y += view.y
    const Icon = icons[severity]
    return (
      <g key={key} className={'lint-' + severity} data-lint-target={obj.id}>
        {active && (
          <g
            className={'lint-' + active}
            transform={'translate(' + view.x + ' ' + view.y + ') scale(' + z + ')'}
            fill="none"
            stroke="currentColor"
            strokeOpacity=".78"
            strokeWidth={2 / z}
          >
            {edge && !width ? (
              <path d={obj.path} />
            ) : (
              <rect
                x={left - 3 / z}
                y={top - 3 / z}
                width={width + 6 / z}
                height={height + 6 / z}
                rx={edge ? 4 / z : 0}
                strokeWidth={1.5 / z}
                strokeDasharray={edge ? undefined : 5 / z + ' ' + 3 / z}
              />
            )}
          </g>
        )}
        {count > 0 && (
          <g transform={'translate(' + x + ' ' + y + ')'}>
            <circle r="10" fill="var(--canvas)" />
            <Icon x="-8" y="-8" size={16} strokeWidth={2.2} />
            {count > 1 && (
              <text
                x={edge ? 10 : -10}
                y={4}
                textAnchor={edge ? 'start' : 'end'}
                fontSize="11"
                fontWeight="600"
                fill="currentColor"
                stroke="var(--canvas)"
                strokeWidth={4}
                paintOrder="stroke"
              >
                {count}
              </text>
            )}
          </g>
        )}
      </g>
    )
  }
  return (
    <svg aria-hidden="true" className="lint-overlay">
      {graph.edges.map((e) => mark(e, true))}
      {graph.nodes.map((n) => mark(n, false))}
    </svg>
  )
}
