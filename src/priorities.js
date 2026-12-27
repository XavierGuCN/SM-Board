import { conditionSummary } from './conditionText.js'
import { includesSource, sourceSet } from './conditionSources.js'

// Older projects stored a single on/off switch. Preserve their display on import.
export function priorityMode(doc) {
  return doc.priorityMode ?? (doc.showPriorities === false ? 'off' : 'always')
}

// Transition order is persisted in the project. All global sources share
// one list, while each ordinary state has its own list.
export function transitionPriorities(doc) {
  const boxes = new Map(doc.texts?.filter((t) => t.role !== 'note').map((t) => [t.id, t]))
  const groups = new Map()
  const result = new Map()
  for (const edge of doc.transitions) {
    const box = boxes.get(edge.from)
    const key = box ? null : edge.from
    if (!groups.has(key)) groups.set(key, [])
    const siblings = groups.get(key)
    const rank = siblings.push(edge)
    result.set(edge.id, { box, siblings, rank, label: (box ? 'G' : 'P') + rank })
  }
  return result
}

// The register evaluates global conditions before applying any local result.
// A destination included among its own sources still holds the state
// even if a local condition would otherwise advance it.
export function orderedRules(doc) {
  const priorities = transitionPriorities(doc)
  const global = []
  const local = []
  for (const edge of doc.transitions) {
    const { label: priority, box } = priorities.get(edge.id)
    if (box) global.push({ edge, box, priority, sourceIds: sourceSet(doc, box, edge.to) })
    else local.push({ edge, priority })
  }
  return global.concat(local)
}

export function rulesForState(rules, id) {
  return rules.filter(({ edge, box, sourceIds }) => (box ? includesSource(sourceIds, id) : edge.from === id))
}

// Reorder just the slots in this priority list so unrelated edges keep
// their order, even when global and ordinary transitions are interleaved.
export function movePriority(doc, { siblings, rank }, nextRank) {
  if (rank === nextRank) return doc
  const ordered = siblings.slice()
  const [moved] = ordered.splice(rank - 1, 1)
  ordered.splice(nextRank - 1, 0, moved)
  const members = new Set(siblings)
  let i = 0
  return { ...doc, transitions: doc.transitions.map((edge) => (members.has(edge) ? ordered[i++] : edge)) }
}

// A global edge can be an alternative for one source and the only exit for
// another. Count branches per state, keeping the shared G order independent
// from each state's local priority list.
export function canvasPriorities(doc) {
  const mode = priorityMode(doc)
  const labels = new Map()
  const globals = new Map()
  if (mode === 'off') return { labels, globals }

  const states = new Map(doc.states.map((s) => [s.id, s.code]))
  const local = new Map()
  for (const rule of orderedRules(doc)) {
    const { edge, box, priority, sourceIds } = rule
    if (mode === 'always') labels.set(edge.id, priority)
    if (!box) {
      if (!local.has(edge.from)) local.set(edge.from, [])
      local.get(edge.from).push(rule)
      continue
    }
    const condition = conditionSummary(edge, box)
    const badge = { id: edge.id, boxId: box.id, label: priority, condition, target: states.get(edge.to) }
    for (const id of sourceIds ?? states.keys()) {
      if (!states.has(id)) continue
      if (!globals.has(id)) globals.set(id, [])
      globals.get(id).push(id === edge.to ? { ...badge, hold: true } : badge)
    }
  }
  if (mode === 'auto') {
    for (const id of states.keys()) {
      const outgoing = local.get(id) ?? []
      const rules = globals.get(id) ?? []
      if (outgoing.length + rules.length < 2) continue
      for (const { edge, priority } of outgoing) labels.set(edge.id, priority)
      for (const rule of rules) labels.set(rule.id, rule.label)
    }
  }
  return { labels, globals }
}
