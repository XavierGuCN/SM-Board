import { semanticRules, normalizeCondition } from './fsmSemantics.js'
import { fingerprint } from './lintFingerprint.js'
import { resolveEncoding } from './stateEncoding.js'
import { predicate, sameTestSafe } from './fsmPredicates.js'
import { priorityGraph } from './fsmLintPriority.js'
import { checkGraph, checkStructure, target } from './fsmLintGraph.js'
import { checkInterface, checkField } from './fsmLintRtl.js'

const errors = new Set(['ST01', 'ST02', 'ST03', 'ST04', 'RT01', 'EN01', 'EN02', 'EN03'])
const info = new Set(['AL01', 'PR03', 'GL03', 'GL05'])
const rank = { error: 0, warning: 1, info: 2 }

function checkEncoding(doc, add) {
  const { mode, issues } = resolveEncoding(doc)
  const states = new Map(doc.states.map((s) => [s.id, s]))
  for (const { rule, message, ids } of issues) {
    const values = ids.map((id) =>
      mode === 'custom' ? doc.encoding.customByStateId?.[id] : states.get(id).code,
    )
    if (rule === 'EN02' && mode !== 'custom' && new Set(values).size === 1) continue // ST02
    add(
      rule,
      ids.length ? ids.map((id) => target('encoding', id)) : [target('encoding', '')],
      message,
      ids.map((id) => states.get(id).code).join(', '),
      [mode, mode === 'custom' ? doc.encoding.width : null, values],
    )
  }
}

function checkFollowing(doc, rows, before, add) {
  if (!before || !rows.some((r) => r.box?.sourceMode === 'following')) return
  const currentIds = new Set(doc.states.map((s) => s.id))
  const old = new Map(semanticRules(before).map((r) => [r.edge.id, r]))
  const codes = new Map([...before.states, ...doc.states].map((s) => [s.id, s.code]))
  for (const row of rows) {
    if (row.box?.sourceMode !== 'following') continue
    const prior = old.get(row.edge.id)
    if (prior?.box?.sourceMode !== 'following' || prior.box.id !== row.box.id) continue
    const added = row.sources.filter((id) => !prior.sourceIds.has(id))
    const removed = [...prior.sourceIds].filter((id) => !row.sourceIds.has(id))
    if (!added.length && !removed.length) continue
    const description = []
    if (added.length) description.push('Added ' + added.map((id) => codes.get(id)).join(', '))
    if (removed.length) description.push('Removed ' + removed.map((id) => codes.get(id)).join(', '))
    const current = [...added, ...removed.filter((id) => currentIds.has(id))]
    add(
      'GL05',
      [...row.targets, ...current.map((id) => target('state', id))],
      row.priority + ' following sources changed',
      description.join(' · '),
      [row.digest, added, removed],
    )
  }
}

