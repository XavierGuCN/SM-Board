import { defaultVerticalGap, neutralColor, priorityModes } from './model.js'
import { followingLabel } from './conditionSources.js'
import { isAutoCode } from './numbering.js'
import { priorityMode, transitionPriorities } from './priorities.js'
import { shapeNames } from './shapes.js'

const byId = (items = []) => new Map(items.map((item) => [item.id, item]))
const stateName = (state) => state.code + ' ' + state.name
const number = (n) => Number(n.toFixed(3))
const point = ({ x, y }) => '(' + number(x) + ', ' + number(y) + ')'
const px = (value) => value + ' px'
const onOff = (on) => (on ? 'On' : 'Off')
const color = (hex = neutralColor) => (hex.length === 4 ? hex.replace(/[\da-f]/gi, '$&$&') : hex).toLowerCase()
const styles = { auto: 'Auto', straight: 'Straight', polyline: 'Polyline', curve: 'Curve' }
const routes = {
  auto: 'Auto',
  horizontal: 'Horizontal',
  vertical: 'Vertical',
  above: 'Route above',
  below: 'Route below',
  left: 'Route left',
  right: 'Route right',
}
function port(side, ratio = 0.5) {
  const name = { top: 'Top', bottom: 'Bottom', left: 'Left', right: 'Right' }[side]
  return name ? name + ' ' + number(ratio * 100) + '%' : 'Auto'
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
    const title = box.role === 'note' ? 'Text box ' + ++note : 'Global condition ' + ++global
    names.set(box.id, title + (box.text ? ' · ' + box.text.split('\n')[0] : ''))
  }
  const hidden = new Map()
  for (const state of states.values()) {
    for (const id of state.hiddenSignals ?? []) {
      if (!hidden.has(id)) hidden.set(id, [])
      hidden.get(id).push(state.id)
    }
  }
  const ref = (id) => ({ key: id, text: names.get(id) || 'None' })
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
    'Project name': doc.name,
    'Initial state': ref(doc.initial),
    'Vertical gap': px(doc.verticalGap ?? defaultVerticalGap),
    'Layout order': doc.useStateOrder ? 'State list' : 'Transition paths',
    'State notes': onOff(doc.showNotes !== false),
    'Transition condition': onOff(doc.showLabels !== false),
    'Condition background': onOff(doc.labelBackground !== false),
    'Condition border': onOff(doc.labelBorder === true),
    'Transition priority': priorityModes[priorityMode(doc)],
    'Block guides': onOff(doc.showBlocks !== false),
  }
}

function stateFields(s, ctx, other, extra) {
  const fields = {
    'State ID': s.code,
    'State name': s.name,
    'State order': ctx.stateOrder.get(s.id),
    Numbering: extra(isAutoCode(s) ? 'Auto' : 'Custom', 'Auto'),
    Note: extra(s.note, ''),
    'Note visibility': extra(ctx.hiddenNotes.has(s.id) ? 'Hidden' : 'Visible', 'Visible'),
    Shape: shapeNames[s.shape ?? 'rounded'],
    Fill: extra(s.tint ? color(s.tint) : 'Default', 'Default'),
    Color: extra(color(s.color), neutralColor),
    Position: point(s),
  }
  // Match by direction and port. Resetting a preference restores automatic placement.
  for (const [key, label] of [
    ['junctions', 'Junction · '],
    ['incomingJunctions', 'Merge junction · '],
  ]) {
    for (const { side, ratio } of other.states.get(s.id)?.[key] ?? []) {
      fields[label + port(side, ratio)] = 'Auto'
    }
    for (const { side, ratio, disabled, dx, dy } of s[key] ?? []) {
      fields[label + port(side, ratio)] = disabled ? 'Off' : px(point({ x: dx, y: dy }))
    }
  }
  // Keep non-default values on the added/removed object itself instead of
  // emitting a second change record for every row of the output matrix.
  if (!other.states.has(s.id)) {
    for (const signal of ctx.signals.values()) {
      const value = s.values[signal.id] ?? signal.defaultValue
      if (value !== signal.defaultValue) fields['Output · ' + signal.name] = value
    }
  }
  return fields
}

