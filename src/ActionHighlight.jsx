import { createContext, useContext } from 'react'
import { isComplex, isCounter } from './outputBehavior.js'

export const ActionHighlight = createContext({ enabled: false })

// Mark the action label for a write. Presets have no label, so mark the
// keyword itself. An ordinary output expression may refer to a net named Reset.
function outputMark(signal, value, action) {
  if (action === 'set') return 'action'
  const preset = value.trim()
  if (isComplex(preset) || (isCounter(signal) && preset === 'Reset')) return 'value'
}

export function useOutputMark() {
  const { enabled } = useContext(ActionHighlight)
  return enabled ? outputMark : () => undefined
}
