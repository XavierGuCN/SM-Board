export const sourceRules = { all: 'From all states', following: 'From all following states' }

// An explicit list stays manual even when it happens to include every state.
// Older projects already use an absent list for all current and future states.
export function sourceRule(box) {
  if (box.sourceMode === 'following') return 'following'
  return box.sourceIds === undefined ? 'all' : null
}

// An anchor is the inclusive start of the rule. In free mode each edge
// starts at its own destination. The inspector shows the union of the edges.
function boundaries(box, transitions, targetId) {
  const start = box.anchor?.id ?? targetId
  if (start !== undefined) return new Set([start])
  return new Set(transitions.filter((edge) => edge.from === box.id).map((edge) => edge.to))
}

export function sourceSet(doc, box, targetId) {
  const rule = sourceRule(box)
  if (rule === 'all') return null
  if (!rule) return new Set(box.sourceIds)
  const starts = boundaries(box, doc.transitions, targetId)
  const index = doc.states.findIndex((state) => starts.has(state.id))
  return new Set(index < 0 ? [] : doc.states.slice(index).map((state) => state.id))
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

export function toggleSourceRule(doc, box, rule) {
  const active = sourceRule(box)
  if (active) {
    if (active !== rule) return doc
    // Unchecking freezes the current membership, including any newly added states.
    const selected = sourceSet(doc, box)
    return changeScope(doc, box, { sourceIds: selected ? [...selected] : doc.states.map((s) => s.id) })
  }
  return changeScope(doc, box, rule === 'following' ? { sourceMode: 'following' } : {})
}

export function updateSources(doc, box, ids, include) {
  if (sourceRule(box)) return doc
  const selected = new Set(box.sourceIds)
  for (const id of ids) {
    if (include) selected.add(id)
    else selected.delete(id)
  }
  return changeScope(doc, box, { sourceIds: doc.states.filter((s) => selected.has(s.id)).map((s) => s.id) })
}

// A manually selected suffix can use the same short caption, but it stays
// fixed by ID unless the user explicitly enables the dynamic rule.
export function sourceLabel(states, box, transitions) {
  const rule = sourceRule(box)
  if (rule) return sourceRules[rule]
  if (!box.sourceIds.length) return 'From no states'
  const ids = new Set(box.sourceIds)
  if (ids.size === states.length) return sourceRules.all

  const starts = boundaries(box, transitions)
  if (starts.size === 1) {
    const start = states.findIndex((s) => starts.has(s.id))
    if (start >= 0 && states.length - start === ids.size && states.slice(start).every((s) => ids.has(s.id)))
      return sourceRules.following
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
