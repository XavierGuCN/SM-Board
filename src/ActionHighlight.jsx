import React, { createContext, useContext, useState } from 'react'
import { isComplex, isCounter } from './outputBehavior.js'

const key = 'stateflow.highlightOutputActions'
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

// Like flow animation, this is a viewing preference, separate from project
// snapshots, undo and cloud sync. A shared viewer gets its own transient copy.
export function ActionHighlightProvider({ remember = false, children }) {
  const [enabled, setEnabled] = useState(() => {
    try {
      return remember && localStorage.getItem(key) === 'on'
    } catch {
      return false
    }
  })
  function toggle() {
    setEnabled(!enabled)
    if (remember) {
      try {
        localStorage.setItem(key, enabled ? 'off' : 'on')
      } catch {}
    }
  }
  return <ActionHighlight value={{ enabled, toggle }}>{children}</ActionHighlight>
}
