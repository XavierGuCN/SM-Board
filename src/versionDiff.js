import { defaultVerticalGap, neutralColor } from './model.js'
import { isAutoCode } from './numbering.js'
import { transitionPriorities } from './priorities.js'
import { shapeNames } from './shapes.js'

const byId = (items = []) => new Map(items.map((item) => [item.id, item]))
const stateName = (state) => state.code + ' ' + state.name
const number = (n) => Number(n.toFixed(3))
const point = ({ x, y }) => '(' + number(x) + ', ' + number(y) + ')'
const px = (value) => value + ' px'
const onOff = (on) => (on ? '开启' : '关闭')
const color = (hex = neutralColor) => (hex.length === 4 ? hex.replace(/[\da-f]/gi, '$&$&') : hex).toLowerCase()
const styles = { auto: '自动', straight: '直线', polyline: '折线', curve: '曲线' }
const routes = {
  auto: '自动',
  horizontal: '左右连接',
  vertical: '上下连接',
  above: '上方绕行',
  below: '下方绕行',
  left: '左侧绕行',
  right: '右侧绕行',
}
function port(side, ratio = 0.5) {
  const name = { top: '上侧', bottom: '下侧', left: '左侧', right: '右侧' }[side]
  return name ? name + ' ' + number(ratio * 100) + '%' : '自动'
}

// Compare references by ID. Renaming a state must not look like a change
// to every transition, anchor and group that mentions it.
function context(doc) {
  const states = byId(doc.states)
  const signals = byId(doc.signals)
  const texts = byId(doc.texts)
  const names = new Map(doc.states.map((s) => [s.id, stateName(s)]))
  let global = 0,
    note = 0
  for (const box of texts.values()) {
    const title = box.role === 'note' ? '文本框 ' + ++note : '全局条件 ' + ++global
    names.set(box.id, title + (box.text ? ' · ' + box.text.split('\n')[0] : ''))
  }
  const hidden = new Map()
  for (const state of states.values()) {
    for (const id of state.hiddenSignals ?? []) {
      if (!hidden.has(id)) hidden.set(id, [])
      hidden.get(id).push(state.id)
    }
  }
  const ref = (id) => ({ key: id, text: names.get(id) || '无' })
  const refs = (ids) => ({ key: [...ids].sort().join(','), text: ids.map((id) => names.get(id)).join('\n') })
  return {
    doc,
    states,
    signals,
    texts,
    ref,
    refs,
    hidden,
    groups: byId(doc.groups),
    visible: new Set(doc.visible ?? signals.keys()),
    hiddenNotes: new Set(doc.hiddenNotes),
    priorities: transitionPriorities(doc),
    transitions: byId(doc.transitions),
  }
}

// Compare the relative order of surviving items only. An insertion above a
// state does not mean that every state below it was manually reordered.
function order(items, other) {
  const common = [...other.keys()].filter((id) => items.has(id))
  const result = new Map()
  let pos = 0,
    rank = 0
  for (const id of items.keys()) {
    pos++
    const retained = other.has(id)
    if (!retained || common[rank] !== id) result.set(id, pos)
    if (retained) rank++
  }
  return result
}

function settings({ doc, ref }) {
  return {
    项目名称: doc.name,
    初始状态: ref(doc.initial),
    纵向间距: px(doc.verticalGap ?? defaultVerticalGap),
    纵向布局顺序: doc.useStateOrder ? '状态列表' : '转移路径',
    状态备注: onOff(doc.showNotes !== false),
    转移条件: onOff(doc.showLabels !== false),
    转移优先级: onOff(doc.showPriorities !== false),
    分块参考线: onOff(doc.showBlocks !== false),
  }
}

function stateFields(s, ctx, other, extra) {
  const fields = {
    状态编号: s.code,
    状态名称: s.name,
    状态顺序: ctx.stateOrder.get(s.id),
    编号方式: extra(isAutoCode(s) ? '自动' : '自定义', '自动'),
    备注: extra(s.note, ''),
    备注显示: extra(ctx.hiddenNotes.has(s.id) ? '隐藏' : '显示', '显示'),
    形状: shapeNames[s.shape ?? 'rounded'],
    着色: extra(s.tint ? color(s.tint) : '默认', '默认'),
    颜色: extra(color(s.color), neutralColor),
    位置: point(s),
  }
  // Keep non-default values on the added/removed object itself instead of
  // emitting a second change record for every row of the output matrix.
  if (!other.states.has(s.id)) {
    for (const signal of ctx.signals.values()) {
      const value = s.values[signal.id] ?? signal.defaultValue
      if (value !== signal.defaultValue) fields['输出 · ' + signal.name] = value
    }
  }
  return fields
}

function signalFields(signal, ctx, other, extra) {
  const visible = ctx.visible.has(signal.id)
  const hidden = ctx.hidden.get(signal.id)
  const fields = {
    信号名称: signal.name,
    信号顺序: ctx.signalOrder.get(signal.id),
    位宽: signal.width,
    默认值: signal.defaultValue,
    描述: extra(signal.description, ''),
    颜色: extra(color(signal.color), neutralColor),
    画布显示: visible ? '显示' : '隐藏',
    隐藏此信号的状态: visible && hidden ? ctx.refs(hidden) : undefined,
  }
  if (!other.signals.has(signal.id)) {
    for (const s of ctx.states.values()) {
      if (!other.states.has(s.id)) continue
      const value = s.values[signal.id] ?? signal.defaultValue
      if (value !== signal.defaultValue) fields['输出 · ' + stateName(s)] = value
    }
  }
  return fields
}

