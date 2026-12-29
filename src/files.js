import { describedOutput, initialOutput, isComplex } from './outputBehavior.js'
import { validateEncoding } from './stateEncoding.js'
import { validateIgnores } from './lintSettings.js'
import { legacyVerticalGap, maxVerticalGap, neutralColor, priorityModes } from './model.js'
import { priorityMode } from './priorities.js'
import { readShape } from './shapes.js'
import { readRich } from './richData.js'

// Build a fresh document from known fields. Imported IDs become object keys in the editor.
function check(ok, message) {
  if (!ok) throw new Error(message)
}

function record(value, field) {
  check(value !== null && typeof value === 'object' && !Array.isArray(value), field + ' has an invalid format.')
  return value
}

function text(value, field, max = 4096) {
  check(
    typeof value === 'string' && !/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(value),
    field + ' must be valid text.',
  )
  check(value.length <= max, field + ' is too long.')
  return value
}

function name(value, field, max = 256) {
  const result = text(value, field, max).trim()
  check(result && !/[\t\r\n]/.test(result), field + ' must be a single, nonempty line without tabs.')
  return result
}

function color(value = neutralColor, field) {
  check(
    typeof value === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value),
    field + ' has an invalid color.',
  )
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
    field + ' has invalid coordinates.',
  )
  return { x, y }
}

function geometry(value, field) {
  const position = point(value, field)
  const { frame } = value
  if (frame === undefined) return position
  record(frame, field + ' reference size')
  const { w, h } = frame
  check(
    [w, h].every((v) => Number.isFinite(v) && v > 0 && v < 1e8),
    field + ' has an invalid reference size.',
  )
  return { ...position, frame: { w, h } }
}

function textBox(box, field) {
  const result = {
    ...geometry(box, field),
    text: text(box.text, field + ' content', box.role === 'note' ? 32768 : 4096),
  }
  // Projects created before ordinary text boxes used all boxes as global conditions.
  if (box.role === undefined) return result
  check(box.role === 'global' || box.role === 'note', field + ' has an invalid type.')
  result.role = box.role
  if (box.role === 'global') return result

  if (box.fontSize !== undefined) {
    check(
      Number.isInteger(box.fontSize) && box.fontSize >= 10 && box.fontSize <= 64,
      field + ' font size must be an integer from 10 to 64.',
    )
    result.fontSize = box.fontSize
  }
  if (box.bold !== undefined) {
    check(typeof box.bold === 'boolean', field + ' has an invalid bold setting.')
    result.bold = box.bold
  }
  if (box.align !== undefined) {
    check(['left', 'center', 'right'].includes(box.align), field + ' has invalid alignment.')
    result.align = box.align
  }
  if (box.border !== undefined) {
    check(['none', 'solid', 'dashed'].includes(box.border), field + ' has an invalid border style.')
    result.border = box.border
  }
  if (box.width !== undefined) {
    check(
      Number.isInteger(box.width) && box.width >= 80 && box.width <= 800,
      field + ' width must be an integer from 80 to 800.',
    )
    result.width = box.width
  }
  return result
}

const ports = ['auto', 'left', 'right', 'top', 'bottom']

function readAnchor(value, field, stateIds) {
  const { id, ax, ay, dx, dy } = record(value, field + ' anchor')
  check(stateIds.has(id), field + ' is anchored to a missing state.')
  check(
    [ax, ay].every((v) => [-1, 0, 1].includes(v)) &&
      [dx, dy].every((v) => Number.isFinite(v) && Math.abs(v) <= 1e8),
    field + ' has an invalid anchor position.',
  )
  return { id, ax, ay, dx, dy }
}

