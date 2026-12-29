// Internal IDs stay fixed. A display ID is always S + digits for new states.
export const defaultName = (code) => 'STATE_' + code.slice(1)
export const followsNumber = (s) =>
  s.autoName !== false && /^S?\d+$/.test(s.code) && s.name === 'STATE_' + s.code.replace(/^S/, '')

export function nextStateCode(states) {
  if (!states.length) return 'S0'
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

// Padded, custom and explicitly edited numbers stay fixed when sorting.
export const isAutoCode = (state) => !state.manualCode && /^S(?:0|[1-9]\d*)$/.test(state.code)

function firstNumber(states) {
  return states.some((s) => s.code === 'S1') && !states.some((s) => s.code === 'S0') && states.every(isAutoCode)
    ? 1
    : 0
}

export function numberByPosition(states, previous = states) {
  const reserved = new Set(states.filter((s) => !isAutoCode(s)).map((s) => s.code))
  const names = new Set(states.filter((s) => !isAutoCode(s) || !s.autoName).map((s) => s.name))
  let number = firstNumber(previous)
  let changed = false
  const numbered = states.map((state, index) => {
    if (!isAutoCode(state)) return state
    number = Math.max(index, number)
    while (reserved.has('S' + number) || (state.autoName && names.has('STATE_' + number))) number++
    const code = 'S' + number++
    if (code === state.code && (!state.autoName || state.name === defaultName(code))) return state
    changed = true
    return { ...state, code, ...(state.autoName ? { name: defaultName(code) } : {}) }
  })
  return changed ? numbered : states
}

// Older files did not record whether the name was generated. When inserting
// into a consecutive sequence, move matching defaults out of the new slot.
export function maintainSequence(before, after) {
  const start = firstNumber(before)
  if (!before.every((s, i) => isAutoCode(s) && s.code === 'S' + (start + i))) return after
  const inserted = after.length > before.length
  const states = inserted
    ? after.map((s, i) =>
        s.autoName === undefined && s.code !== 'S' + (start + i) && followsNumber(s)
          ? { ...s, autoName: true }
          : s,
      )
    : after
  return numberByPosition(states, before)
}
