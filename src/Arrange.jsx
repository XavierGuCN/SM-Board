import React, { useState } from 'react'
import {
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignHorizontalSpaceBetween,
  AlignVerticalSpaceBetween,
  Group,
  Ungroup,
  ChevronRight,
} from 'lucide-react'
import { arrangeSelection, groupSelection, selectedGroup } from './arrange.js'
import './arrange.css'
import { defaultShape } from './model'
import { ShapePicker } from './Shape'

const align = [
  ['left', '左对齐', AlignStartVertical],
  ['center', '水平居中', AlignCenterVertical],
  ['right', '右对齐', AlignEndVertical],
  ['top', '顶部对齐', AlignStartHorizontal],
  ['middle', '垂直居中', AlignCenterHorizontal],
  ['bottom', '底部对齐', AlignEndHorizontal],
]
const spacing = [
  ['horizontal', '水平等距', AlignHorizontalSpaceBetween],
  ['vertical', '垂直等距', AlignVerticalSpaceBetween],
]

function GroupName({ doc, group, commit }) {
  const [value, setValue] = useState(null)
  function validate(name) {
    if (!name.trim()) return '分组名称不能为空'
    if (/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(name)) return '请输入单行分组名称'
    if (doc.groups.some((g) => g.id !== group.id && g.name === name.trim())) return '该分组名称已被使用'
  }
  function update(name) {
    setValue(name)
    if (validate(name) || name.trim() === group.name) return
    const groups = doc.groups.map((g) => (g.id === group.id ? { ...g, name: name.trim() } : g))
    commit({ ...doc, groups }, 'group-name-' + group.id)
  }
  const error = value === null ? '' : validate(value)
  return (
    <>
      <label className="label" htmlFor="group-name">
        分组名称
      </label>
      <input
        className="field"
        id="group-name"
        aria-label="分组名称"
        maxLength={80}
        value={value ?? group.name}
        onChange={(e) => update(e.target.value)}
        onBlur={() => setValue(null)}
        aria-invalid={!!error}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
        }}
      />
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

export function Arrange({ doc, selection, commit, choose, notify }) {
  const ids = selection.ids
  const selected = new Set(ids)
  const states = doc.states.filter((s) => selected.has(s.id))
  const shapes = new Set(states.map((s) => s.shape || defaultShape))
  function setShape(shape) {
    commit({ ...doc, states: doc.states.map((s) => (selected.has(s.id) ? { ...s, shape } : s)) })
  }
  const groups = doc.groups || []
  const group = selectedGroup(groups, selected)
  const grouped = groups.some((g) => g.ids.some((id) => selected.has(id)))
  function arrange(action) {
    const next = arrangeSelection(doc, ids, action)
    if (next !== doc) commit(next)
    else notify?.('当前布局已满足此设置')
  }
  function regroup(ungroup) {
    const next = groupSelection(doc, ids, ungroup)
    if (next === doc) return
    commit(next)
    notify?.(ungroup ? '已取消分组' : '已创建' + next.groups.at(-1).name)
  }
  return (
    <>
      <section className="form-group arrange">
        <div className="section-heading">
          <h3>对齐</h3>
        </div>
        <div className="arrange-grid" role="group" aria-label="对齐">
          {align.map(([key, label, Icon]) => (
            <button
              className="arrange-action"
              key={key}
              disabled={states.length < 2}
              onClick={() => arrange(key)}
            >
              <Icon size={17} />
              {label}
            </button>
          ))}
        </div>
        <div className="section-heading arrange-spacing">
          <h3>等距分布</h3>
        </div>
        <div className="arrange-grid arrange-pair" role="group" aria-label="等距分布">
          {spacing.map(([key, label, Icon]) => (
            <button
              className="arrange-action"
              key={key}
              disabled={states.length < 3}
              onClick={() => arrange(key)}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
        {states.length < 3 && <p className="arrange-hint">选中至少 3 个状态可设置等距分布。</p>}
        <ShapePicker value={shapes.size === 1 ? [...shapes][0] : null} onChange={setShape} />
      </section>
      <section className="form-group arrange">
        {group && <GroupName key={group.id} doc={doc} group={group} commit={commit} />}
        <div className={'arrange-groups' + (group ? ' named' : '')}>
          {!group && (
            <button
              className="outline-btn"
              title="分组 (Ctrl+G)"
              aria-keyshortcuts="Control+G Meta+G"
              disabled={states.length < 2}
              onClick={() => regroup(false)}
            >
              <Group size={16} />
              分组
            </button>
          )}
          {grouped && (
            <button
              className="outline-btn"
              title="取消分组 (Ctrl+Shift+G)"
              aria-keyshortcuts="Control+Shift+G Meta+Shift+G"
              onClick={() => regroup(true)}
            >
              <Ungroup size={16} />
              取消分组
            </button>
          )}
        </div>
      </section>
      <section className="form-group arrange">
        <div className="section-heading">
          <h3>已选状态</h3>
          <span className="count">{states.length}</span>
        </div>
        {states.map((s) => (
          <div className="state-row" key={s.id}>
            <button
              className="nav-state"
              title={s.code + ' · ' + s.name}
              onClick={() => choose({ kind: 'state', id: s.id })}
            >
              <span className="code truncate">{s.code}</span>
              <span className="state-list-name truncate">{s.name}</span>
              <ChevronRight className="push" size={14} />
            </button>
          </div>
        ))}
      </section>
    </>
  )
}