// Incoming and outgoing preferences are independent, even on the same port.
// An unconfigured port has no entry and uses the automatic layout.
function junctions(list, field, stateIds, owner) {
  check(Array.isArray(list), field + ' list has an invalid format.')
  const seen = new Set()
  return list.map((entry, i) => {
    const label = field + ' ' + (i + 1)
    const { side, ratio, dx, dy, disabled, anchor } = record(entry, label)
    check(side !== 'auto' && ports.includes(side), label + ' has an invalid side.')
    check(Number.isFinite(ratio) && ratio >= 0 && ratio <= 1, label + ' ratio must be between 0 and 1.')
    const key = side + ':' + ratio
    check(!seen.has(key), label + ' repeats a port.')
    seen.add(key)
    if (disabled === true) {
      check(Object.keys(entry).length === 3, label + ' must only specify its port and disabled setting.')
      return { side, ratio, disabled }
    }
    check(
      Object.keys(entry).length === (anchor === undefined ? 4 : 5) &&
        [dx, dy].every((v) => Number.isFinite(v) && Math.abs(v) <= 1e8),
      label + ' requires valid horizontal and vertical offsets.',
    )
    const item = { side, ratio, dx, dy }
    if (anchor !== undefined) {
      item.anchor = readAnchor(anchor, label, stateIds)
      check(item.anchor.id !== owner, label + ' cannot be anchored to its own state.')
    }
    return item
  })
}

function transitionShape(edge, field) {
  const shape = {}
  if (edge.style !== undefined) {
    check(['straight', 'polyline', 'curve'].includes(edge.style), field + ' has an invalid line style.')
    shape.style = edge.style
  }
  for (const key of ['fromPort', 'toPort']) {
    if (edge[key] === undefined) continue
    check(ports.includes(edge[key]), field + ' has an invalid connection point.')
    shape[key] = edge[key]
  }
  for (const key of ['fromRatio', 'toRatio', 'labelRatio']) {
    const ratio = edge[key]
    if (ratio === undefined) continue
    check(
      Number.isFinite(ratio) && ratio >= 0 && ratio <= 1,
      field +
        (key === 'labelRatio' ? ' condition position' : ' connection point ratio') +
        ' must be between 0 and 1.',
    )
    shape[key] = ratio
  }
  if (edge.bends !== undefined) {
    check(
      Array.isArray(edge.bends) && edge.bends.length <= 256,
      field + ' needs a list of up to 256 bend points.',
    )
    shape.bends = edge.bends.map((p) => point(p, field + ' bend point'))
  }
  if (edge.tracks !== undefined) {
    const { first, offsets } = record(edge.tracks, field + ' polyline path')
    check(
      (first === 'h' || first === 'v') &&
        Array.isArray(offsets) &&
        offsets.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e8),
      field + ' has an invalid segment position.',
    )
    shape.tracks = { first, offsets }
  }
  if (edge.controls !== undefined) {
    check(
      Array.isArray(edge.controls) && edge.controls.length === 2,
      field + ' requires two curve control points.',
    )
    shape.controls = edge.controls.map((p) => point(p, field + ' control point'))
  }
  if (edge.curvature !== undefined) {
    check(
      Number.isFinite(edge.curvature) && Math.abs(edge.curvature) <= 300,
      field + ' curvature must be between -300 and 300.',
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
    field + ' has an invalid internal ID.',
  )
  return value
}

function items(list, title, read, { uniqueNames = true } = {}) {
  check(Array.isArray(list), title + ' list has an invalid format.')
  const ids = new Set()
  const names = new Set()
  return list.map((item, index) => {
    const field = title + ' ' + (index + 1)
    record(item, field)
    const key = id(item.id, field)
    check(!ids.has(key), field + ' has a duplicate internal ID.')
    ids.add(key)
    const result = read(item, field)
    if (uniqueNames && result.name !== undefined) {
      check(!names.has(result.name), field + ' has a duplicate name.')
      names.add(result.name)
    }
    return { id: key, ...result }
  })
}

function references(list, ids, field) {
  check(
    Array.isArray(list) && list.every((key) => ids.has(key)) && new Set(list).size === list.length,
    field + ' contain duplicate or missing entries.',
  )
  return list
}