function transitionFields(edge, ctx, other, extra) {
  const route = edge.route || 'auto'
  const tracks = edge.tracks
  return {
    起点: ctx.ref(edge.from),
    终点: ctx.ref(edge.to),
    转移条件: edge.label,
    转移优先级: ctx.priorities.get(edge.id).label,
    连线风格: styles[edge.style ?? 'auto'],
    连线路径: extra(Object.hasOwn(routes, route) ? routes[route] : route, '自动'),
    起点位置: extra(port(edge.fromPort, edge.fromRatio), '自动'),
    终点位置: extra(port(edge.toPort, edge.toRatio), '自动'),
    折线路径:
      tracks &&
      (tracks.first === 'h' ? '水平起始' : '垂直起始') + ' · ' + tracks.offsets.map(number).join(', '),
    折点偏移: edge.bends?.map(point).join(' → '),
    曲率: extra(edge.curvature ?? 50, 50),
    曲线控制点: edge.controls?.map(point).join(' → '),
  }
}

function textFields(box, ctx, other, extra) {
  const { anchor } = box
  const fields = {
    类型: box.role === 'note' ? (box.noteFor ? '状态备注' : '文本框') : '全局条件',
    备注来源: box.noteFor && ctx.ref(box.noteFor),
    // An external remark is the same text as its owner's note.
    内容: box.noteFor ? undefined : box.text,
    锚定状态: anchor ? ctx.ref(anchor.id) : anchor === null ? '自由模式' : '自动锚定',
    位置: anchor ? undefined : point(box),
    锚点: anchor && ['左', '中', '右'][anchor.ax + 1] + ' / ' + ['上', '中', '下'][anchor.ay + 1],
    相对偏移: anchor && point({ x: anchor.dx, y: anchor.dy }),
  }
  if (box.role === 'note')
    Object.assign(fields, {
      字号: extra(px(box.fontSize ?? 16), '16 px'),
      宽度: extra(px(box.width ?? 224), '224 px'),
      加粗: extra(onOff(box.bold), '关闭'),
      对齐: extra({ left: '左对齐', center: '居中', right: '右对齐' }[box.align ?? 'left'], '左对齐'),
      边框: extra({ none: '无边框', solid: '实线', dashed: '虚线' }[box.border ?? 'none'], '无边框'),
    })
  return fields
}

function compareFields(a, b) {
  const fields = []
  const display = (value) => (value == null ? null : String(value.text ?? value))
  for (const label of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) {
    const x = a?.[label] ?? null
    const y = b?.[label] ?? null
    if ((x?.key ?? x) === (y?.key ?? y)) continue
    const before = display(x)
    const after = display(y)
    // A deleted and recreated target can have the exact same code and name.
    // Only show IDs in this ambiguous case.
    if (before === after && x?.key && y?.key) {
      fields.push({ label, before: before + ' · ' + x.key, after: after + ' · ' + y.key })
    } else fields.push({ label, before, after })
  }
  return fields
}

export function diffProjects(before, after) {
  const a = context(before)
  const b = context(after)
  const changes = []
  const project = compareFields(settings(a), settings(b))
  if (project.length) changes.push({ section: '项目', title: '项目设置', kind: 'changed', fields: project })

  function visit(type, section, title, describe) {
    for (const id of new Set([...b[type].keys(), ...a[type].keys()])) {
      const old = a[type].get(id)
      const next = b[type].get(id)
      const item = next ?? old
      const ctx = next ? b : a
      const kind = !old ? 'added' : !next ? 'removed' : 'changed'
      const extra = (value, fallback) => (kind !== 'changed' && value === fallback ? undefined : value)
      const fields = compareFields(old && describe(old, a, b, extra), next && describe(next, b, a, extra))
      if (!fields.length) continue
      changes.push({
        section: typeof section === 'string' ? section : section(item),
        title: title(item, ctx),
        kind,
        fields,
      })
    }
  }

  a.stateOrder = order(a.states, b.states)
  b.stateOrder = order(b.states, a.states)
  a.signalOrder = order(a.signals, b.signals)
  b.signalOrder = order(b.signals, a.signals)
  visit('states', '状态', stateName, stateFields)
  visit(
    'transitions',
    '转移',
    (e, ctx) => ctx.ref(e.from).text + ' → ' + ctx.ref(e.to).text + ' · ' + ctx.priorities.get(e.id).label,
    transitionFields,
  )
  visit('signals', '输出信号', (s) => s.name, signalFields)

  const shared = after.signals.filter((s) => a.signals.has(s.id))
  for (const state of after.states) {
    const old = a.states.get(state.id)
    if (!old) continue
    const fields = []
    for (const signal of shared) {
      const x = old.values[signal.id] ?? a.signals.get(signal.id).defaultValue
      const y = state.values[signal.id] ?? signal.defaultValue
      if (x !== y) fields.push({ label: signal.name, before: x, after: y })
    }
    if (fields.length) changes.push({ section: '输出值', title: stateName(state), kind: 'changed', fields })
  }

  visit(
    'texts',
    (t) => (t.role === 'note' ? '文本框' : '全局条件'),
    (t, ctx) => (t.noteFor ? ctx.ref(t.noteFor).text + ' · 框外备注' : ctx.ref(t.id).text),
    textFields,
  )
  visit(
    'groups',
    '状态组',
    (g) => g.name,
    (g, ctx) => ({ 组名: g.name, 成员: ctx.refs(g.ids) }),
  )
  return changes
}
