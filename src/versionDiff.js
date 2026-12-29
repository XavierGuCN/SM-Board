import { behaviorChanges, difference } from './versionBehavior.js'
import { describedOutput, isCounter } from './outputBehavior.js'
import { encodingModes } from './stateEncoding.js'
import { editableLabel } from './conditionText.js'
import { defaultVerticalGap, neutralColor, priorityModes } from './model.js'
import { sourceRules } from './conditionSources.js'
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
const borders = { none: 'None', solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' }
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

function anchorSides({ ax, ay }) {
  return ['Left', 'Center', 'Right'][ax + 1] + ' / ' + ['Top', 'Center', 'Bottom'][ay + 1]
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
  const ref = (id) => ({ key: id, text: names.get(id) || 'None' })
  const refs = (ids) => ({ key: [...ids].sort().join(','), text: ids.map((id) => names.get(id)).join('\n') })
  return {
    doc,
    states,
    signals,
    texts,
    ref,
    refs,
    groups: byId(doc.groups),
    visible: new Set(doc.visible ?? signals.keys()),
    hiddenNotes: new Set(doc.hiddenNotes),
    priorities: transitionPriorities(doc),
    transitions: byId(doc.transitions),
  }
}

// Compare the relative order of surviving items only. An insertion above a
// state does not mean that every state below it was manually reordered.
function order(items, other, start) {
  const common = [...other.keys()].filter((id) => items.has(id))
  const result = new Map()
  let pos = start,
    rank = 0
  for (const id of items.keys()) {
    const retained = other.has(id)
    if (!retained || common[rank] !== id) result.set(id, pos)
    pos++
    if (retained) rank++
  }
  return result
}

function settings({ doc, ref }) {
  return {
    'Project name': doc.name,
    'Encoding mode': encodingModes[doc.encoding?.mode ?? 'binary'],
    'Custom bit width': doc.encoding?.width,
    'Ignored diagnostics':
      doc.lintIgnores
        ?.map(({ rule, fingerprint }) => rule + ' · ' + fingerprint)
        .sort()
        .join('\n') || undefined,
    'Initial state': ref(doc.initial),
    'Vertical gap': px(doc.verticalGap ?? defaultVerticalGap),
    'Layout order': doc.useStateOrder ? 'State list' : 'Transition paths',
    'Show notes': onOff(doc.showNotes !== false),
    'Transition condition': onOff(doc.showLabels !== false),
    'Condition background': onOff(doc.labelBackground !== false),
    'Condition border': onOff(doc.labelBorder === true),
    'Transition priority': priorityModes[priorityMode(doc)],
    'Block guides': doc.showBlocks === 'auto' ? 'Auto' : onOff(doc.showBlocks === true),
  }
}

// Plain text already has its own field. Describe the positions and styles
// separately so changing just a span or a list still appears in a diff.
function formatting(doc) {
  if (!doc) return
  const rows = []
  let line = 0,
    column = 0
  const names = {
    heading: 'Heading',
    orderedList: 'Numbered list',
    bulletList: 'Bulleted list',
    blockquote: 'Quote',
    codeBlock: 'Code block',
  }
  function visit({ type, attrs = {}, marks, text, content = [] }, parents = []) {
    if (type === 'text') {
      const start = column + 1
      const lines = text.split('\n')
      line += lines.length - 1
      column = (lines.length > 1 ? 0 : column) + Array.from(lines.at(-1)).length
      if (!marks?.length) return
      const styles = marks.flatMap((mark) => {
        if (mark.type !== 'textStyle') return mark.type[0].toUpperCase() + mark.type.slice(1)
        const { color, backgroundColor, fontSize, fontFamily } = mark.attrs ?? {}
        return [color, backgroundColor && 'Background ' + backgroundColor, fontSize, fontFamily].filter(Boolean)
      })
      if (styles.length) rows.push('Line ' + line + ' · ' + start + '–' + column + ' · ' + styles.join(', '))
      return
    }
    const style = [
      ...parents,
      names[type],
      attrs.level,
      attrs.type,
      attrs.language,
      attrs.textAlign,
      attrs.indent && 'Indent ' + attrs.indent,
    ].filter(Boolean)
    if (['paragraph', 'heading', 'codeBlock', 'hardBreak'].includes(type)) {
      line++
      column = 0
      if (style.length) rows.push('Line ' + line + ' · ' + style.join(' '))
    }
    content.forEach((child, i) =>
      visit(child, type === 'orderedList' ? [...style, (attrs.start ?? 1) + i + '.'] : style),
    )
  }
  visit(doc)
  return rows.join('\n') || undefined
}

function stateFields(s, ctx, other, extra) {
  const fields = {
    'State ID': s.code,
    'Custom code': ctx.doc.encoding?.customByStateId?.[s.id],
    'State ID formatting': formatting(s.rich?.code),
    'State name': s.name,
    'State name formatting': formatting(s.rich?.name),
    'State order': ctx.stateOrder.get(s.id),
    Numbering: extra(isAutoCode(s) ? 'Auto' : 'Custom', 'Auto'),
    Note: extra(s.note, ''),
    'Note formatting': formatting(s.rich?.note),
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
    for (const { side, ratio, disabled, dx, dy, anchor } of s[key] ?? []) {
      const title = label + port(side, ratio)
      fields[title] = disabled ? 'Off' : px(point({ x: dx, y: dy }))
      if (anchor) {
        fields[title + ' · Anchored to'] = ctx.ref(anchor.id)
        fields[title + ' · Anchor'] = anchorSides(anchor) + ' · ' + px(point({ x: anchor.dx, y: anchor.dy }))
      }
    }
  }
  // Keep non-default values on the added/removed object itself instead of
  // emitting a second change record for every row of the output matrix.
  if (!other.states.has(s.id)) {
    for (const signal of ctx.signals.values()) {
      const value = describedOutput(s, signal)
      if (value !== signal.defaultValue) fields['Output · ' + signal.name] = value
      if (s.rich?.['value:' + signal.id])
        fields['Output formatting · ' + signal.name] = formatting(s.rich['value:' + signal.id])
    }
  }
  return fields
}

function signalFields(signal, ctx, other, extra) {
  const visible = ctx.visible.has(signal.id)
  const fields = {
    'Signal name': signal.name,
    'Signal name formatting': formatting(signal.rich?.name),
    'Signal order': ctx.signalOrder.get(signal.id),
    'Bit width': signal.width,
    'Signal type': extra(isCounter(signal) ? 'FSM Counter' : 'FSM Output', 'FSM Output'),
    'Default value': signal.defaultValue,
    'Reset condition': signal.resetCondition || undefined,
    Description: extra(signal.description, ''),
    Color: extra(color(signal.color), neutralColor),
    'Canvas visibility': visible ? 'Visible' : 'Hidden',
  }
  if (!other.signals.has(signal.id)) {
    for (const s of ctx.states.values()) {
      if (!other.states.has(s.id)) continue
      const value = describedOutput(s, signal)
      if (value !== signal.defaultValue) fields['Output · ' + stateName(s)] = value
      if (s.rich?.['value:' + signal.id])
        fields['Output formatting · ' + stateName(s)] = formatting(s.rich['value:' + signal.id])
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
    'Transition condition': editableLabel(edge),
    'RTL condition': edge.rtlCondition,
    'Condition formatting': formatting(edge.rich?.label),
    'Condition position': extra(
      edge.labelRatio === undefined ? 'Auto' : number(edge.labelRatio * 100) + '%',
      'Auto',
    ),
    Note: extra(edge.note ?? '', ''),
    'Note formatting': formatting(edge.rich?.note),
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
    'RTL condition': box.rtlCondition,
    'Text formatting': box.noteFor ? undefined : formatting(box.rich?.text),
    'Anchored to': anchor ? ctx.ref(anchor.id) : anchor === null ? 'Free' : 'Auto',
    Position: anchor ? undefined : point(box),
    Anchor: anchor && anchorSides(anchor),
    Offset: anchor && point({ x: anchor.dx, y: anchor.dy }),
  }
  if (box.role === 'note')
    Object.assign(fields, {
      'Font size': extra(px(box.fontSize ?? 16), '16 px'),
      Width: extra(px(box.width ?? 224), '224 px'),
      Bold: extra(onOff(box.bold), 'Off'),
      Alignment: extra({ left: 'Left', center: 'Center', right: 'Right' }[box.align ?? 'left'], 'Left'),
      Border: extra(borders[box.border ?? 'none'], 'None'),
    })
  else if (box.sourceMode === 'following') fields.Sources = { key: '*following', text: sourceRules.following }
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

export function compareVersions(before, after) {
  const a = context(before)
  const b = context(after)
  const changes = []
  const project = compareFields(settings(a), settings(b))
  if (project.length)
    changes.push(
      difference('project', 'settings', {
        section: 'Project',
        title: 'Project settings',
        kind: 'changed',
        fields: project,
      }),
    )

  const types = { states: 'state', transitions: 'edge', texts: 'text', groups: 'group', signals: 'signal' }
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
      changes.push(
        difference(types[type], id, {
          section: typeof section === 'string' ? section : section(item),
          title: title(item, ctx),
          kind,
          fields,
          ...(type === 'signals' ? { signalIds: [id] } : {}),
          ...(type === 'transitions'
            ? {
                beforeSourceId: old?.from,
                afterSourceId: next?.from,
                beforeTargetId: old?.to,
                afterTargetId: next?.to,
              }
            : {}),
        }),
      )
    }
  }

  a.stateOrder = order(a.states, b.states, 0)
  b.stateOrder = order(b.states, a.states, 0)
  a.signalOrder = order(a.signals, b.signals, 1)
  b.signalOrder = order(b.signals, a.signals, 1)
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
    const signalIds = []
    for (const signal of shared) {
      const x = describedOutput(old, a.signals.get(signal.id))
      const y = describedOutput(state, signal)
      if (x !== y) fields.push({ label: signal.name, before: x, after: y })
      const key = 'value:' + signal.id
      const before = formatting(old.rich?.[key]) ?? null
      const after = formatting(state.rich?.[key]) ?? null
      if (before !== after || x !== y) signalIds.push(signal.id)
      if (before !== after) fields.push({ label: signal.name + ' formatting', before, after })
    }
    if (fields.length)
      changes.push(
        difference('output', state.id, {
          section: 'Output value',
          title: stateName(state),
          kind: 'changed',
          fields,
          signalIds,
        }),
      )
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
    (g, ctx, other, extra) => ({
      'Group name': g.name,
      'Name formatting': formatting(g.rich?.name),
      Members: ctx.refs(g.ids),
      Border: extra(borders[g.border ?? 'dashed'], 'Dashed'),
      'Border color': extra(g.borderColor ? color(g.borderColor) : 'Default', 'Default'),
      Fill: extra(g.fill === 'none' ? 'None' : g.fill ? color(g.fill) : 'Default', 'Default'),
    }),
  )
  // Preserve the complete document comparison, including disabled guards,
  // and enrich it with computed changes that have no persisted field.
  const behavior = behaviorChanges(a, b)
  const rows = new Map(changes.map((row) => [row.key, row]))
  for (const semantic of behavior) {
    const row = rows.get(semantic.key)
    if (!row) {
      changes.push(semantic)
      continue
    }
    const { fields, title, section, signalIds, ...metadata } = semantic
    Object.assign(row, metadata)
    for (const item of fields) {
      if (['sources', 'priority', 'reset', 'active'].includes(item.key) && semantic.type !== 'output')
        row.fields.push(item)
    }
  }
  return { all: changes, behavior }
}

export function diffProjects(before, after) {
  return compareVersions(before, after).all
}
