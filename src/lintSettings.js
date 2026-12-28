// A digest includes the stable object IDs and the semantic inputs of one
// finding. Keep stale records inert so undo can restore the original match.
export const ignoreLimit = 2048
const knownRule = /^(?:ST0[1-9]|GL0[1-5]|PR0[1-4]|RT0[1-7]|EN0[1-3]|AL01)$/
export const issueKey = ({ rule, fingerprint }) => rule + ':' + fingerprint

export function validateIgnores(items) {
  const seen = new Set()
  function invalid() {
    throw Error('Invalid FSM Lint ignore list.')
  }
  if (!Array.isArray(items) || items.length > ignoreLimit) invalid()
  for (const item of items) {
    if (
      !item ||
      typeof item !== 'object' ||
      Array.isArray(item) ||
      Object.keys(item).length !== 2 ||
      typeof item.rule !== 'string' ||
      !knownRule.test(item.rule) ||
      typeof item.fingerprint !== 'string' ||
      !/^[a-f0-9]{32}$/.test(item.fingerprint) ||
      seen.has(issueKey(item))
    )
      invalid()
    seen.add(issueKey(item))
  }
  return items
}

// A deleted state's code must never be inherited by a new occupant of its
// display number, even when the custom configuration is currently inactive.
export function pruneStateCodes(doc) {
  const custom = doc.encoding?.customByStateId
  if (!custom) return doc
  const ids = new Set(doc.states.map((s) => s.id))
  const entries = Object.entries(custom)
  const kept = entries.filter(([id]) => ids.has(id))
  if (kept.length === entries.length) return doc
  return { ...doc, encoding: { ...doc.encoding, customByStateId: Object.fromEntries(kept) } }
}
