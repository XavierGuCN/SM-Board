import React, { useState } from 'react'
import { AlignLeft, AlignCenter, AlignRight, Bold, CornerDownLeft, Trash2 } from 'lucide-react'
import { AnchorFields } from './AnchorFields'
import { editRemark, setRemarkMode } from './annotations.js'

function PixelField({ label, value, min, max, onChange }) {
  const [draft, setDraft] = useState(null)
  function change(raw) {
    setDraft(raw)
    const num = Number(raw)
    if (Number.isInteger(num) && num >= min && num <= max) onChange(num)
  }
  return (
    <label className="pixel-setting">
      <span>{label}</span>
      <span className="pixel-input">
        <input
          type="number"
          className="field code"
          aria-label={label}
          value={draft ?? value}
          min={min}
          max={max}
          step="1"
          onChange={(e) => change(e.target.value)}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
        <span>px</span>
      </span>
    </label>
  )
}

export function NoteForm({ doc, item, commit, remove, choose, locate }) {
  const { align = 'left', fontSize = 16, border = 'none', width = 224 } = item
  const owner = item.noteFor && doc.states.find((s) => s.id === item.noteFor)
  function set(key, value, merge = false) {
    if (item[key] === value) return
    if (key === 'text' && owner) return commit(editRemark(doc, owner.id, value), owner.id + '-note')
    const texts = doc.texts.map((t) => (t.id === item.id ? { ...t, [key]: value } : t))
    commit({ ...doc, texts }, merge ? item.id + '-' + key : undefined)
  }
  return (
    <>
      <section className="form-group">
        <label className="label" htmlFor="text-condition">
          文本内容
          {owner && (
            <span className="truncate remark-owner">
              {owner.code} · {owner.name}
            </span>
          )}
        </label>
        <textarea
          id="text-condition"
          className="field"
          aria-label="文本内容"
          placeholder={owner ? '输入备注…' : '输入标题、说明或注释…'}
          value={item.text}
          onChange={(e) => set('text', e.target.value, true)}
          rows={5}
          maxLength={32768}
        />
        <AnchorFields {...{ doc, item, commit }} />
        <div className="note-controls">
          <PixelField
            label="字号"
            value={fontSize}
            min={10}
            max={64}
            onChange={(n) => set('fontSize', n, true)}
          />
          <div role="group" className="note-typeset" aria-label="文字格式">
            <button
              aria-label="加粗"
              title="加粗"
              aria-pressed={!!item.bold}
              onClick={() => set('bold', !item.bold)}
            >
              <Bold size={16} />
            </button>
            <i className="split" />
            {[
              [AlignLeft, 'left', '左对齐'],
              [AlignCenter, 'center', '居中对齐'],
              [AlignRight, 'right', '右对齐'],
            ].map(([Icon, id, name]) => (
              <button
                key={id}
                aria-label={name}
                title={name}
                aria-pressed={align === id}
                onClick={() => set('align', id)}
              >
                <Icon size={16} />
              </button>
            ))}
          </div>
        </div>
        <PixelField
          label="文本框宽度"
          value={width}
          min={80}
          max={800}
          onChange={(n) => set('width', n, true)}
        />
        <input
          aria-label="调整文本框宽度"
          className="note-width"
          type="range"
          min={80}
          max={800}
          value={width}
          onChange={(e) => set('width', Number(e.target.value), true)}
        />
        <div className="label">边框</div>
        <div role="group" className="note-border" aria-label="文本框边框">
          {[
            ['none', '无边框'],
            ['solid', '实线'],
            ['dashed', '虚线'],
          ].map(([id, name]) => (
            <button
              key={id}
              aria-label={id === 'none' ? name : name + '边框'}
              aria-pressed={border === id}
              onClick={() => set('border', id)}
            >
              {name}
            </button>
          ))}
        </div>
        {!owner && (
          <p className="helper text-connect-hint">普通文本只用于标注。需要连接到状态时，请使用「全局条件」。</p>
        )}
      </section>
      {owner ? (
        <button
          className="remove-btn"
          onClick={() => {
            commit(setRemarkMode(doc, owner.id, 'inline'))
            choose({ kind: 'state', id: owner.id })
            locate(owner.id)
          }}
        >
          <CornerDownLeft size={15} />
          收回框内
        </button>
      ) : (
        <button className="remove-btn" onClick={remove}>
          <Trash2 size={15} />
          删除文本框
        </button>
      )}
    </>
  )
}
