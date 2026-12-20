// A global expression already guards its edge. An empty secondary label on
// that edge alone does not imply an unconditional transition.
export const oneClockLabel = 'One Clock'

export function isOneClock(edge, box) {
  return !!edge && !edge.label?.trim() && !box?.text?.trim()
}

export function conditionSummary(edge, box) {
  return [box?.text, edge.label].filter((value) => value?.trim()).join(' · ') || oneClockLabel
}
