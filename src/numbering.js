// State IDs are permanent. Only the display code follows list position.
// In older files, padded numbers and non-standard codes are user labels.
export const isAutoCode = (state) => !state.manualCode && /^S(?:0|[1-9]\d*)$/.test(state.code)

function firstNumber(states) {
  return states.some((s) => s.code === 'S1') && !states.some((s) => s.code === 'S0') && states.every(isAutoCode)
    ? 1
    : 0
}

export function numberByPosition(states, previous = states) {
  const reserved = new Set(states.filter((s) => !isAutoCode(s)).map((s) => s.code))
  let number = firstNumber(previous)
  let changed = false
  const numbered = states.map((state, index) => {
    if (!isAutoCode(state)) return state
    number = Math.max(index, number)
    while (reserved.has('S' + number)) number++
    const code = 'S' + number++
    if (code === state.code) return state
    changed = true
    return { ...state, code }
  })
  return changed ? numbered : states
}

// Insertions and deletions should maintain a consecutive sequence, without
// silently renumbering an old project with a custom or out-of-order scheme.
export function maintainSequence(before, after) {
  const start = firstNumber(before)
  return before.every((s, i) => isAutoCode(s) && s.code === 'S' + (start + i))
    ? numberByPosition(after, before)
    : after
}
