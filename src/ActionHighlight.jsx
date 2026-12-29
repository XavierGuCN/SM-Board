import React, { createContext, useState } from 'react'

const key = 'stateflow.highlightOutputActions'
export const ActionHighlight = createContext({ enabled: false })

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
