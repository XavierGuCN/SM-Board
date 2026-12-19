// A missing list is the original all-states rule, including future states.
// An explicit list (even an empty one) is a fixed selection of stable IDs.
export function appliesTo(box, id) {
  return box.sourceIds === undefined || box.sourceIds.includes(id)
}

export function setSources(doc, box, ids) {
  const selected = ids === undefined ? null : new Set(ids)
  const sourceIds = selected ? doc.states.filter((s) => selected.has(s.id)).map((s) => s.id) : undefined
  return { ...doc, texts: doc.texts.map((t) => (t.id === box.id ? { ...t, sourceIds } : t)) }
}

export function updateSources(doc, box, ids, include) {
  const selected = new Set(box.sourceIds ?? doc.states.map((s) => s.id))
  for (const id of ids) {
    if (include) selected.add(id)
    else selected.delete(id)
  }
  return setSources(doc, box, selected)
}

// These captions describe the current selection. They never change which IDs
// the user selected when the diagram is reordered or new states are added.
export function sourceLabel(states, box, transitions) {
  if (box.sourceIds === undefined) return 'From all states'
  if (!box.sourceIds.length) return 'From no states'
  const ids = new Set(box.sourceIds)
  if (ids.size === states.length) return 'From all states'

  // Normal S numbers are ordered numerically (including S10 and above).
  // Custom labels retain the order shown in the state list.
  const ordered = states.every((s) => /^S\d+$/i.test(s.code) && Number.isSafeInteger(Number(s.code.slice(1))))
    ? [...states].sort((a, b) => Number(a.code.slice(1)) - Number(b.code.slice(1)))
    : states
  const targets = new Set(transitions.filter((t) => t.from === box.id).map((t) => t.to))
  if (targets.size === 1) {
    const target = ordered.findIndex((s) => targets.has(s.id))
    if (
      target >= 0 &&
      ordered.length - target - 1 === ids.size &&
      ordered.slice(target + 1).every((s) => ids.has(s.id))
    )
      return 'From following all states'
  }

  const parts = []
  let last
  let first
  for (const state of ordered) {
    if (!ids.has(state.id)) {
      last = undefined
      continue
    }
    const code = state.code
    const match = /^([a-zA-Z_]+)(\d+)$/.exec(code)
    if (
      last &&
      match &&
      last[1] === match[1] &&
      Number.isSafeInteger(Number(match[2])) &&
      Number(match[2]) === Number(last[2]) + 1
    )
      parts[parts.length - 1] = first + '~' + code
    else {
      first = code
      parts.push(code)
    }
    last = match
  }
  return 'From ' + parts.join('、')
}
