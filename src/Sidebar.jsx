import React, { useLayoutEffect, useState } from 'react'
import {
  Check,
  Minus,
  Plus,
  ArrowLeft,
  ArrowRight,
  PanelRightClose,
  Rows3,
  MoveRight,
  AlignVerticalSpaceAround,
  MessageSquareText,
  SlidersHorizontal,
  Trash2,
  Tags,
  Search,
  X,
  Table2,
  ChevronRight,
} from 'lucide-react'
import { isAutoCode, numberByPosition } from './numbering'
import { transitionPriorities } from './priorities'
import { applyVerticalGap } from './geometry'
import {
  defaultVerticalGap,
  maxVerticalGap,
  stateCodeError,
  toggled,
  outputShown,
  signalCheck,
  toggleSignal,
  toggleAllSignals,
} from './model'
import './state-color.css'
import './shapes.css'
import { ShapePicker } from './Shape'
import { NoteForm } from './NoteForm'
import { AnchorFields } from './AnchorFields'
import { editRemark } from './annotations'
import { moveState, moveWithKeys, useOrderDrag, moveSignal, useSignalOrder } from './order'
import { PositionField } from './StateOrder'
import EdgeForm from './EdgeForm'
import { Arrange } from './Arrange.jsx'

function Switch({ active, label, toggle, children }) {
  return (
    <button className="switch-row" aria-label={label} role="switch" aria-checked={active} onClick={toggle}>
      {children}
      {label}
      <span className="switch-track">
        <span />
      </span>
    </button>
  )
}

function GapControl({ doc, commit, notify }) {
  const apply = (event) => {
    event.preventDefault()
    const gap = event.currentTarget.elements.gap.valueAsNumber
    commit(applyVerticalGap(doc, gap))
    notify('已将纵向间距设为 ' + gap + ' px')
  }
  return (
    <form className="gap-control" onSubmit={apply}>
      <label htmlFor="vertical-gap">
        <AlignVerticalSpaceAround size={17} />
        纵向间距
      </label>
      <input
        id="vertical-gap"
        key={doc.verticalGap}
        name="gap"
        className="field code"
        type="number"
        defaultValue={doc.verticalGap ?? defaultVerticalGap}
        min={0}
        max={maxVerticalGap}
        required
      />
      <span>px</span>
      <button className="outline-btn" title="统一各分块之间的纵向间距，保留当前分列">
        应用间距
      </button>
    </form>
  )
}

