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
