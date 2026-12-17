import { defaultVerticalGap, maxVerticalGap, neutralColor, stateCodeError } from './model.js'
import { shapeNames } from './shapes.js'

// Build a fresh document from known fields. Imported IDs become object keys in the editor.
function check(ok, message) {
  if (!ok) throw new Error(message)
}

function record(value, field) {
  check(value !== null && typeof value === 'object' && !Array.isArray(value), field + '格式错误')
  return value
}

function text(value, field, max = 4096) {
  check(typeof value === 'string' && !/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(value), field + '必须是有效文本')
  check(value.length <= max, field + '过长')
  return value
}

function name(value, field, max = 256) {
  const result = text(value, field, max).trim()
  check(result && !/[\t\r\n]/.test(result), field + '不能为空或包含换行符、制表符')
  return result
}

function color(value = neutralColor, field) {
  check(typeof value === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value), field + '的颜色无效')
  return value
}

function tint(value, field) {
  const hex = color(value, field)
  return hex.length === 4 ? hex.replace(/[\da-f]/gi, '$&$&') : hex
}

function point(value, field) {
  const { x, y } = record(value, field)
  check(
    [x, y].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e7),
    field + '的坐标无效',
  )
  return { x, y }
}

function geometry(value, field) {
  const position = point(value, field)
  const { frame } = value
  if (frame === undefined) return position
  record(frame, field + '参考尺寸')
  const { w, h } = frame
  check(
    [w, h].every((v) => Number.isFinite(v) && v > 0 && v < 1e8),
    field + '的参考尺寸无效',
  )
  return { ...position, frame: { w, h } }
}

function textBox(box, field) {
  const result = {
    ...geometry(box, field),
    text: text(box.text, field + '内容', box.role === 'note' ? 32768 : 4096),
  }
  // Projects created before ordinary text boxes used all boxes as global conditions.
  if (box.role === undefined) return result
  check(box.role === 'global' || box.role === 'note', field + '的类型无效')
  result.role = box.role
  if (box.role === 'global') return result

  if (box.fontSize !== undefined) {
    check(
      Number.isInteger(box.fontSize) && box.fontSize >= 10 && box.fontSize <= 64,
      field + '的字号应为 10 到 64 的整数',
    )
    result.fontSize = box.fontSize
  }
  if (box.bold !== undefined) {
    check(typeof box.bold === 'boolean', field + '的加粗设置无效')
    result.bold = box.bold
  }
  if (box.align !== undefined) {
    check(['left', 'center', 'right'].includes(box.align), field + '的对齐方式无效')
    result.align = box.align
  }
  if (box.border !== undefined) {
    check(['none', 'solid', 'dashed'].includes(box.border), field + '的边框样式无效')
    result.border = box.border
  }
  if (box.width !== undefined) {
    check(
      Number.isInteger(box.width) && box.width >= 80 && box.width <= 800,
      field + '的宽度应为 80 到 800 的整数',
    )
    result.width = box.width
  }
  return result
}

const ports = ['auto', 'left', 'right', 'top', 'bottom']

function transitionShape(edge, field) {
  const shape = {}
  if (edge.style !== undefined) {
    check(['straight', 'polyline', 'curve'].includes(edge.style), field + '的连线样式无效')
    shape.style = edge.style
  }
  for (const key of ['fromPort', 'toPort']) {
    if (edge[key] === undefined) continue
    check(ports.includes(edge[key]), field + '的连接位置无效')
    shape[key] = edge[key]
  }
  for (const key of ['fromRatio', 'toRatio']) {
    const ratio = edge[key]
    if (ratio === undefined) continue
    check(Number.isFinite(ratio) && ratio >= 0 && ratio <= 1, field + '的连接点比例应在 0 到 1 之间')
    shape[key] = ratio
  }
  if (edge.bends !== undefined) {
    check(Array.isArray(edge.bends) && edge.bends.length <= 256, field + '的折点列表无效或超过 256 个')
    shape.bends = edge.bends.map((p) => point(p, field + '折点'))
  }
  if (edge.tracks !== undefined) {
    const { first, offsets } = record(edge.tracks, field + '折线路径')
    check(
      (first === 'h' || first === 'v') &&
        Array.isArray(offsets) &&
        offsets.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e8),
      field + '的线段位置无效',
    )
    shape.tracks = { first, offsets }
  }
  if (edge.controls !== undefined) {
    check(Array.isArray(edge.controls) && edge.controls.length === 2, field + '的曲线需要两个控制点')
    shape.controls = edge.controls.map((p) => point(p, field + '控制点'))
  }
  if (edge.curvature !== undefined) {
    check(
      Number.isFinite(edge.curvature) && Math.abs(edge.curvature) <= 300,
      field + '的弯曲程度应在 -300 到 300 之间',
    )
    shape.curvature = edge.curvature
  }
  return shape
}

