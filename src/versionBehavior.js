import { describedOutput, isCounter } from './outputBehavior.js'
import { normalizeCondition, semanticRules } from './fsmSemantics.js'
import { formatCode, resolveEncoding } from './stateEncoding.js'

// Keep identity independent of labels. Two objects with the same name (or
// identical IDs in different namespaces) can be on opposite sides of a diff.
export function difference(type, id, row, category = 'document') {
  return {
    key: JSON.stringify([type, id]),
    type,
    id,
    category,
    beforeId: row.kind === 'added' ? null : id,
    afterId: row.kind === 'removed' ? null : id,
    ...row,
  }
}

function rules(ctx) {
  const edges = new Map()
  const globals = new Map()
  const all = new Set(ctx.states.keys())
  for (const row of semanticRules(ctx.doc)) {
    const { edge, box } = row
    row.sources = box ? (row.sourceIds ?? all) : new Set([edge.from])
    row.active = !!row.target && row.sources.size > 0
    if (row.active && box) {
      if (!globals.has(box.id)) globals.set(box.id, { fields: row.fields, edgeIds: [] })
      globals.get(box.id).edgeIds.push(edge.id)
    }
    edges.set(edge.id, row)
  }
  return { edges, globals }
}

// For each source, compare just the permutation of surviving, enabled rules.
// An inversion marks both participants (even the stationary middle item of
// a reversed list). Insertions and renumbering alone produce no inversions.
function reordered(a, b, states) {
  const result = new Map()
  const rank = new Map()
  for (const [id, x] of a) {
    const y = b.get(id)
    if (x.active && y?.active && !x.reset && !y.reset && !!x.box === !!y.box) rank.set(id, rank.size)
  }
  const next = [...b.keys()].filter((id) => rank.has(id))
  // Most comparisons never touch priority. Avoid the state × rule scan.
  if (next.every((id, i) => rank.get(id) === i)) return result
  for (const state of states) {
    const order = next.filter((id) => a.get(id).sources.has(state) && b.get(id).sources.has(state))
    let max, min
    const moved = new Map()
    for (let i = 0; i < order.length; i++) {
      const left = order[i],
        right = order[order.length - 1 - i]
      if (max !== undefined && rank.get(left) < rank.get(max)) moved.set(left, max)
      else max = left
      if (min !== undefined && rank.get(right) > rank.get(min)) moved.set(right, min)
      else min = right
    }
    for (const [id, witness] of moved) {
      if (!result.has(id)) result.set(id, { witness, sources: [] })
      result.get(id).sources.push(state)
    }
  }
  return result
}

const field = (key, label, before, after, detail) => ({
  key,
  label,
  before: before == null ? null : String(before),
  after: after == null ? null : String(after),
  detail,
})
const codes = (ctx, ids) => ids.map((id) => ctx.states.get(id)?.code ?? id).join(', ')
const ids = (a, b) => new Set([...b.keys(), ...a.keys()])
const operand = (row, kind) => row?.fields.find((f) => f.kind === kind)?.value ?? ''
function condition(fields, x, y, kind, label) {
  const before = operand(x, kind)
  const after = operand(y, kind)
  if (normalizeCondition(before) !== normalizeCondition(after))
    fields.push(field('condition', label, before, after, 'Condition rewritten · review'))
}