function signalFields(signal, ctx, other, extra) {
  const visible = ctx.visible.has(signal.id)
  const hidden = ctx.hidden.get(signal.id)
  const fields = {
    'Signal name': signal.name,
    'Signal order': ctx.signalOrder.get(signal.id),
    'Bit width': signal.width,
    'Default value': signal.defaultValue,
    Description: extra(signal.description, ''),
    Color: extra(color(signal.color), neutralColor),
    'Canvas visibility': visible ? 'Visible' : 'Hidden',
    'Hidden in states': visible && hidden ? ctx.refs(hidden) : undefined,
  }
  if (!other.signals.has(signal.id)) {
    for (const s of ctx.states.values()) {
      if (!other.states.has(s.id)) continue
      const value = s.values[signal.id] ?? signal.defaultValue
      if (value !== signal.defaultValue) fields['Output · ' + stateName(s)] = value
    }
  }
  return fields
}

function transitionFields(edge, ctx, other, extra) {
  const route = edge.route || 'auto'
  const tracks = edge.tracks
  return {
    From: ctx.ref(edge.from),
    To: ctx.ref(edge.to),
    'Transition condition': edge.label,
    'Transition priority': ctx.priorities.get(edge.id).label,
    'Line style': styles[edge.style ?? 'auto'],
    Routing: extra(Object.hasOwn(routes, route) ? routes[route] : route, 'Auto'),
    'Start point': extra(port(edge.fromPort, edge.fromRatio), 'Auto'),
    'End point': extra(port(edge.toPort, edge.toRatio), 'Auto'),
    'Polyline path':
      tracks &&
      (tracks.first === 'h' ? 'Horizontal first' : 'Vertical first') +
        ' · ' +
        tracks.offsets.map(number).join(', '),
    'Bend offsets': edge.bends?.map(point).join(' → '),
    Curvature: extra(edge.curvature ?? 50, 50),
    'Control points': edge.controls?.map(point).join(' → '),
  }
}

function textFields(box, ctx, other, extra) {
  const { anchor } = box
  const fields = {
    Type: box.role === 'note' ? (box.noteFor ? 'State note' : 'Text box') : 'Global condition',
    'Note owner': box.noteFor && ctx.ref(box.noteFor),
    // An external remark is the same text as its owner's note.
    Text: box.noteFor ? undefined : box.text,
    'Anchored to': anchor ? ctx.ref(anchor.id) : anchor === null ? 'Free' : 'Auto',
    Position: anchor ? undefined : point(box),
    Anchor:
      anchor && ['Left', 'Center', 'Right'][anchor.ax + 1] + ' / ' + ['Top', 'Center', 'Bottom'][anchor.ay + 1],
    Offset: anchor && point({ x: anchor.dx, y: anchor.dy }),
  }
  if (box.role === 'note')
    Object.assign(fields, {
      'Font size': extra(px(box.fontSize ?? 16), '16 px'),
      Width: extra(px(box.width ?? 224), '224 px'),
      Bold: extra(onOff(box.bold), 'Off'),
      Alignment: extra({ left: 'Left', center: 'Center', right: 'Right' }[box.align ?? 'left'], 'Left'),
      Border: extra({ none: 'None', solid: 'Solid', dashed: 'Dashed' }[box.border ?? 'none'], 'None'),
    })
  else if (box.sourceMode === 'following') fields.Sources = { key: '*following', text: followingLabel }
  else if (box.sourceIds === undefined) fields.Sources = { key: '*', text: 'All states' }
  else fields.Sources = box.sourceIds.length ? ctx.refs(box.sourceIds) : { key: '', text: 'No sources' }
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
  if (project.length)
    changes.push({ section: 'Project', title: 'Project settings', kind: 'changed', fields: project })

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
  visit('states', 'State', stateName, stateFields)
  visit(
    'transitions',
    'Transition',
    (e, ctx) => ctx.ref(e.from).text + ' → ' + ctx.ref(e.to).text + ' · ' + ctx.priorities.get(e.id).label,
    transitionFields,
  )
  visit('signals', 'Output signal', (s) => s.name, signalFields)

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
    if (fields.length)
      changes.push({ section: 'Output value', title: stateName(state), kind: 'changed', fields })
  }

  visit(
    'texts',
    (t) => (t.role === 'note' ? 'Text box' : 'Global condition'),
    (t, ctx) => (t.noteFor ? ctx.ref(t.noteFor).text + ' · External note' : ctx.ref(t.id).text),
    textFields,
  )
  visit(
    'groups',
    'State group',
    (g) => g.name,
    (g, ctx) => ({ 'Group name': g.name, Members: ctx.refs(g.ids) }),
  )
  return changes
}