function prepareRules(doc, valid, widths, add, limited) {
  const rows = semanticRules(doc).filter((r) => valid.has(r.edge.id))
  const ids = doc.states.map((s) => s.id)
  const positions = new Map(ids.map((id, i) => [id, i]))
  const fields = new Map()
  const expressions = new Map()
  const signalIds = new Map(doc.signals.map((s) => [s.name, s.id]))
  const allKey = fingerprint([...ids].sort())
  for (const [index, row] of rows.entries()) {
    const { edge, box, sourceIds, priority } = row
    row.index = index
    row.sources = box
      ? sourceIds
        ? [...sourceIds].filter((id) => positions.has(id)).sort((a, b) => positions.get(a) - positions.get(b))
        : ids
      : [edge.from]
    row.targets = [target('edge', edge.id)]
    if (box) row.targets.push(target('text', box.id))
    const terms = row.terms.map(normalizeCondition)
    row.key = JSON.stringify(terms)
    row.duplicateKey = JSON.stringify([edge.to, terms])
    const scope = row.sources.length === ids.length ? allKey : [...row.sources].sort()
    const references = new Set(terms.flatMap((term) => term.split(' ')).filter((name) => widths.has(name)))
    row.digest = fingerprint([
      edge.id,
      edge.from,
      edge.to,
      priority,
      terms,
      scope,
      box?.sourceMode,
      [...references].map((name) => [name, signalIds.get(name), widths.get(name)]),
      row.reset,
    ])
    if (!row.sources.length)
      add(
        'GL01',
        row.targets,
        'No source states · inactive',
        priority + ' does not apply to any state.',
        row.digest,
      )
    if (row.unconfirmed)
      add(
        'RT06',
        row.targets,
        'Confirm One Clock',
        'This empty condition is treated as an unconditional transition.',
        row.digest,
      )
    for (const field of row.fields) {
      const key = field.kind + '/' + field.id
      if (!fields.has(key)) fields.set(key, { field, uses: [] })
      fields.get(key).uses.push(row)
    }
  }

  // A shared global expression is checked once even with several targets.
  for (const { field, uses } of fields.values()) {
    const targets =
      field.kind === 'text' ? [target('text', field.id), ...uses.map((row) => row.targets[0])] : uses[0].targets
    const status = checkField(
      field,
      widths,
      add,
      targets,
      uses.map((row) => row.digest),
    )
    if (status) for (const row of uses) row[status] = true
  }
  for (const row of rows) {
    if (row.reset || !row.sources.length || row.invalid || row.unknown) continue
    if (!expressions.has(row.key)) expressions.set(row.key, predicate(row.terms, widths))
    row.predicate = expressions.get(row.key)
    if (row.predicate === false)
      add(
        'PR04',
        row.targets,
        row.priority + ' cannot match',
        'Contradictory or always false · ' + row.terms.join(' && '),
        row.digest,
      )
    if (row.predicate === null) {
      row.repeatable = sameTestSafe(row.terms)
      limited.add(row)
    }
    // A global expression and a secondary guard are joined by AND.
    // Flatten that boundary only for the supported conjunction grammar.
    if (row.predicate && row.terms.length > 1) {
      const terms = [row.terms.map(normalizeCondition).join(' && ')]
      row.key = JSON.stringify(terms)
      row.duplicateKey = JSON.stringify([row.edge.to, terms])
    }
  }
  return rows
}

function sortFindings(doc, rows, issues) {
  const positions = new Map(doc.states.map((s, i) => [s.id, i]))
  const order = new Map()
  for (const row of rows) {
    const i = positions.get(row.box ? (row.sources[0] ?? row.edge.to) : row.edge.from) ?? Infinity
    const priority = (row.box ? 0 : rows.length) + Number(row.priority.slice(1))
    order.set('edge/' + row.edge.id, [i, priority])
    if (row.box && !order.has('text/' + row.box.id)) order.set('text/' + row.box.id, [i, priority])
  }
  function location(issue) {
    const { kind, id } = issue.targets[0]
    return order.get(kind + '/' + id) ?? [positions.get(id) ?? Infinity, 0]
  }
  issues.sort((a, b) => {
    const [i, p] = location(a)
    const [j, q] = location(b)
    return rank[a.severity] - rank[b.severity] || i - j || p - q || a.rule.localeCompare(b.rule)
  })
}

// Analyze an immutable committed design. The optional reference snapshot
// must be from the preceding edit of this same design, never another file.
export function analyzeFsm(input, previousDoc) {
  const issues = []
  const seen = new Set()
  const targetKeys = new WeakMap()
  function add(rule, targets, message, detail, dependencies, extra = {}) {
    const severity = errors.has(rule) ? 'error' : info.has(rule) ? 'info' : 'warning'
    const unique = new Map()
    for (const t of targets) {
      if (!targetKeys.has(t)) targetKeys.set(t, JSON.stringify([t.kind, t.id, t.signalId]))
      unique.set(targetKeys.get(t), t)
    }
    const digest = fingerprint([rule, [...unique.keys()].sort(), dependencies])
    if (seen.has(digest)) return
    seen.add(digest)
    issues.push({
      rule,
      severity,
      message,
      detail,
      targets: [...unique.values()],
      fingerprint: digest,
      ...extra,
    })
  }
  const { doc, valid } = checkStructure(input, add)
  checkEncoding(doc, add)
  const widths = checkInterface(doc, add)
  const limited = new Set()
  const rows = prepareRules(doc, valid, widths, add, limited)
  checkFollowing(doc, rows, previousDoc, add)
  const graph = priorityGraph(doc, rows, widths, add, limited)
  checkGraph(doc, graph, add, fingerprint([doc.initial, rows.map((r) => r.digest)]))
  if (limited.size) {
    const skipped = [...limited]
    add(
      'AL01',
      skipped.flatMap((row) => row.targets),
      'Analysis limited',
      'The checker reached its proof limit or encountered unsupported expressions or unknown types. Unproved paths remain possible.',
      skipped.map((row) => row.digest),
    )
  }
  sortFindings(doc, rows, issues)
  return issues
}
