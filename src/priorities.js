import { conditionSummary } from './conditionText.js'
import { sourceSet } from './conditionSources.js'

// Older projects stored a single on/off switch. Preserve their display on import.
export function priorityMode(doc) {
  return doc.priorityMode ?? (doc.showPriorities === false ? 'off' : 'always')
}

// Transition order is persisted in the project. All global sources share
// one list, while each ordinary state has its own list.
export function transitionPriorities(doc) {
  const globals = new Set(doc.texts?.filter((t) => t.role !== 'note').map((t) => t.id))
  const groups = new Map()
  const result = new Map()
  for (const edge of doc.transitions) {
    const global = globals.has(edge.from)
    const key = global ? null : edge.from
    if (!groups.has(key)) groups.set(key, [])
    const siblings = groups.get(key)
    const rank = siblings.push(edge)
    result.set(edge.id, { siblings, rank, label: (global ? 'G' : 'P') + rank })
  }
  return result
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

  const priorities = transitionPriorities(doc)
  const boxes = new Map(doc.texts?.filter((t) => t.role !== 'note').map((t) => [t.id, t]))
  const states = new Map(doc.states.map((s) => [s.id, s.code]))
  const local = new Map()
  for (const edge of doc.transitions) {
    const box = boxes.get(edge.from)
    const priority = priorities.get(edge.id)
    if (mode === 'always') labels.set(edge.id, priority.label)
    if (!box) {
      local.set(edge.from, priority.siblings)
      continue
    }
    const sources = sourceSet(doc, box, edge.to) ?? states.keys()
    const condition = conditionSummary(edge, box)
    const rule = { id: edge.id, boxId: box.id, label: priority.label, condition, target: states.get(edge.to) }
    for (const id of sources) {
      if (id === edge.to || !states.has(id)) continue
      if (!globals.has(id)) globals.set(id, [])
      globals.get(id).push(rule)
    }
  }
  if (mode === 'auto') {
    for (const id of states.keys()) {
      const outgoing = local.get(id) ?? []
      const rules = globals.get(id) ?? []
      if (outgoing.length + rules.length < 2) continue
      for (const edge of outgoing) labels.set(edge.id, priorities.get(edge.id).label)
      for (const rule of rules) labels.set(rule.id, rule.label)
    }
  }
  return { labels, globals }
}
