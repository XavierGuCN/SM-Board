import React, { createContext, useContext, useState } from 'react'
import { ActionHighlight } from './ActionHighlight'

const GlobalBadges = createContext({ enabled: true })
export const JunctionArrows = createContext({ enabled: false })

export function useGlobalBadges() {
  return useContext(GlobalBadges)
}

// These choices belong to the person viewing the diagram. They never edit
// a project or its history, and a shared viewer never touches local storage.
function usePreference(key, initial, remember) {
  const [enabled, setEnabled] = useState(() => {
    if (remember) {
      try {
        const stored = localStorage.getItem(key)
        if (stored === 'on' || stored === 'off') return stored === 'on'
      } catch {}
    }
    return initial
  })
  function toggle() {
    setEnabled(!enabled)
    if (remember) {
      try {
        localStorage.setItem(key, enabled ? 'off' : 'on')
      } catch {}
    }
  }
  return { enabled, toggle }
}

export function DisplayPreferences({ remember = false, children }) {
  const highlight = usePreference('stateflow.highlightOutputActions', false, remember)
  const badges = usePreference('stateflow.showGlobalBadges', true, remember)
  const arrows = usePreference('stateflow.junctionArrows', false, remember)
  return (
    <GlobalBadges value={badges}>
      <JunctionArrows value={arrows}>
        <ActionHighlight value={highlight}>{children}</ActionHighlight>
      </JunctionArrows>
    </GlobalBadges>
  )
}
