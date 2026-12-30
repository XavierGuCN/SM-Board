import { editableLabel } from './conditionText.js'
import { initialOutput, setOutputValue } from './outputBehavior.js'
import { richText, validateRich } from './richData.js'

const tables = { state: 'states', edge: 'transitions', text: 'texts', group: 'groups', signal: 'signals' }

// Pointer capture retargets dblclick to the canvas. Remember the actual
// field under the pointer, including which signal a repeated row belongs to.
export function fieldAt(hit, element) {
  const field = element.closest('[data-field]')?.dataset.field
  const signal = element.closest('[data-signal]')?.dataset.signal
  if (hit.group) return field === 'name' ? { kind: 'group', id: hit.group.id, field } : null
  if (hit.edge) return { kind: 'edge', id: hit.edge.id, field: 'label' }
  if (hit.kind === 'text') return { kind: 'text', id: hit.node, field: 'text' }
  if (signal && field === 'name') return { kind: 'signal', id: signal, state: hit.node, field }
  if (signal) return { kind: 'state', id: hit.node, field: 'value:' + signal }
  return { kind: 'state', id: hit.node, field: field === 'code' ? field : 'name' }
}

export function describeField(doc, target) {
  const { kind, id, field } = target
  const item = doc[tables[kind]].find((row) => row.id === id)
  const comment = field === 'note'
  const advanced = comment || item.role === 'note'
  const single = field === 'name' || field === 'code'
  const signal = field.startsWith('value:') ? field.slice(6) : null
  // Compare edits to the blank display value so closing an untouched
  // whitespace-only condition leaves the original project unchanged.
  const blankLabel = field === 'label' && !item.label?.trim()
  const value = blankLabel
    ? editableLabel(item).trim()
    : signal
      ? (item.values[signal] ?? initialOutput(doc.signals.find((s) => s.id === signal)))
      : (item[field] ?? '')
  const rich = blankLabel ? undefined : item.rich?.[field]
  const title = comment
    ? kind === 'edge'
      ? 'Transition note'
      : 'State note'
    : field === 'text'
      ? advanced
        ? 'Text content'
        : 'Global condition'
      : field === 'label'
        ? 'Transition condition'
        : field === 'code'
          ? 'State ID'
          : signal
            ? 'Output value'
            : kind === 'group'
              ? 'Group name'
              : kind === 'signal'
                ? 'Signal name'
                : 'State name'
  const limit = advanced ? 32768 : !single ? 4096 : field === 'code' ? 64 : kind === 'group' ? 80 : 256
  const baseSize = comment
    ? 14
    : advanced
      ? (item.fontSize ?? 16)
      : field === 'code'
        ? 15.5
        : kind === 'signal'
          ? 13.5
          : signal || kind === 'edge'
            ? 13
            : kind === 'state'
              ? 16
              : 14
  return {
    ...target,
    table: tables[kind],
    item,
    comment,
    advanced,
    single,
    signal,
    value,
    rich,
    title,
    limit,
    baseSize,
  }
}

function checkField(doc, info, value) {
  const { single, field, id, title, limit, table } = info
  if (value.length > limit) throw Error(title + ' can have up to ' + limit + ' characters.')
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) throw Error('Remove invalid control characters.')
  if (!single) return
  if (!value || /[\t\r\n\u2028\u2029]/.test(value)) throw Error('Enter a single line of text.')
  if (doc[table].some((item) => item.id !== id && item[field] === value))
    throw Error('This ' + title.toLowerCase() + ' is already in use.')
}

function formatField(item, field, value, format) {
  const rich = { ...item.rich }
  if (format) rich[field] = format
  else delete rich[field]
  const next = field.startsWith('value:')
    ? setOutputValue(item, field.slice(6), value)
    : { ...item, [field]: value }
  if (field === 'label') delete next.oneClockConfirmed
  if (Object.keys(rich).length) next.rich = rich
  else delete next.rich
  return next
}

export function plainDocument(value) {
  return {
    type: 'doc',
    content: value
      .split(/\r\n?|\n/)
      .map((text) => (text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' })),
  }
}

// Keep strings authoritative for hardware expressions, search, CSV and older
// projects. Only store a parallel document if there is formatting to retain.
export function hasStyles(doc) {
  return doc.content.some(
    (p) =>
      p.type !== 'paragraph' ||
      p.attrs?.indent ||
      p.attrs?.textAlign ||
      p.content?.some((leaf) => leaf.marks?.length),
  )
}

export function applyInlineEdit(doc, info, content, { preview = false } = {}) {
  const { item, table, field, single } = info
  if (field === 'code') throw Error('Use the state number input to change this ID.')
  const data = validateRich(content)
  let value = richText(data)
  if (single && !preview && value !== value.trim()) {
    const runs = data.content[0].content || []
    for (const run of runs) {
      if (!run.text) break
      run.text = run.text.trimStart()
      if (run.text) break
    }
    for (let i = runs.length - 1; i >= 0 && runs[i].text; i--) {
      runs[i].text = runs[i].text.trimEnd()
      if (runs[i].text) break
    }
    data.content[0].content = runs.filter((run) => run.text !== '')
    value = value.trim()
  }
  if (info.comment && !value.trim()) value = ''
  // Temporary empty or duplicate names are valid while replacing a selection.
  if (!preview || value.length > info.limit) checkField(doc, info, value)
  const rich = value && hasStyles(data) ? data : undefined
  if (value === info.value && JSON.stringify(rich) === JSON.stringify(info.rich)) return doc
  const update = (row, key) => {
    const changed = formatField(row, key, value, rich)
    if (table === 'states' && key === 'name' && value !== row.name) changed.autoName = false
    return changed
  }
  const next = { ...doc, [table]: doc[table].map((row) => (row.id === item.id ? update(row, field) : row)) }
  if (table === 'states' && field === 'note') {
    next.texts = doc.texts.map((t) => (t.noteFor === item.id ? update(t, 'text') : t))
  }
  if (table === 'texts' && item.noteFor) {
    next.states = doc.states.map((s) => (s.id === item.noteFor ? update(s, 'note') : s))
  }
  return next
}

export function inlineTarget(root, info) {
  const { kind, id, state, field, signal } = info
  const attr = (key, id) => '[data-' + key + '="' + CSS.escape(id) + '"]'
  const scope = root.querySelector(kind === 'signal' ? attr('state', state) : attr(kind, id))
  if (!scope) return {}
  const row = kind === 'signal' || signal ? scope.querySelector(attr('signal', signal || id)) : scope
  const text = row?.querySelector(attr('field', signal ? 'value' : field))
  const chip = signal && row?.querySelector('.output-chip')
  return { scope, text, chip }
}
