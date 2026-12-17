import React from 'react'
import { ChevronRight } from 'lucide-react'
import { setRemarkMode, setTextAnchor } from './annotations.js'
import './anchors.css'

const modes = [
  ['inline', '框内'],
  ['anchored', '锚定状态'],
  ['free', '自由模式'],
]

export function AnchorFields({ doc, item, commit, remark = false, choose, locate }) {
  const box = remark ? doc.texts.find((t) => t.noteFor === item.id) : item
  const mode = !box ? 'inline' : box.anchor ? 'anchored' : 'free'
  const label = remark ? '备注位置' : '位置模式'

  function change(next) {
    if (next === mode) return
    if (remark) commit(setRemarkMode(doc, item.id, next))
    else commit(setTextAnchor(doc, item.id, next === 'anchored' ? item.noteFor : null))
  }

  return (
    <>
      <div className="label-row">
        <span>{label}</span>
        {remark && box && (
          <button
            className="text-btn remark-format"
            onClick={() => {
              choose({ kind: 'text', id: box.id })
              locate(box.id)
            }}
          >
            设置备注样式
            <ChevronRight size={13} />
          </button>
        )}
      </div>
      <div className="note-border anchor-modes" role="group" aria-label={label}>
        {modes.map(([key, name]) =>
          key === 'inline' && !remark ? null : (
            <button
              key={key}
              aria-pressed={mode === key}
              disabled={key === 'anchored' && !doc.states.length}
              onClick={() => change(key)}
            >
              {name}
            </button>
          ),
        )}
      </div>
      {mode === 'anchored' && (
        <label className="anchor-target">
          锚定目标
          <select
            className="field"
            aria-label="锚定目标"
            value={box.anchor.id}
            onChange={(e) => commit(setTextAnchor(doc, box.id, e.target.value))}
          >
            {doc.states.map((state) => (
              <option key={state.id} value={state.id}>
                {state.code} · {state.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {mode !== 'inline' && (
        <p className="helper text-connect-hint">
          {!doc.states.length
            ? '添加状态后即可锚定。'
            : mode === 'anchored'
              ? '跟随目标状态移动，拖动可调整相对位置。'
              : '位置固定在画布上，可随时拖动。'}
        </p>
      )}
    </>
  )
}
