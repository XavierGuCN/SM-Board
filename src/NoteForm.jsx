import React, { useState } from 'react'
import { AlignLeft, AlignCenter, AlignRight, Bold, CornerDownLeft, Trash2 } from 'lucide-react'
import { AnchorFields } from './AnchorFields'
import { editRemark, setRemarkMode } from './annotations.js'

export function NoteField({ kind, item, onChange, editNote, children }) {
  const state = kind === 'state'
  const id = state ? 'note' : 'transition-note'
  const label = state ? 'State note' : 'Transition note'
  return (
    <>
      <div className="label-row">
        <label className="label" htmlFor={id}>
          {label}
        </label>
        <button
          className="text-btn push"
          aria-label={'Open ' + label.toLowerCase() + ' editor'}
          title="Open note editor"
          onClick={() => editNote({ kind, id: item.id, field: 'note' })}
        >
          Edit
        </button>
        {children}
      </div>
      <textarea
        id={id}
        className="field"
        placeholder="Enter a note…"
        value={item.note ?? ''}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        maxLength={32768}
      />
    </>
  )
}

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
          Text content
          {owner && (
            <span className="truncate remark-owner">
              {owner.code} · {owner.name}
            </span>
          )}
        </label>
        <textarea
          id="text-condition"
          className="field"
          aria-label="Text content"
          placeholder={owner ? 'Enter a note…' : 'Enter a title, description, or note…'}
          value={item.text}
          onChange={(e) => set('text', e.target.value, true)}
          rows={5}
          maxLength={32768}
        />
        <AnchorFields {...{ doc, item, commit }} />
        <div className="note-controls">
          <PixelField
            label="Font size"
            value={fontSize}
            min={10}
            max={64}
            onChange={(n) => set('fontSize', n, true)}
          />
          <div role="group" className="note-typeset" aria-label="Text formatting">
            <button
              aria-label="Bold"
              title="Bold"
              aria-pressed={!!item.bold}
              onClick={() => set('bold', !item.bold)}
            >
              <Bold size={16} />
            </button>
            <i className="split" />
            {[
              [AlignLeft, 'left', 'Align left'],
              [AlignCenter, 'center', 'Align center'],
              [AlignRight, 'right', 'Align right'],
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
          label="Text box width"
          value={width}
          min={80}
          max={800}
          onChange={(n) => set('width', n, true)}
        />
        <input
          aria-label="Adjust text box width"
          className="note-width"
          type="range"
          min={80}
          max={800}
          value={width}
          onChange={(e) => set('width', Number(e.target.value), true)}
        />
        <div className="label">Border</div>
        <div role="group" className="note-border" aria-label="Text box border">
          {[
            ['none', 'No border'],
            ['solid', 'Solid'],
            ['dashed', 'Dashed'],
          ].map(([id, name]) => (
            <button
              key={id}
              aria-label={id === 'none' ? name : name + ' border'}
              aria-pressed={border === id}
              onClick={() => set('border', id)}
            >
              {name}
            </button>
          ))}
        </div>
        {!owner && (
          <p className="helper text-connect-hint">Use a global condition to connect text to a state.</p>
        )}
      </section>
      {owner ? (
        <button
          className="remove-btn"
          onClick={() => {
            commit(setRemarkMode(doc, owner.id, 'hover'))
            choose({ kind: 'state', id: owner.id })
            locate(owner.id)
          }}
        >
          <CornerDownLeft size={15} />
          Show note on hover
        </button>
      ) : (
        <button className="remove-btn" onClick={remove}>
          <Trash2 size={15} />
          Delete text box
        </button>
      )}
    </>
  )
}