function Settings({ doc, commit, choose, manage, locate, openOrder, notify, showFlow, toggleFlow }) {
  const reorder = (id, index) => commit(moveState(doc, id, index))
  const drag = useOrderDrag(doc.states, reorder)
  const signalDrag = useSignalOrder(doc, (id, index) => commit(moveSignal(doc, id, index)))
  const sortable = doc.states.length > 1
  const numbered = numberByPosition(doc.states)
  const [search, setSearch] = useState(null)
  const all = doc.signals.every((sig) => signalCheck(doc, sig.id) === true)
  const list = doc.states.filter(
    (s) =>
      !search || [s.code, s.name].some((value) => value.toLowerCase().includes(search.trim().toLowerCase())),
  )
  return (
    <>
      <section className="toggles">
        <Switch
          label="状态备注"
          active={doc.showNotes}
          toggle={() => commit({ ...doc, showNotes: !doc.showNotes })}
        >
          <MessageSquareText />
        </Switch>
        <Switch
          label="转移条件"
          active={doc.showLabels !== false}
          toggle={() => commit({ ...doc, showLabels: doc.showLabels === false })}
        >
          <Tags />
        </Switch>
        <Switch
          label="转移优先级"
          active={doc.showPriorities !== false}
          toggle={() => commit({ ...doc, showPriorities: doc.showPriorities === false })}
        >
          <span className="code priority-example" aria-hidden="true">
            P1
          </span>
        </Switch>
        <Switch label="出线动画" active={showFlow} toggle={toggleFlow}>
          <MoveRight />
        </Switch>
        <Switch
          label="分块参考线"
          active={doc.showBlocks !== false}
          toggle={() => commit({ ...doc, showBlocks: doc.showBlocks === false })}
        >
          <Rows3 />
        </Switch>
        <GapControl {...{ doc, commit, notify }} />
      </section>
      <section className="signal-section" ref={signalDrag.container}>
        <div className="section-heading">
          <h3>输出信号</h3>
          <span className="count">{doc.signals.length}</span>
          {signalDrag.sortable && <span className="signal-sort-hint">拖动排序</span>}
          <div className="push" />
          {!!doc.signals.length && (
            <button className="text-btn" onClick={() => commit(toggleAllSignals(doc, !all))}>
              {all ? '全不选' : '全选'}
            </button>
          )}
          <button
            className="small-icon"
            title="添加输出信号"
            aria-label="添加输出信号"
            onClick={() => manage('new')}
          >
            <Plus size={17} />
          </button>
        </div>
        {doc.signals.map((sig) => {
          const checked = signalCheck(doc, sig.id)
          return (
            <div className="signal-row" key={sig.id}>
              <button
                role="checkbox"
                aria-label={sig.name}
                aria-checked={checked}
                {...signalDrag.bind(sig.id)}
                title={[
                  checked === 'mixed' ? '已在部分状态上显示，点击以全部显示' : sig.description || sig.name,
                  signalDrag.sortable && '上下拖动或按 Alt + ↑ / ↓ 调整顺序',
                ]
                  .filter(Boolean)
                  .join('\n')}
                onClick={() => commit(toggleSignal(doc, sig.id))}
              >
                <span className="checkbox">
                  {checked === 'mixed' ? (
                    <Minus size={13} strokeWidth="3" />
                  ) : (
                    checked && <Check size={13} strokeWidth="3" />
                  )}
                </span>
                <span className="code truncate">{sig.name}</span>
              </button>
              <button
                className="signal-edit"
                aria-label={'编辑信号 ' + sig.name}
                title="编辑信号"
                onClick={() => manage(sig.id)}
              >
                <span>{sig.width} bit</span>
                <span>编辑</span>
              </button>
            </div>
          )
        })}
        {!doc.signals.length && <p className="empty-copy">添加信号后，可勾选要在图上显示的输出。</p>}
        <button className="outline-btn signal-table" onClick={() => manage(null)}>
          <Table2 size={16} />
          管理输出信号
        </button>
      </section>
      <section className="state-section" ref={drag.container}>
        <div className="section-heading">
          <h3>状态列表</h3>
          <span className="count">{doc.states.length}</span>
          <div className="push" />
          {numbered !== doc.states && (
            <button
              className="text-btn"
              title="按当前列表顺序重新分配 S 编号，保留自定义编号"
              onClick={() => {
                commit({ ...doc, states: numbered, useStateOrder: true })
                notify('已按列表顺序重新编号，可撤销')
              }}
            >
              重新编号
            </button>
          )}
          {sortable && (
            <button className="text-btn" onClick={openOrder} aria-label="调整状态顺序" title="调整状态顺序">
              排序
            </button>
          )}
          <button
            className="small-icon"
            onClick={() => setSearch(search === null ? '' : null)}
            aria-label={search === null ? '搜索状态' : '关闭搜索'}
            title={search === null ? '搜索状态' : '关闭搜索'}
          >
            {search === null ? <Search size={16} /> : <X size={16} />}
          </button>
        </div>
        {search !== null && (
          <input
            autoFocus
            type="search"
            className="field state-search"
            placeholder="搜索编号或名称"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
        {list.map((s) => {
          const hidden = !doc.showNotes || doc.hiddenNotes.includes(s.id)
          return (
            <div className="state-row" key={s.id}>
              <button
                onClick={() => {
                  choose({ kind: 'state', id: s.id })
                  locate(s.id)
                }}
                className="nav-state"
                {...(sortable && !search ? drag.bind(s.id) : {})}
                onKeyDown={(e) => moveWithKeys(e, doc, s.id, reorder)}
                aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                title={
                  s.code +
                  ' · ' +
                  s.name +
                  (sortable && !search ? '，拖动或按 Alt + ↑ / ↓ 调整顺序，自动编号随之更新' : '')
                }
              >
                <span className="code truncate">{s.code}</span>
                <span className="state-list-name truncate">{s.name}</span>
              </button>
              {s.note && (
                <button
                  className={'small-icon note-eye' + (hidden ? ' visible' : '')}
                  aria-label={(hidden ? '显示' : '隐藏') + s.code + '的备注'}
                  title={(hidden ? '显示' : '隐藏') + s.code + '的备注'}
                  onClick={() =>
                    commit({
                      ...doc,
                      showNotes: true,
                      hiddenNotes: doc.showNotes
                        ? toggled(doc.hiddenNotes, s.id)
                        : doc.states.filter((t) => t.id !== s.id).map((t) => t.id),
                    })
                  }
                >
                  {hidden ? '显示备注' : '隐藏备注'}
                </button>
              )}
            </div>
          )
        })}
        {list.length === 0 && <p className="empty-copy">{search ? '没有匹配的状态' : '双击画布可添加状态'}</p>}
      </section>
    </>
  )
}

const swatches = [
  ['雾蓝色', '#90b8df'],
  ['浅紫色', '#b3a4df'],
  ['玫瑰色', '#da98ae'],
  ['杏橙色', '#e7ab88'],
  ['麦黄色', '#e3c77c'],
  ['鼠尾草绿', '#9ec4a0'],
  ['湖绿色', '#80bfbf'],
]

function StateColor({ tint, patch }) {
  const [typed, setTyped] = useState(null)
  const current = tint?.toLowerCase()
  const invalid = typed !== null && !/^#?[\da-f]{6}$/i.test(typed.trim())
  function choose(value, group) {
    setTyped(null)
    if (value !== current) patch({ tint: value }, group)
  }
  function type(value) {
    setTyped(value)
    const digits = value.trim().replace(/^#/, '').toLowerCase()
    if (/^[\da-f]{6}$/.test(digits) && '#' + digits !== current) patch({ tint: '#' + digits }, 'hex')
  }
  return (
    <div className="state-color" role="group" aria-label="状态颜色">
      <div className="label-row">
        <label htmlFor="state-hex">状态颜色</label>
        <div className="tint-field">
          <label
            className="tint-picker"
            title="自定义状态颜色"
            style={{ backgroundColor: current ?? '#888888' }}
          >
            <input
              type="color"
              aria-label="自定义状态颜色"
              value={current ?? '#888888'}
              onChange={(e) => choose(e.target.value, 'picker')}
            />
          </label>
          <input
            id="state-hex"
            className="code"
            aria-label="状态颜色 HEX"
            autoComplete="off"
            spellCheck={false}
            placeholder="#RRGGBB"
            value={typed ?? current ?? ''}
            aria-invalid={invalid}
            aria-describedby={invalid ? 'tint-error' : undefined}
            onChange={(e) => type(e.target.value)}
            onBlur={() => setTyped(null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && !invalid) e.currentTarget.blur()
            }}
          />
        </div>
      </div>
      <div className="tint-options">
        <button
          className="tint-reset"
          title="恢复默认颜色"
          aria-label="恢复默认颜色"
          aria-pressed={!tint}
          onClick={() => choose(undefined)}
        >
          默认
        </button>
        {swatches.map(([name, color]) => (
          <button
            key={color}
            className="tint-swatch"
            title={name + ' ' + color}
            aria-label={name}
            aria-pressed={current === color}
            onClick={() => choose(color)}
          >
            <span style={{ backgroundColor: color }} />
          </button>
        ))}
      </div>
      {invalid && (
        <p className="err" id="tint-error" role="alert">
          请输入六位十六进制颜色，例如 #90b8df
        </p>
      )}
    </div>
  )
}

function Outgoing({ doc, item, choose }) {
  const outgoing = doc.transitions.filter((edge) => edge.from === item.id)
  if (!outgoing.length) return null
  const priorities = transitionPriorities(doc)
  const targets = new Map(doc.states.map((s) => [s.id, s]))
  return (
    <section className="form-group">
      <div className="section-heading">
        <h3>转出条件</h3>
        <span className="count">{outgoing.length}</span>
      </div>
      {outgoing.map((edge) => {
        const target = targets.get(edge.to)
        const condition = edge.label || item.text || '无条件'
        const priority = priorities.get(edge.id).label
        return (
          <button
            key={edge.id}
            className="route-row priority-row"
            title={priority + ' ' + condition + ' → ' + target.code + ' · ' + target.name}
            onClick={() => choose({ kind: 'edge', id: edge.id })}
          >
            <span className="count">{priority}</span>
            <span className="route-summary">
              <span className="truncate code">{condition}</span>
              <span className="route-target">
                <ArrowRight size={13} />
                <span className="truncate code">{target.code}</span>
                <span className="truncate">{target.name}</span>
              </span>
            </span>
            <ChevronRight size={14} />
          </button>
        )
      })}
    </section>
  )
}

function StateForm({ doc, item, commit, remove, manage, choose, locate }) {
  const signalDrag = useSignalOrder(doc, (id, index) => commit(moveSignal(doc, id, index)))
  const [typed, setTyped] = useState(null)
  const patch = (data, group) =>
    commit(
      { ...doc, states: doc.states.map((s) => (s.id === item.id ? { ...s, ...data } : s)) },
      group ? item.id + '-' + group : undefined,
    )
  const nameError = (name) =>
    !name.trim()
      ? '状态名称不能为空'
      : doc.states.some((s) => s.id !== item.id && s.name === name.trim())
        ? '该名称已被使用'
        : ''
  const hidden = doc.hiddenNotes.includes(item.id)
  const [code, setCode] = useState(null)
  const codeError = code === null ? '' : stateCodeError(doc.states, item.id, code)
  function updateCode(value) {
    setCode(value)
    if (!stateCodeError(doc.states, item.id, value) && value.trim() !== item.code)
      patch({ code: value.trim(), manualCode: true }, 'code')
  }
  function updateName(v) {
    setTyped(v)
    if (!nameError(v)) patch({ name: v.trim() }, 'name')
  }
  return (
    <>
      <section className="form-group">
        <div className="label-row code-heading">
          <label htmlFor="state-code">状态编号</label>
          {!isAutoCode(item) && (
            <button
              className="text-btn"
              onClick={() => {
                setCode(null)
                const states = doc.states.map((s, i) =>
                  s.id === item.id ? { ...s, manualCode: undefined, code: 'S' + i } : s,
                )
                commit({ ...doc, states: numberByPosition(states) })
              }}
            >
              恢复自动编号
            </button>
          )}
        </div>
        <input
          id="state-code"
          aria-label="状态编号"
          className="field code"
          value={code ?? item.code}
          spellCheck={false}
          maxLength={64}
          onChange={(e) => updateCode(e.target.value)}
          onBlur={() => setCode(null)}
          aria-invalid={!!codeError}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
          }}
        />
        {codeError && (
          <p className="err" role="alert">
            {codeError}
          </p>
        )}
        <label className="label name-label" htmlFor="state-name">
          状态名称
        </label>
        <div className="form-row">
          <input
            id="state-name"
            aria-label="状态名称"
            spellCheck={false}
            className="field code"
            value={typed ?? item.name}
            onChange={(e) => updateName(e.target.value)}
            maxLength={128}
            onBlur={() => setTyped(null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
            }}
          />
        </div>
        {typed !== null && nameError(typed) && <p className="err">{nameError(typed)}</p>}
        <PositionField {...{ doc, item, commit }} />
        <button
          className="check-row"
          role="checkbox"
          aria-label="初始状态"
          aria-checked={doc.initial === item.id}
          disabled={doc.initial === item.id}
          title={doc.initial === item.id ? '在另一个状态中可更改初始状态' : '设为初始状态'}
          onClick={() => commit({ ...doc, initial: item.id })}
        >
          <span className="checkbox">{doc.initial === item.id && <Check size={13} strokeWidth="3" />}</span>
          初始状态
        </button>
        <ShapePicker value={item.shape} onChange={(shape) => patch({ shape })} />
        <StateColor tint={item.tint} patch={patch} />
        <div className="label-row">
          <label className="label" htmlFor="note">
            状态备注
          </label>
          <button
            className="text-btn"
            aria-label="切换此状态备注"
            title={hidden || !doc.showNotes ? '显示此状态备注' : '隐藏此状态备注'}
            onClick={() =>
              commit({
                ...doc,
                showNotes: true,
                hiddenNotes: doc.showNotes
                  ? toggled(doc.hiddenNotes, item.id)
                  : doc.states.filter((t) => t.id !== item.id).map((t) => t.id),
              })
            }
          >
            {hidden || !doc.showNotes ? '显示' : '隐藏'}
          </button>
        </div>
        <textarea
          id="note"
          className="field"
          placeholder="输入备注…"
          value={item.note}
          onChange={(e) => commit(editRemark(doc, item.id, e.target.value), item.id + '-note')}
          rows={3}
          maxLength={32768}
        />
        <AnchorFields remark {...{ doc, item, commit, choose, locate }} />
      </section>
      <section className="form-group" ref={signalDrag.container}>
        <div className="section-heading">
          <h3>信号输出</h3>
          {signalDrag.sortable && <span className="signal-sort-hint">拖动排序</span>}
          <div className="push" />
          <button className="text-btn" onClick={() => manage(null)}>
            管理
          </button>
        </div>
        {doc.signals.map((sig) => {
          const value = item.values[sig.id] ?? sig.defaultValue
          return (
            <div
              key={sig.id}
              className="value-row"
              data-expanded={value.length > 8 || value.includes('\n') || undefined}
            >
              <button
                className="toggle-output"
                aria-pressed={outputShown(doc, item, sig.id)}
                aria-label={'切换此状态的 ' + sig.name + ' 显示'}
                {...signalDrag.bind(sig.id)}
                title={
                  (outputShown(doc, item, sig.id) ? '仅在此状态隐藏' : '在此状态显示') +
                  (signalDrag.sortable ? '。上下拖动或按 Alt + ↑ / ↓ 调整全部状态的信号顺序' : '')
                }
                onClick={() => commit(toggleSignal(doc, sig.id, item.id))}
              >
                <span className="code truncate">{sig.name}</span>
                <span className="push output-action">{outputShown(doc, item, sig.id) ? '隐藏' : '显示'}</span>
              </button>
              <textarea
                rows={Math.min(value.split('\n').length, 6)}
                className="field code"
                aria-label={sig.name + ' 输出'}
                spellCheck={false}
                value={value}
                title={value}
                placeholder={sig.defaultValue}
                maxLength={4096}
                onChange={(e) =>
                  patch({ values: { ...item.values, [sig.id]: e.target.value } }, 'value-' + sig.id)
                }
                onBlur={(e) => {
                  if (e.target.value === '')
                    patch({ values: { ...item.values, [sig.id]: sig.defaultValue } }, 'value-' + sig.id)
                }}
              />
            </div>
          )
        })}
        {!doc.signals.length && (
          <button className="outline-btn" onClick={() => manage('new')}>
            <Plus size={14} />
            添加信号
          </button>
        )}
      </section>
      <Outgoing doc={doc} item={item} choose={choose} />
      <button className="remove-btn" onClick={remove}>
        <Trash2 size={15} />
        删除状态
      </button>
    </>
  )
}

