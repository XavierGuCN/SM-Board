import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { transitionPriorities } from './priorities.js'
import './transition-table.css'

function indexEdges(doc) {
  const targets = new Map(doc.states.map((state) => [state.id, new Map()]))
  const sources = new Map(doc.texts.filter((t) => t.role !== 'note').map((t) => [t.id, t.text]))
  const globals = new Map()
  const priorities = transitionPriorities(doc)
  let count = 0
  for (const edge of doc.transitions) {
    const global = sources.has(edge.from)
    const row = global ? globals : targets.get(edge.from)
    if (!row || !targets.has(edge.to) || edge.from === edge.to) continue
    if (!row.has(edge.to)) row.set(edge.to, [])
    const text = [sources.get(edge.from), edge.label].filter(Boolean).join(' · ')
    row.get(edge.to).push(priorities.get(edge.id).label + '  ' + (text || '未填写条件'))
    if (!global) count++
  }
  return { targets, globals, count }
}

const fullName = (state) => state.code + ' · ' + state.name

function Heading({ state, scope }) {
  return (
    <th scope={scope} title={fullName(state)}>
      <b className="truncate">{state.code}</b>
      <span className="truncate">{state.name}</span>
    </th>
  )
}

// Keep the DOM proportional to the visible rows on large machines. The table
// height is capped at 900px, so two extra blocks cover both scroll directions.
const rowHeight = 50
const block = 10

function Matrix({ states, targets, globals }) {
  const [start, setStart] = useState(0)
  const end = states.length > 60 ? Math.min(start + 4 * block, states.length) : states.length
  const currentHeader = useRef(null)
  function highlight(cell) {
    const header = cell?.closest('table')?.tHead.rows[0].cells[cell.cellIndex]
    currentHeader.current?.removeAttribute('data-active')
    currentHeader.current = header
    header?.setAttribute('data-active', '')
  }
  function trackScroll(e) {
    if (states.length <= 60) return
    const first = Math.floor(e.currentTarget.scrollTop / rowHeight / block)
    setStart(Math.max(0, (first - 1) * block))
  }
  return (
    <div className="sm-scroll tt-scroll" tabIndex={0} onScroll={trackScroll}>
      <table
        className="tt-matrix"
        aria-label="状态转移关系"
        aria-rowcount={states.length + 1}
        style={{ '--tt-columns': states.length, '--tt-height': rowHeight + 'px' }}
      >
        <thead>
          <tr>
            <th scope="col" className="tt-corner">
              起点 ↓　终点 →
            </th>
            {states.map((s) => (
              <Heading state={s} scope="col" key={s.id} />
            ))}
          </tr>
        </thead>
        <tbody
          onMouseOver={(event) => highlight(event.target.closest('td[data-to]'))}
          onMouseLeave={() => highlight(null)}
        >
          {start > 0 && <Spacer rows={start} />}
          {states.slice(start, end).map((from, i) => {
            const row = targets.get(from.id)
            return (
              <tr key={from.id} aria-rowindex={start + i + 2} data-from={from.id}>
                <Heading state={from} scope="row" />
                {states.map((to) => {
                  // The diagonal is always excluded, including when a global rule targets this state.
                  if (from.id === to.id) {
                    return (
                      <td key={to.id} data-to={to.id} className="tt-ignored" aria-label="自环，不计入统计">
                        —
                      </td>
                    )
                  }
                  const local = row.get(to.id)
                  const global = globals?.get(to.id)
                  const conditions = local && global ? local.concat(global) : local || global
                  const title =
                    conditions && fullName(from) + ' → ' + fullName(to) + '\n' + conditions.join('\n')
                  return (
                    <td
                      key={to.id}
                      data-to={to.id}
                      className={conditions ? 'tt-connected' : undefined}
                      title={title}
                      aria-label={conditions ? '有转移，' + conditions.join('，') : '无转移'}
                    >
                      {conditions ? '✓' : ''}
                    </td>
                  )
                })}
              </tr>
            )
          })}
          {end < states.length && <Spacer rows={states.length - end} />}
        </tbody>
      </table>
    </div>
  )
}

function Spacer({ rows }) {
  return <tr aria-hidden="true" style={{ height: rows * rowHeight }} />
}

export default function TransitionTable({ doc, close }) {
  const dialog = useRef(null)
  const [includeGlobal, setIncludeGlobal] = useState(false)
  const { targets, globals, count } = useMemo(() => indexEdges(doc), [doc])
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  const size = doc.states.length
  return (
    <dialog
      ref={dialog}
      className="sm-dialog tt-dialog"
      style={{ '--tt-width': Math.min(1120, Math.max(560, 224 + size * 106)) + 'px' }}
      aria-labelledby="tt-title"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="sm-inner">
        <header className="sm-header">
          <div className="sm-titleblock">
            <h2 id="tt-title">状态机转移表</h2>
            <p>
              {size} 个状态 · {count} 条直接转移
            </p>
          </div>
          {globals.size > 0 && (
            <label className="tt-global" title="将全局条件视为从任意状态到目标状态的转移">
              <input
                type="checkbox"
                checked={includeGlobal}
                onChange={(e) => setIncludeGlobal(e.target.checked)}
              />
              计入全局条件
            </label>
          )}
          <button type="button" className="sm-dismiss" aria-label="关闭" onClick={close}>
            <X size={18} />
          </button>
        </header>
        {size ? (
          <>
            <Matrix states={doc.states} targets={targets} globals={includeGlobal ? globals : null} />
            <footer className="tt-legend">
              <span>
                <b className="tt-connected" aria-hidden="true">
                  ✓
                </b>{' '}
                有转移
              </span>
              <span>
                <b aria-hidden="true" /> 无转移
              </span>
              <span>
                <b className="tt-ignored" aria-hidden="true">
                  —
                </b>{' '}
                忽略自环
              </span>
              <p>{includeGlobal ? '全局条件的目标可从其他状态进入。' : '只统计不同状态间的直接转移。'}</p>
            </footer>
          </>
        ) : (
          <div className="sm-empty">
            <strong>还没有状态</strong>
            <p>在画布中添加状态后，可在此查看转移关系。</p>
          </div>
        )}
      </div>
    </dialog>
  )
}
