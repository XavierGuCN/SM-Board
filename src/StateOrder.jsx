import React, { useState } from 'react'
import { Check, ChevronUp, ChevronDown } from 'lucide-react'
import { numberByPosition } from './numbering'
import { moveState, moveWithKeys, useOrderDrag } from './order'
import './state-order.css'

export function StateOrder({ doc, close, save }) {
  const [draft, setDraft] = useState(() => {
    const states = numberByPosition(doc.states)
    return states === doc.states ? doc : { ...doc, states, useStateOrder: true }
  })
  const [arrange, setArrange] = useState(false)
  const move = (id, index) => setDraft((prev) => moveState(prev, id, index))
  const drag = useOrderDrag(draft.states, move)
  const changed = draft.states.some((s, i) => doc.states[i].id !== s.id || doc.states[i].code !== s.code)
  function step(e, id, index) {
    const row = e.currentTarget.parentElement
    move(id, index)
    requestAnimationFrame(() => row.scrollIntoView({ block: 'nearest' }))
  }
  return (
    <div className="order-form">
      <p className="helper">拖动状态行或使用上下按钮排序。S 编号随顺序更新，自定义编号保持不变。</p>
      <div className="order-list" ref={drag.container} role="list" aria-label="状态顺序列表">
        {draft.states.map((s, i) => (
          <div key={s.id} role="listitem" className="order-row">
            <button
              className="order-entry"
              {...drag.bind(s.id)}
              onKeyDown={(e) => moveWithKeys(e, draft, s.id, move)}
              title={s.code + ' · ' + s.name + '，拖动或按 Alt + ↑ / ↓ 调整位置'}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            >
              <span className="order-index">{i + 1}</span>
              <span className="code truncate order-code">{s.code}</span>
              <span className="code truncate order-name">{s.name}</span>
              {s.id === doc.initial && <span className="order-start">初始</span>}
            </button>
            <button
              className="small-icon order-arrow"
              aria-label={'上移 ' + s.code}
              title="上移"
              disabled={i === 0}
              onClick={(e) => step(e, s.id, i - 1)}
            >
              <ChevronUp size={16} />
            </button>
            <button
              className="small-icon order-arrow"
              aria-label={'下移 ' + s.code}
              title="下移"
              disabled={i === draft.states.length - 1}
              onClick={(e) => step(e, s.id, i + 1)}
            >
              <ChevronDown size={16} />
            </button>
          </div>
        ))}
      </div>
      <button className="check-row" role="checkbox" aria-checked={arrange} onClick={() => setArrange(!arrange)}>
        <span className="checkbox">{arrange && <Check size={13} />}</span>
        同时按此顺序纵向排列画布
      </button>
      <div className="actions">
        <button className="text-btn order-reset" disabled={!changed} onClick={() => setDraft(doc)}>
          还原顺序
        </button>
        <div className="push" />
        <button className="outline-btn" onClick={close}>
          取消
        </button>
        <button className="primary" disabled={!changed && !arrange} onClick={() => save(draft, arrange)}>
          应用顺序
        </button>
      </div>
    </div>
  )
}

export function PositionField({ doc, item, commit }) {
  if (doc.states.length < 2) return null
  const index = doc.states.findIndex((s) => s.id === item.id)
  return (
    <label className="state-order-select">
      状态顺序
      <select
        className="field"
        aria-label="状态顺序"
        value={index}
        onChange={(e) => commit(moveState(doc, item.id, Number(e.target.value)))}
      >
        {doc.states.map((s, i) => (
          <option key={i} value={i}>
            第 {i + 1} 位
          </option>
        ))}
      </select>
      <span>共 {doc.states.length} 位</span>
    </label>
  )
}