function TextForm({ doc, item, commit, remove, choose }) {
  function update(text) {
    const texts = doc.texts.map((t) => (t.id === item.id ? { ...t, text } : t))
    commit({ ...doc, texts }, item.id + '-text')
  }
  return (
    <>
      <section className="form-group">
        <label className="label" htmlFor="text-condition">
          全局跳转条件
        </label>
        <textarea
          id="text-condition"
          className="field code"
          aria-label="全局跳转条件"
          rows={5}
          maxLength={4096}
          spellCheck={false}
          placeholder="例如 reset == 1"
          value={item.text}
          onChange={(e) => update(e.target.value)}
        />
        <p className="helper text-connect-hint">从边缘的连接点拖到状态即可添加全局跳转。锚定只影响位置。</p>
        <AnchorFields {...{ doc, item, commit }} />
      </section>
      <Outgoing doc={doc} item={item} choose={choose} />
      <button className="remove-btn" onClick={remove}>
        <Trash2 size={15} />
        删除文本框
      </button>
    </>
  )
}

export default function Sidebar(props) {
  const { doc, selection, choose, collapse, focusKey } = props
  const inspector = {
    multi: { form: Arrange, title: '对齐与分组' },
    state: { items: doc.states, form: StateForm, title: '状态属性', field: 'state-code' },
    edge: { items: doc.transitions, form: EdgeForm, title: '转移属性', field: 'edge-label' },
    text: { items: doc.texts ?? [], form: TextForm, title: '全局条件属性', field: 'text-condition' },
  }[selection?.kind]
  const item = selection?.kind === 'multi' ? selection : inspector?.items.find((i) => i.id === selection.id)
  const Form = item?.role === 'note' ? NoteForm : item ? inspector.form : Settings
  useLayoutEffect(() => {
    if (focusKey && item && inspector.field) {
      const field = document.getElementById(inspector.field)
      field?.focus()
      field?.select()
    }
  }, [focusKey])
  return (
    <aside className="sidebar">
      <div className="side-header">
        {item ? (
          <button
            className="small-icon"
            title="返回显示设置"
            aria-label="返回显示设置"
            onClick={() => choose(null, true)}
          >
            <ArrowLeft size={18} />
          </button>
        ) : (
          <SlidersHorizontal size={18} />
        )}
        <h2>
          {item?.role === 'note'
            ? item.noteFor
              ? '状态备注属性'
              : '文本框属性'
            : item
              ? inspector.title
              : '显示设置'}
        </h2>
        <button className="small-icon fold" onClick={collapse} title="收起侧栏" aria-label="收起侧栏">
          <PanelRightClose size={17} />
        </button>
      </div>
      <div className="scroll-area" key={selection?.kind === 'multi' ? 'multi' : selection?.id || 'view'}>
        <Form {...props} item={item} />
      </div>
      {!item && (
        <div className="side-footer">
          <span>{doc.states.length} 个状态</span>
          <span>{doc.transitions.length} 条转移</span>
        </div>
      )}
    </aside>
  )
}