export function behaviorChanges(a, b) {
  const result = []
  function add(type, id, section, title, fields, meta = {}) {
    if (fields.length)
      result.push(difference(type, id, { section, title, kind: 'changed', fields, ...meta }, 'behavior'))
  }
  const ref = (ctx, id) => ctx.ref(id).text
  function relation(key, label, from, to) {
    const x = from ? ref(a, from) : null,
      y = to ? ref(b, to) : null
    const ambiguous = x === y && from && to
    return field(key, label, ambiguous ? x + ' · ' + from : x, ambiguous ? y + ' · ' + to : y)
  }
  if (a.doc.initial !== b.doc.initial)
    add(
      'project',
      'settings',
      'Project',
      'Project settings',
      [relation('initial', 'Initial state', a.doc.initial, b.doc.initial)],
      { beforeStateId: a.doc.initial, afterStateId: b.doc.initial },
    )

  const ca = resolveEncoding(a.doc),
    cb = resolveEncoding(b.doc)
  if (ca.width !== cb.width)
    add('encoding', null, 'Encoding', 'State register', [field('width', 'Bit width', ca.width, cb.width)])
  const common = [...b.signals.keys()].filter((id) => a.signals.has(id))
  for (const id of ids(a.states, b.states)) {
    const x = a.states.get(id),
      y = b.states.get(id)
    const title = ref(y ? b : a, id)
    if (!x || !y) {
      add('state', id, 'State', title, [field('state', 'State', x ? title : null, y ? title : null)], {
        kind: x ? 'removed' : 'added',
      })
      continue
    }
    const vx = ca.values.get(id),
      vy = cb.values.get(id)
    if (vx !== vy)
      add('encoding', id, 'Encoding', title, [
        field('value', 'Code', formatCode(vx, ca.width), formatCode(vy, cb.width)),
      ])
    const fields = [],
      signalIds = []
    for (const key of common) {
      const signal = b.signals.get(key)
      const before = describedOutput(x, a.signals.get(key)),
        after = describedOutput(y, signal)
      if (before !== after) {
        signalIds.push(key)
        fields.push(field(key, signal.name, before, after))
      }
    }
    add('output', id, 'Output value', title, fields, { signalIds })
  }
  for (const id of ids(a.signals, b.signals)) {
    const x = a.signals.get(id),
      y = b.signals.get(id)
    const fields = []
    if (x?.name !== y?.name) fields.push(field('name', 'Signal name', x?.name ?? null, y?.name ?? null))
    if (x?.width !== y?.width) fields.push(field('width', 'Bit width', x?.width ?? null, y?.width ?? null))
    if (x && y) {
      const type = (s) => (isCounter(s) ? 'FSM Counter' : 'FSM Output')
      if (type(x) !== type(y)) fields.push(field('kind', 'Signal type', type(x), type(y)))
      if (x.defaultValue !== y.defaultValue)
        fields.push(field('defaultValue', 'Reset value', x.defaultValue, y.defaultValue))
      if (normalizeCondition(x.resetCondition || '') !== normalizeCondition(y.resetCondition || ''))
        fields.push(field('resetCondition', 'Reset condition', x.resetCondition, y.resetCondition))
    }
    add('signal', id, 'Output signal', (y ?? x).name, fields, {
      kind: !x ? 'added' : !y ? 'removed' : 'changed',
      signalIds: [id],
    })
  }

  const old = rules(a),
    next = rules(b)
  // A shared global expression is one change even if it has many targets.
  for (const id of ids(old.globals, next.globals)) {
    const x = old.globals.get(id),
      y = next.globals.get(id)
    const fields = []
    if (x && y) condition(fields, x, y, 'text', 'Global condition')
    else
      fields.push(
        field(
          'active',
          'Global condition',
          x ? operand(x, 'text') || 'One Clock' : null,
          y ? operand(y, 'text') || 'One Clock' : null,
          x ? 'Disabled' : 'Enabled',
        ),
      )
    add('text', id, 'Global condition', ref(y ? b : a, id), fields, {
      beforeEdgeIds: x?.edgeIds,
      afterEdgeIds: y?.edgeIds,
      kind: !a.texts.has(id) ? 'added' : !b.texts.has(id) ? 'removed' : 'changed',
    })
  }
  const moved = reordered(old.edges, next.edges, b.states.keys())
  for (const id of ids(old.edges, next.edges)) {
    const x = old.edges.get(id),
      y = next.edges.get(id)
    if (!x?.active && !y?.active) continue
    const row = y ?? x,
      ctx = y ? b : a
    const title = row.priority + ' · ' + ref(ctx, row.edge.from) + ' → ' + ref(ctx, row.edge.to)
    const meta = {
      kind: !x ? 'added' : !y ? 'removed' : 'changed',
      beforeSourceId: x?.edge.from,
      afterSourceId: y?.edge.from,
      beforeTargetId: x?.edge.to,
      afterTargetId: y?.edge.to,
      beforeBoxId: x?.box?.id,
      afterBoxId: y?.box?.id,
    }
    const fields = []
    if (x?.edge.from !== y?.edge.from) fields.push(relation('from', 'From', x?.edge.from, y?.edge.from))
    if (x?.edge.to !== y?.edge.to) fields.push(relation('to', 'To', x?.edge.to, y?.edge.to))
    if (x?.box || y?.box) {
      const before = x?.sources ?? new Set(),
        after = y?.sources ?? new Set()
      const removed = [...before].filter((key) => !after.has(key)),
        added = [...after].filter((key) => !before.has(key))
      if (added.length || removed.length) {
        meta.addedSources = added
        meta.removedSources = removed
        const detail = [
          removed.length && 'Removed ' + codes(a, removed),
          added.length && 'Added ' + codes(b, added),
        ]
          .filter(Boolean)
          .join(' · ')
        fields.push(field('sources', 'Effective sources', before.size, after.size, detail))
      }
    }
    if (x && y && x.active !== y.active)
      fields.push(
        field('active', 'Rule', x.active ? 'Enabled' : 'Disabled', y.active ? 'Enabled' : 'Disabled'),
      )
    if (x && y && x.reset !== y.reset)
      fields.push(
        field('reset', 'Reset branch', x.reset ? 'Merged' : 'Separate', y.reset ? 'Merged' : 'Separate'),
      )
    const affected = moved.get(id)
    if (affected) {
      meta.affectedSources = affected.sources
      // A middle branch can keep its printed rank but trade precedence
      // with another rule. Give a concrete pair instead of “P2 → P2”.
      const rank = (entry, other) => (entry.rank < other.rank ? 'Before ' : 'After ') + other.label
      const same = x.priority === y.priority
      const from = same ? rank(a.priorities.get(id), a.priorities.get(affected.witness)) : x.priority
      const to = same ? rank(b.priorities.get(id), b.priorities.get(affected.witness)) : y.priority
      fields.push(field('priority', 'Relative priority', from, to, 'Affected ' + codes(b, affected.sources)))
    }
    if (x && y) condition(fields, x, y, 'edge', row.box ? 'Additional condition' : 'Condition')
    else if (!row.box || operand(row, 'edge')) {
      const value = operand(row, 'edge') || 'One Clock'
      fields.push(
        field(
          'condition',
          row.box ? 'Additional condition' : 'Condition',
          x ? value : null,
          y ? value : null,
        ),
      )
    }
    add('edge', id, 'Transition', title, fields, meta)
  }
  return result
}
