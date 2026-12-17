import React, { memo, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, CircleAlert, Info, Plus, Trash2, X } from 'lucide-react'
import { uid } from './model.js'
import { moveState, useOrderDrag, moveSignal, useSignalOrder } from './order.js'
import './signal-manager.css'

const PRESETS = ['0', '1', 'X', 'Z', '保持']

function blankSignal() {
  return { name: '', width: 1, defaultValue: '0', color: '#888888', description: '' }
}

function saveSignal(doc, signal) {
  if (signal.id) {
    return { ...doc, signals: doc.signals.map((s) => (s.id === signal.id ? signal : s)) }
  }
  const id = uid()
  return {
    ...doc,
    signals: [...doc.signals, { ...signal, id }],
    visible: [...doc.visible, id],
    states: doc.states.map((s) => ({ ...s, values: { ...s.values, [id]: signal.defaultValue } })),
  }
}

function removeSignal(doc, id) {
  return {
    ...doc,
    signals: doc.signals.filter((s) => s.id !== id),
    visible: doc.visible.filter((key) => key !== id),
    states: doc.states.map((s) => {
      const values = { ...s.values }
      delete values[id]
      return { ...s, values, hiddenSignals: s.hiddenSignals?.filter((key) => key !== id) }
    }),
  }
}