function id(value, field) {
  check(
    typeof value === 'string' &&
      /^[\p{L}\p{N}_.:-]{1,128}$/u.test(value) &&
      !(value in Object.prototype) &&
      value !== 'prototype',
    field + '的标识无效',
  )
  return value
}

function items(list, title, read, { uniqueNames = true } = {}) {
  check(Array.isArray(list), title + '列表格式错误')
  const ids = new Set()
  const names = new Set()
  return list.map((item, index) => {
    const field = title + '（第 ' + (index + 1) + ' 项）'
    record(item, field)
    const key = id(item.id, field)
    check(!ids.has(key), field + '的标识重复')
    ids.add(key)
    const result = read(item, field)
    if (uniqueNames && result.name !== undefined) {
      check(!names.has(result.name), field + '的名称重复')
      names.add(result.name)
    }
    return { id: key, ...result }
  })
}

function references(list, ids, field) {
  check(
    Array.isArray(list) && list.every((key) => ids.has(key)) && new Set(list).size === list.length,
    field + '中有重复或不存在的项目',
  )
  return list
}

export function parseProject(rawString) {
  check(typeof rawString === 'string' && rawString.length <= 16 * 1024 * 1024, '项目文件无效或过大')
  let input
  try {
    input = JSON.parse(rawString.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('无法读取 JSON，请选择有效的项目文件')
  }
  record(input, '项目')
  const projectName = name(input.name, '项目名称')
  const signals = items(input.signals, '输出信号', (s, field) => {
    check(Number.isInteger(s.width) && s.width >= 1 && s.width <= 64, field + '的位宽应为 1 到 64 的整数')
    return {
      name: name(s.name, field + '名称'),
      color: color(s.color, field),
      width: s.width,
      description: text(s.description, field + '描述', 32768),
      defaultValue: text(s.defaultValue, field + '默认值'),
    }
  })
  const signalIds = new Set(signals.map((s) => s.id))
  if (Array.isArray(input.states)) {
    check(input.states.length * signals.length <= 500000, '项目中的输出表过大')
  }
  const codes = new Set()
  const states = items(input.states, '状态', (s, field) => {
    let code
    if (s.code !== undefined) {
      const error = stateCodeError([], s.id, s.code)
      check(!error, field + error)
      code = s.code.trim()
      check(!codes.has(code), field + '的状态编号重复')
      codes.add(code)
    }
    if (s.shape !== undefined) {
      check(typeof s.shape === 'string' && Object.hasOwn(shapeNames, s.shape), field + '的形状无效')
    }
    const source = record(s.values, field + '输出值')
    check(
      Object.keys(source).every((key) => signalIds.has(key)),
      field + '引用了不存在的输出信号',
    )
    const values = {}
    for (const signal of signals) {
      values[signal.id] = Object.hasOwn(source, signal.id)
        ? text(source[signal.id], field + '输出值')
        : signal.defaultValue
    }
    return {
      code,
      ...(s.manualCode === true ? { manualCode: true } : {}),
      // Old files omitted the shape for a rounded rectangle.
      shape: s.shape ?? 'rounded',
      ...(s.tint == null ? {} : { tint: tint(s.tint, field) }),
      ...geometry(s, field),
      name: name(s.name, field + '名称'),
      icon: s.icon === undefined ? 'circle' : id(s.icon, field + '图标'),
      color: color(s.color, field),
      note: text(s.note, field + '备注', 32768),
      hiddenSignals: references(s.hiddenSignals ?? [], signalIds, field + '隐藏的信号'),
      values,
    }
  })
  // Reserve explicit codes before filling gaps in older and partially migrated projects.
  let fallback = states.length
  states.forEach((state, index) => {
    if (state.code !== undefined) return
    let code = 'S' + index
    while (codes.has(code)) code = 'S' + fallback++
    state.code = code
    codes.add(code)
  })
  const stateIds = new Set(states.map((s) => s.id))
  const { texts: textItems = [], groups: groupItems = [], showPriorities = true } = input
  const grouped = new Set()
  const groups = items(
    groupItems,
    '状态组',
    (group, field) => {
      const ids = references(group.ids, stateIds, field + '成员')
      check(ids.length >= 2, field + '至少需要两个状态')
      for (const key of ids) {
        check(!grouped.has(key), field + '包含已加入其他组的状态')
        grouped.add(key)
      }
      return { name: name(group.name, field + '名称', 80), ids }
    },
    { uniqueNames: false },
  )
  check(typeof showPriorities === 'boolean', '转移优先级显示设置无效')
  const withRemark = new Set()
  const byState = new Map(states.map((s) => [s.id, s]))
  const texts = items(textItems, '文本框', (box, field) => {
    check(!stateIds.has(box.id), field + '的标识与状态重复')
    const item = textBox(box, field)
    if (box.noteFor !== undefined) {
      check(
        item.role === 'note' && stateIds.has(box.noteFor) && !withRemark.has(box.noteFor),
        field + '的备注来源无效或重复',
      )
      withRemark.add(box.noteFor)
      item.noteFor = box.noteFor
      item.text = byState.get(box.noteFor).note
    }
    if (box.anchor === null) item.anchor = null
    else if (box.anchor !== undefined) {
      const { id, ax, ay, dx, dy } = record(box.anchor, field + '锚点')
      check(stateIds.has(id), field + '锚定的状态不存在')
      check(
        [ax, ay].every((v) => [-1, 0, 1].includes(v)) &&
          [dx, dy].every((v) => Number.isFinite(v) && Math.abs(v) <= 1e8),
        field + '的锚点位置无效',
      )
      item.anchor = { id, ax, ay, dx, dy }
    }
    return item
  })
  const globalIds = new Set(texts.filter((box) => box.role !== 'note').map((box) => box.id))
  // Keep the array order for per-state and global priorities.
  const transitions = items(input.transitions, '转移', (t, field) => {
    check(stateIds.has(t.from) || globalIds.has(t.from), field + '的起点必须是已有状态或全局条件框')
    check(stateIds.has(t.to), field + '的终点必须是已有状态')
    return {
      from: t.from,
      to: t.to,
      label: text(t.label, field + '条件'),
      ...(t.route === undefined ? {} : { route: text(t.route, field + '路径') }),
      ...transitionShape(t, field),
    }
  })
  check(states.length ? stateIds.has(input.initial) : input.initial === '', '初始状态无效')
  const { visible = [...signalIds], showNotes = true, hiddenNotes = [] } = input
  check(typeof showNotes === 'boolean', '备注显示设置无效')
  const { verticalGap = defaultVerticalGap } = input
  check(Number.isInteger(verticalGap) && verticalGap >= 0 && verticalGap <= maxVerticalGap, '纵向间距无效')
  return {
    name: projectName,
    ...(input.projectId === undefined ? {} : { projectId: id(input.projectId, '项目') }),
    verticalGap,
    useStateOrder: input.useStateOrder === true,
    states,
    groups,
    texts,
    transitions,
    initial: input.initial,
    signals,
    visible: references(visible, signalIds, '可见信号'),
    showNotes,
    showLabels: input.showLabels !== false,
    showBlocks: input.showBlocks !== false,
    showPriorities,
    hiddenNotes: references(hiddenNotes, stateIds, '隐藏备注'),
  }
}

export function download(blob, filename) {
  const anchor = document.createElement('a')
  const url = URL.createObjectURL(blob)
  anchor.href = url
  anchor.download = filename.replace(/[\\/:*?"<>|\x00-\x1F]/g, '_')
  anchor.hidden = true
  document.body.append(anchor)
  try {
    anchor.click()
  } finally {
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
}

export function exportProject(doc) {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json;charset=utf-8' })
  download(blob, doc.name + '.json')
}

function csvCell(value) {
  const string = String(value)
  // Spreadsheet programs can evaluate quoted strings as formulas, even after whitespace.
  const safe = /^[\s\u200B-\u200F]*[=+@\-＝＋＠－\t\r\n]/u.test(string) ? "'" + string : string
  return '"' + safe.replace(/"/g, '""') + '"'
}

export function exportCSV(doc, signalsInRows = false) {
  const rows = signalsInRows
    ? [
        ['信号名称', '位宽 (bit)', '默认值', '信号说明', ...doc.states.map((s) => s.code + ' · ' + s.name)],
        ...doc.signals.map((signal) => [
          signal.name,
          signal.width,
          signal.defaultValue,
          signal.description,
          ...doc.states.map((state) => state.values[signal.id] ?? signal.defaultValue),
        ]),
      ]
    : [
        ['状态编号', '状态名称', '初始状态', '备注', ...doc.signals.map((s) => s.name)],
        ...doc.states.map((state) => [
          state.code,
          state.name,
          state.id === doc.initial ? '是' : '否',
          state.note,
          ...doc.signals.map((s) => state.values[s.id] ?? s.defaultValue),
        ]),
      ]
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
  const blob = new Blob(['\uFEFF', csv, '\r\n'], { type: 'text/csv;charset=utf-8' })
  download(blob, doc.name + '-输出信号.csv')
}
