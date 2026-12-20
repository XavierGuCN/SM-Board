export const followingLabel = 'From all following states'

// A condition can have several targets. Each edge uses the states after its
// own target. The inspector and canvas highlight their union, which starts
// immediately after the earliest target. Only the rule is persisted.
export function sourceSet(doc, box, targetId) {
  if (box.sourceMode !== 'following') {
    // null is the legacy scope that includes all current and future states.
    return box.sourceIds === undefined ? null : new Set(box.sourceIds)
  }
  const targets =
    targetId === undefined
      ? new Set(doc.transitions.filter((edge) => edge.from === box.id).map((edge) => edge.to))
      : new Set([targetId])
  const index = doc.states.findIndex((state) => targets.has(state.id))
  return new Set(index < 0 ? [] : doc.states.slice(index + 1).map((state) => state.id))
}

export function includesSource(sources, id) {
  return sources === null || sources.has(id)
}

function changeScope(doc, box, scope) {
  const updated = { ...box }
  delete updated.sourceIds
  delete updated.sourceMode
  return { ...doc, texts: doc.texts.map((t) => (t.id === box.id ? { ...updated, ...scope } : t)) }
}

export function setFollowing(doc, box, enabled) {
  return changeScope(doc, box, enabled ? { sourceMode: 'following' } : { sourceIds: [...sourceSet(doc, box)] })
}

export function setSources(doc, box, ids) {
  if (ids === undefined) return changeScope(doc, box, {})
  const selected = new Set(ids)
  return changeScope(doc, box, { sourceIds: doc.states.filter((s) => selected.has(s.id)).map((s) => s.id) })
}

export function updateSources(doc, box, ids, include) {
  const selected = sourceSet(doc, box) ?? new Set(doc.states.map((s) => s.id))
  for (const id of ids) {
    if (include) selected.add(id)
    else selected.delete(id)
  }
  return setSources(doc, box, selected)
}

// A manually selected suffix can use the same short caption, but it stays
// fixed by ID unless the user explicitly enables the dynamic rule.
export function sourceLabel(states, box, transitions) {
  if (box.sourceMode === 'following') return followingLabel
  if (box.sourceIds === undefined) return 'From all states'
  if (!box.sourceIds.length) return 'From no states'
  const ids = new Set(box.sourceIds)
  if (ids.size === states.length) return 'From all states'

  const targets = new Set(transitions.filter((t) => t.from === box.id).map((t) => t.to))
  if (targets.size === 1) {
    const target = states.findIndex((s) => targets.has(s.id))
    if (
      target >= 0 &&
      states.length - target - 1 === ids.size &&
      states.slice(target + 1).every((s) => ids.has(s.id))
    )
      return followingLabel
  }

  // Legacy numeric IDs and S-numbers each have their own number line.
  // Keep arbitrary custom codes in state-list order.
  const ordered = states
    .filter((s) => ids.has(s.id))
    .map(({ code }) => {
      const match = /^([a-zA-Z_]*)(\d+)$/.exec(code)
      return { code, prefix: match?.[1], value: match && BigInt(match[2]) }
    })
  if (ordered.every((s) => s.prefix === '' || /^S$/i.test(s.prefix))) {
    ordered.sort((a, b) => a.prefix.localeCompare(b.prefix) || Number(a.value - b.value))
  }
  const parts = []
  let last
  let first
  for (const state of ordered) {
    const { code, prefix, value } = state
    if (value !== null && prefix === last?.prefix && value === last.value + 1n)
      parts[parts.length - 1] = first + '~' + code
    else {
      first = code
      parts.push(code)
    }
    last = state
  }
  return 'From ' + parts.join('、')
}