// A free-form value is always editable, even when it's outside the common presets.
function ValueInput({ label, value, fallback, onChange, fieldId }) {
  return (
    <div
      className="sm-value"
      data-level={value === '1' ? 'high' : undefined}
      data-expanded={value.length > 8 || value.includes('\n') || undefined}
    >
      <textarea
        rows={Math.min(value.split('\n').length, 6)}
        aria-label={label}
        id={fieldId}
        autoComplete="off"
        spellCheck={false}
        maxLength={4096}
        title={value}
        value={value}
        placeholder={fallback}
        onFocus={(e) => {
          if (!value.includes('\n')) e.target.select()
        }}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          if (value === '' && value !== fallback) onChange(fallback)
        }}
      />
      <div className="sm-preset" title="选择常用值">
        <ChevronDown size={14} aria-hidden="true" />
        <select
          aria-label={label + '常用值'}
          value={PRESETS.includes(value) ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="" disabled>
            常用值
          </option>
          {PRESETS.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}

const ValueCell = memo(function ValueCell({ name, stateId, signalId, value, fallback, change }) {
  return (
    <td>
      <ValueInput
        label={name}
        value={value}
        fallback={fallback}
        onChange={(text) => change(stateId, signalId, text)}
      />
    </td>
  )
})

function Matrix({ doc, setDoc, edit }) {
  const move = (id, index) => setDoc((prev) => moveState(prev, id, index))
  const drag = useOrderDrag(doc.states, move, true)
  const signalDrag = useSignalOrder(doc, (id, index) => setDoc((prev) => moveSignal(prev, id, index)))
  const focusAfterMove = useRef(null)
  const sortable = doc.states.length > 1
  function moveByKey(event, id, index) {
    if (!event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const target = index + (event.key === 'ArrowLeft' ? -1 : 1)
    if (target < 0 || target >= doc.states.length) return
    focusAfterMove.current = event.currentTarget
    move(id, target)
  }
  useLayoutEffect(() => {
    const header = focusAfterMove.current
    focusAfterMove.current = null
    if (!header?.isConnected) return
    header.focus({ preventScroll: true })
    // The pinned signal column obscures the left portion of the scroll area.
    const table = header.closest('.sm-scroll')
    const left = header.parentElement.cells[0].getBoundingClientRect().right
    const right = table.getBoundingClientRect().left + table.clientLeft + table.clientWidth
    const box = header.getBoundingClientRect()
    if (box.left < left) table.scrollLeft += box.left - left
    else if (box.right > right) table.scrollLeft += box.right - right
  }, [doc.states])
  const change = useCallback(
    (stateId, signalId, value) => {
      setDoc((prev) => ({
        ...prev,
        states: prev.states.map((s) =>
          s.id === stateId ? { ...s, values: { ...s.values, [signalId]: value } } : s,
        ),
      }))
    },
    [setDoc],
  )

  if (!doc.signals.length) {
    return (
      <div className="sm-empty">
        <strong>还没有输出信号</strong>
        <button type="button" className="sm-btn" onClick={() => edit(blankSignal())}>
          <Plus size={16} /> 添加信号
        </button>
      </div>
    )
  }

  return (
    <div className="sm-scroll">
      <table className="sm-matrix" aria-label="各状态的输出值">
        <thead ref={drag.container}>
          <tr>
            <th scope="col">输出信号</th>
            {doc.states.length === 0 && <th scope="col">请先在画布上添加状态</th>}
            {doc.states.map((s, index) => (
              <th
                scope="col"
                key={s.id}
                {...drag.bind(s.id)}
                tabIndex={sortable ? 0 : undefined}
                aria-keyshortcuts={sortable ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined}
                title={s.code + ' · ' + s.name + (sortable ? '　左右拖动或按 Alt + ← / → 调整状态顺序' : '')}
                onKeyDown={(e) => moveByKey(e, s.id, index)}
              >
                <b className="sm-state">{s.code}</b>
                <span className="sm-state-name">{s.name}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody ref={signalDrag.container}>
          {doc.signals.map((signal) => (
            <tr key={signal.id}>
              <th scope="row">
                <button
                  type="button"
                  className="sm-name"
                  {...signalDrag.bind(signal.id)}
                  onClick={() => edit(signal)}
                  aria-label={'编辑信号 ' + signal.name}
                  title={[
                    '点击编辑信号 ' + signal.name,
                    signalDrag.sortable && '上下拖动或按 Alt + ↑ / ↓ 调整信号顺序',
                    signal.description,
                  ]
                    .filter(Boolean)
                    .join('\n')}
                >
                  <span>
                    <b>{signal.name}</b>
                    <small>
                      {signal.width} bit{signal.description && ' · ' + signal.description}
                    </small>
                  </span>
                </button>
              </th>
              {doc.states.length === 0 && <td>—</td>}
              {doc.states.map((s) => (
                <ValueCell
                  key={s.id}
                  stateId={s.id}
                  signalId={signal.id}
                  name={s.name + ' 的 ' + signal.name}
                  value={s.values[signal.id] ?? signal.defaultValue}
                  fallback={signal.defaultValue || '0'}
                  change={change}
                />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function SignalEditor({ signal, signals, onSubmit, onRemove, onCancel }) {
  const [form, setForm] = useState(signal)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const set = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    setError('')
    setDeleting(false)
  }
  const submit = (e) => {
    e.preventDefault()
    if (deleting) return
    const name = form.name.trim()
    const width = Number(form.width)
    if (!name || /[\t\r\n]/.test(name)) return setError('请输入不含制表符和换行符的信号名称')
    if (signals.some((s) => s.id !== signal.id && s.name === name))
      return setError('已存在同名信号，请换个名称')
    if (!Number.isInteger(width) || width < 1 || width > 64) return setError('位宽应为 1 至 64 的整数')
    onSubmit({ ...form, name, width, defaultValue: form.defaultValue || '0' })
  }

  return (
    <form
      className="sm-form"
      onSubmit={submit}
      noValidate
      autoComplete="off"
      onKeyDown={(e) => {
        if (deleting && e.key === 'Escape') {
          e.preventDefault()
          setDeleting(false)
        }
      }}
    >
      <div className="sm-fields">
        <label className="sm-field">
          信号名称
          <input
            autoFocus
            spellCheck={false}
            placeholder="例如 motor_en"
            maxLength={128}
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
          />
        </label>
        <div className="sm-pair">
          <label className="sm-field">
            位宽 (bit)
            <input
              type="number"
              min={1}
              max={64}
              step={1}
              value={form.width}
              onChange={(e) => set('width', e.target.value)}
            />
          </label>
          <div className="sm-field">
            <label htmlFor="sm-default">默认值</label>
            <ValueInput
              fieldId="sm-default"
              label="默认值"
              value={form.defaultValue}
              fallback="0"
              onChange={(v) => set('defaultValue', v)}
            />
          </div>
        </div>
        <p className="sm-explain">
          {signal.id
            ? '默认值仅用于新建状态，已有的输出值保持不变。'
            : '添加后，所有状态将使用默认值，并在图上显示该信号。'}
        </p>
        <label className="sm-field">
          信号说明
          <textarea
            rows={2}
            maxLength={1024}
            placeholder="选填"
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
          />
        </label>
      </div>
      {error && !deleting && (
        <p className="sm-error" role="alert">
          <CircleAlert size={15} />
          {error}
        </p>
      )}
      {deleting ? (
        <footer className="sm-footer sm-confirm">
          <p role="alert">删除「{signal.name}」及其在所有状态中的输出值？</p>
          <button type="button" className="sm-btn" onClick={() => setDeleting(false)}>
            保留
          </button>
          <button type="button" className="sm-btn sm-danger" onClick={onRemove}>
            确认删除
          </button>
        </footer>
      ) : (
        <footer className="sm-footer">
          {signal.id && (
            <button type="button" className="sm-btn sm-remove" onClick={() => setDeleting(true)}>
              <Trash2 size={15} />
              删除信号
            </button>
          )}
          <button type="button" className="sm-btn" onClick={onCancel}>
            取消
          </button>
          <button type="submit" className="sm-btn sm-primary">
            {signal.id ? '保存' : '添加信号'}
          </button>
        </footer>
      )}
    </form>
  )
}

export default function SignalManager({ doc, initial, onClose, onSave }) {
  const dialog = useRef(null)
  const [draft, setDraft] = useState(doc)
  const [editing, setEditing] = useState(() =>
    initial === 'new' ? blankSignal() : doc.signals.find((s) => s.id === initial),
  )
  const close = () => {
    if (initial || !editing) onClose()
    else setEditing(null)
  }
  const commit = (next) => {
    if (initial) onSave(next)
    else {
      setDraft(next)
      setEditing(null)
    }
  }
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    el.querySelector('.sm-field input')?.focus()
    return () => el.close()
  }, [])

  return (
    <dialog
      className={'sm-dialog' + (editing ? ' sm-compact' : '')}
      ref={dialog}
      aria-labelledby="sm-title"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="sm-inner">
        <header className="sm-header">
          <div className="sm-titleblock">
            <h2 id="sm-title">{editing ? (editing.id ? '编辑输出信号' : '添加输出信号') : '管理输出信号'}</h2>
            {!editing && (
              <p>
                {draft.signals.length} 个信号 · {draft.states.length} 个状态
              </p>
            )}
          </div>
          {!editing && draft.signals.length > 0 && (
            <button type="button" className="sm-btn sm-add" onClick={() => setEditing(blankSignal())}>
              <Plus size={16} /> 添加信号
            </button>
          )}
          <button type="button" className="sm-dismiss" aria-label="关闭" onClick={close}>
            <X size={18} />
          </button>
        </header>
        {editing ? (
          <SignalEditor
            signal={editing}
            signals={draft.signals}
            onCancel={close}
            onSubmit={(s) => commit(saveSignal(draft, s))}
            onRemove={() => commit(removeSignal(draft, editing.id))}
          />
        ) : (
          <>
            <Matrix doc={draft} setDoc={setDraft} edit={setEditing} />
            <footer className="sm-footer">
              {draft.states.length > 0 && draft.signals.length > 0 && (
                <p className="sm-tip">
                  <Info size={14} />
                  <span>
                    {draft.signals.length > 1 && '上下拖动信号名可排序。'}
                    {draft.states.length > 1 && '左右拖动表头可排序，自动编号同步更新。'}
                    点击信号名编辑属性。输出值按 Enter 换行。
                  </span>
                </p>
              )}
              <button type="button" className="sm-btn" onClick={onClose}>
                取消
              </button>
              <button type="button" className="sm-btn sm-primary" onClick={() => onSave(draft)}>
                保存更改
              </button>
            </footer>
          </>
        )}
      </div>
    </dialog>
  )
}
