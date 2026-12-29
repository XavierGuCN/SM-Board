// Internal IDs stay fixed. A display ID is always S + digits for new states.
export const defaultName = (code) => 'STATE_' + code.slice(1)
export const followsNumber = (s) =>
  s.autoName !== false && /^S?\d+$/.test(s.code) && s.name === 'STATE_' + s.code.replace(/^S/, '')

// A user-supplied name must not force a gap in the state IDs.
export function availableName(code, names) {
  const base = defaultName(code)
  let name = base
  for (let n = 2; names.has(name); n++) name = base + '_' + n
  return name
}

export function nextStateCode(states) {
  if (states.every((s, i) => s.code === 'S' + i)) return 'S' + states.length
  // Continue the sequence, including files with old numeric IDs, without
  // losing precision on long custom numbers.
  let next = 1n
  const used = new Set()
  for (const s of states) {
    used.add(s.code)
    used.add(s.name)
    if (!/^S?\d+$/.test(s.code)) continue
    const n = BigInt(s.code.replace(/^S/, ''))
    if (n >= next) next = n + 1n
  }
  if (String(next).length > 63) next = 1n
  while (used.has('S' + next) || used.has('STATE_' + next)) next++
  return 'S' + next
}

// Earlier files may have pinned IDs. Keep them intact on open and on cancel.
export const isAutoCode = (state) => !state.manualCode && /^S(?:0|[1-9]\d*)$/.test(state.code)

function firstNumber(states) {
  return states.some((s) => s.code === 'S1') &&
    !states.some((s) => s.code === 'S0') &&
    states.every(isAutoCode)
    ? 1
    : 0
}

// A deliberate reorder assigns numeric IDs by slot, including numbers typed
// by the user. Preserve legacy text IDs and keep each state's internal ID.
export function numberByPosition(states, start = 0) {
  const names = new Set(states.filter((s) => !s.autoName).map((s) => s.name))
  let changed = false
  const numbered = states.map((state, index) => {
    if (!/^S?\d+$/.test(state.code)) return state
    const code = 'S' + (start + index)
    const name = state.autoName ? availableName(code, names) : state.name
    if (state.autoName) names.add(name)
    if (code === state.code && name === state.name && !state.manualCode) return state
    changed = true
    const next = { ...state, code, name }
    delete next.manualCode
    if (state.autoName && name !== defaultName(code)) next.autoName = false
    return next
  })
  return changed ? numbered : states
}

// Older files did not record whether the name was generated. When inserting
// into a consecutive sequence, move matching defaults out of the new slot.
export function maintainSequence(before, after) {
  const start = firstNumber(before)
  if (!before.every((s, i) => s.code === 'S' + (start + i))) return after
  const inserted = after.length > before.length
  const states = inserted
    ? after.map((s, i) =>
        s.autoName === undefined && s.code !== 'S' + (start + i) && followsNumber(s)
          ? { ...s, autoName: true }
          : s,
      )
    : after
  return numberByPosition(states, start)
}