// Keep absence meaningful for legacy snapshots, even if a version is opened
// from IndexedDB without going through the file import parser.
export function readFsmSettings(input, stateIds) {
  return {
    ...(input.encoding === undefined ? {} : { encoding: validateEncoding(input.encoding, stateIds) }),
    ...(input.lintIgnores === undefined ? {} : { lintIgnores: validateIgnores(input.lintIgnores) }),
  }
}

export function parseProject(rawString) {
  check(
    typeof rawString === 'string' && rawString.length <= 16 * 1024 * 1024,
    'Invalid or oversized project file.',
  )
  let input
  try {
    input = JSON.parse(rawString.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('Invalid JSON. Choose a valid project file.')
  }
  record(input, 'Project')
  const projectName = name(input.name, 'Project name')
  const signals = items(input.signals, 'Output signal', (s, field) => {
    check(
      Number.isInteger(s.width) && s.width >= 1 && s.width <= 64,
      field + ' bit width must be an integer from 1 to 64.',
    )
    const item = {
      name: name(s.name, field + ' name'),
      color: color(s.color, field),
      width: s.width,
      description: text(s.description, field + ' description', 32768),
      defaultValue: text(s.defaultValue, field + ' default value'),
    }
    if (s.kind !== undefined) {
      check(s.kind === 'counter' || s.kind === 'output', field + ' has an invalid signal type.')
      item.kind = s.kind
    }
    if (s.resetCondition !== undefined) {
      check(s.kind === 'counter', field + ' reset condition requires an FSM counter.')
      item.resetCondition = text(s.resetCondition, field + ' reset condition')
    }
    return readRich(s, item, ['name'], field)
  })
  const signalIds = new Set(signals.map((s) => s.id))
  if (Array.isArray(input.states)) {
    check(input.states.length * signals.length <= 500000, 'The output table is too large.')
  }
  const codes = new Set()
  const stateFields = ['code', 'name', 'note', ...signals.map((s) => 'value:' + s.id)]
  const states = items(input.states, 'State', (s, field) => {
    let code
    if (s.code !== undefined) {
      check(typeof s.code === 'string' && s.code.trim(), field + '. Enter a state ID.')
      code = s.code.trim()
      check(code.length <= 64, field + '. State IDs can have up to 64 characters.')
      check(!/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(code), field + '. Enter the state ID on one line.')
      check(!codes.has(code), field + ' has a duplicate state ID.')
      codes.add(code)
    }
    const shape = readShape(s.shape)
    check(shape, field + ' has an invalid shape.')
    const source = record(s.values, field + ' output values')
    check(
      Object.keys(source).every((key) => signalIds.has(key)),
      field + ' references a missing output signal.',
    )
    const values = {}
    for (const signal of signals) {
      values[signal.id] = Object.hasOwn(source, signal.id)
        ? text(source[signal.id], field + ' output values')
        : initialOutput(signal)
    }
    const item = {
      code,
      ...(s.manualCode === true ? { manualCode: true } : {}),
      ...(s.autoName === false ? { autoName: false } : {}),
      ...(s.autoName === true && /^S\d+$/.test(code) && s.name === 'STATE_' + code.slice(1)
        ? { autoName: true }
        : {}),
      shape,
      ...(s.tint == null ? {} : { tint: tint(s.tint, field) }),
      ...geometry(s, field),
      name: name(s.name, field + ' name'),
      icon: s.icon === undefined ? 'circle' : id(s.icon, field + ' icon'),
      color: color(s.color, field),
      note: text(s.note, field + ' note', 32768),
      values,
    }
    if (s.outputNotes !== undefined) {
      const notes = record(s.outputNotes, field + ' output behavior notes')
      item.outputNotes = {}
      for (const [key, note] of Object.entries(notes)) {
        check(signalIds.has(key) && isComplex(values[key]), field + ' has an invalid output behavior note.')
        item.outputNotes[key] = text(note, field + ' output behavior note')
      }
    }
    return readRich(s, item, stateFields, field)
  })
  // A junction can refer to a state further down the list.
  const stateIds = new Set(states.map((s) => s.id))
  let fallback = states.length
  states.forEach((state, index) => {
    const { junctions: outgoing, incomingJunctions: incoming } = input.states[index]
    const field = 'State ' + (index + 1)
    if (outgoing !== undefined) state.junctions = junctions(outgoing, field + ' junction', stateIds, state.id)
    if (incoming !== undefined)
      state.incomingJunctions = junctions(incoming, field + ' merge junction', stateIds, state.id)
    // Reserve explicit codes before filling gaps in older and partially migrated projects.
    if (state.code !== undefined) return
    let code = 'S' + index
    while (codes.has(code)) code = 'S' + fallback++
    state.code = code
    codes.add(code)
  })
  const { texts: textItems = [], groups: groupItems = [] } = input
  const grouped = new Set()
  const groups = items(
    groupItems,
    'State group',
    (group, field) => {
      const ids = references(group.ids, stateIds, field + ' members')
      check(ids.length >= 2, field + ' needs at least two states.')
      for (const key of ids) {
        check(!grouped.has(key), field + ' contains a state that already belongs to another group.')
        grouped.add(key)
      }
      const item = { name: name(group.name, field + ' name', 80), ids }
      if (group.border !== undefined) {
        check(
          ['none', 'solid', 'dashed', 'dotted'].includes(group.border),
          field + ' has an invalid border style.',
        )
        item.border = group.border
      }
      if (group.borderColor !== undefined) item.borderColor = tint(group.borderColor, field + ' border')
      if (group.fill !== undefined)
        item.fill = group.fill === 'none' ? 'none' : tint(group.fill, field + ' fill')
      return readRich(group, item, ['name'], field)
    },
    { uniqueNames: false },
  )
  const withRemark = new Set()
  const byState = new Map(states.map((s) => [s.id, s]))
  const texts = items(textItems, 'Text box', (box, field) => {
    check(!stateIds.has(box.id), field + ' uses the same internal ID as a state.')
    const item = readRich(box, textBox(box, field), ['text'], field)
    // Keep dynamic rules independent of the state order in this snapshot.
    // Legacy conditions without a rule or a list apply to all states.
    if (box.sourceMode !== undefined) {
      check(item.role !== 'note', field + ' cannot have a source mode.')
      check(box.sourceMode === 'following', field + ' has an invalid source mode.')
      check(box.sourceIds === undefined, field + ' cannot combine a source mode with fixed source states.')
      item.sourceMode = box.sourceMode
    } else if (box.sourceIds !== undefined) {
      check(item.role !== 'note', field + ' cannot have source states.')
      item.sourceIds = references(box.sourceIds, stateIds, field + ' source states')
    }
    if (box.rtlCondition !== undefined) {
      check(item.role !== 'note', field + ' cannot have an RTL condition.')
      item.rtlCondition = text(box.rtlCondition, field + ' RTL condition')
    }
    if (box.noteFor !== undefined) {
      check(
        item.role === 'note' && stateIds.has(box.noteFor) && !withRemark.has(box.noteFor),
        field + ' has an invalid or duplicate note source.',
      )
      withRemark.add(box.noteFor)
      item.noteFor = box.noteFor
      const owner = byState.get(box.noteFor)
      item.text = owner.note
      if (owner.rich?.note) item.rich = { text: owner.rich.note }
      else delete item.rich
    }
    if (box.anchor === null) item.anchor = null
    else if (box.anchor !== undefined) item.anchor = readAnchor(box.anchor, field, stateIds)
    return item
  })
  const globalIds = new Set(texts.filter((box) => box.role !== 'note').map((box) => box.id))
  // Keep the array order for per-state and global priorities.
  const transitions = items(input.transitions, 'Transition', (t, field) => {
    check(
      stateIds.has(t.from) || globalIds.has(t.from),
      field + ' must start at an existing state or global condition.',
    )
    check(stateIds.has(t.to), field + ' must end at an existing state.')
    const item = {
      from: t.from,
      to: t.to,
      label: text(t.label, field + ' condition'),
      ...(t.note === undefined ? {} : { note: text(t.note, field + ' note', 32768) }),
      ...(t.route === undefined ? {} : { route: text(t.route, field + ' path') }),
      ...transitionShape(t, field),
    }
    if (t.rtlCondition !== undefined) item.rtlCondition = text(t.rtlCondition, field + ' RTL condition')
    if (t.oneClockConfirmed !== undefined) {
      check(typeof t.oneClockConfirmed === 'boolean', field + ' has an invalid One Clock confirmation.')
      item.oneClockConfirmed = t.oneClockConfirmed
    }
    return readRich(t, item, ['label', 'note'], field)
  })
  check(states.length ? stateIds.has(input.initial) : input.initial === '', 'Invalid initial state.')
  const { visible = [...signalIds], showNotes = true, hiddenNotes = [], showBlocks = false } = input
  check(typeof showNotes === 'boolean', 'Invalid note display setting.')
  check(typeof showBlocks === 'boolean' || showBlocks === 'auto', 'Invalid block guide display setting.')
  const { labelBackground = true, labelBorder = false, showPriorities = true } = input
  check(typeof labelBackground === 'boolean', 'Invalid condition background setting.')
  check(typeof labelBorder === 'boolean', 'Invalid condition border setting.')
  check(
    typeof showPriorities === 'boolean' &&
      (input.priorityMode === undefined ||
        (typeof input.priorityMode === 'string' && Object.hasOwn(priorityModes, input.priorityMode))),
    'Invalid transition priority display setting.',
  )
  const { verticalGap = legacyVerticalGap } = input
  check(
    Number.isInteger(verticalGap) && verticalGap >= 0 && verticalGap <= maxVerticalGap,
    'Invalid vertical spacing.',
  )
  return {
    name: projectName,
    ...readFsmSettings(input, stateIds),
    ...(input.projectId === undefined ? {} : { projectId: id(input.projectId, 'Project') }),
    verticalGap,
    useStateOrder: input.useStateOrder === true,
    states,
    groups,
    texts,
    transitions,
    initial: input.initial,
    signals,
    visible: references(visible, signalIds, 'Visible signals'),
    showNotes,
    showLabels: input.showLabels !== false,
    labelBackground,
    labelBorder,
    showBlocks,
    priorityMode: priorityMode(input),
    hiddenNotes: references(hiddenNotes, stateIds, 'Hidden notes'),
  }
}

export function fileName(filename) {
  return filename.replace(/[\\/:*?"<>|\x00-\x1F]/g, '_')
}

export function download(blob, filename) {
  const anchor = document.createElement('a')
  const url = URL.createObjectURL(blob)
  anchor.href = url
  anchor.download = fileName(filename)
  anchor.hidden = true
  document.body.append(anchor)
  try {
    anchor.click()
  } finally {
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
}

export function projectBlob(doc) {
  return new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json;charset=utf-8' })
}

export function exportProject(doc) {
  download(projectBlob(doc), doc.name + '.json')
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
        [
          'Signal name',
          'Bit width',
          'Default value',
          'Description',
          ...doc.states.map((s) => s.code + ' · ' + s.name),
        ],
        ...doc.signals.map((signal) => [
          signal.name,
          signal.width,
          signal.defaultValue,
          signal.description,
          ...doc.states.map((state) => describedOutput(state, signal)),
        ]),
      ]
    : [
        ['State ID', 'State name', 'Initial state', 'Notes', ...doc.signals.map((s) => s.name)],
        ...doc.states.map((state) => [
          state.code,
          state.name,
          state.id === doc.initial ? 'Yes' : 'No',
          state.note,
          ...doc.signals.map((s) => describedOutput(state, s)),
        ]),
      ]
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
  const blob = new Blob(['\uFEFF', csv, '\r\n'], { type: 'text/csv;charset=utf-8' })
  download(blob, doc.name + '-outputs.csv')
}
