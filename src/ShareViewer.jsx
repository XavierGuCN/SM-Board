import React, { useEffect, useMemo, useState } from 'react'
import { Copy, Eye, Grid3X3, ListTree, Moon, Search, SlidersHorizontal, Sun, Table2 } from 'lucide-react'
import { graphOf } from './geometry'
import { useGlobalBadges } from './DisplayPreferences'
import TransitionTable from './TransitionTable'
import TransitionCoverage from './TransitionCoverage'
import SignalManager from './SignalManager'
import ViewerCanvas from './ViewerCanvas'
import ViewerInspector from './ViewerInspector'
import './share-viewer.css'

function useSmallScreen() {
  const [media] = useState(() => matchMedia('(max-width: 640px)'))
  const [small, setSmall] = useState(media.matches)
  useEffect(() => {
    const measure = () => setSmall(media.matches)
    media.addEventListener('change', measure)
    return () => media.removeEventListener('change', measure)
  }, [media])
  return small
}

// The editor, file handlers, history and autosave never mount on a share URL.
// Only the graph sees the transient display choices. The tables and copy
// action always use the original, unmodified snapshot.
export default function ShareViewer({ doc, onCopy, copying, theme, setTheme, logo }) {
  const [display, setDisplay] = useState(doc)
  const [showFlow, setFlow] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [panel, setPanel] = useState(null)
  const [modal, setModal] = useState('')
  const small = useSmallScreen()
  function togglePanel(kind) {
    // Keep a selected state's flow visible while changing its display.
    const current = panel?.kind === 'display' || panel?.kind === 'search' ? panel.selection : panel
    setPanel(panel?.kind === kind ? current : { kind, selection: current })
  }
  const { enabled: showGlobalBadges } = useGlobalBadges()
  const graph = useMemo(() => graphOf(display, null, showGlobalBadges), [display, showGlobalBadges])
  const close = () => setModal('')
  const tables = [
    ['transitions', 'Transition table', ListTree],
    ['coverage', 'Transition coverage', Grid3X3],
    ['signals', 'Output signals', Table2],
  ].map(([key, label, Icon]) => (
    <button
      key={key}
      className={small ? 'tool-btn' : 'outline-btn manage'}
      aria-label={label}
      title={label}
      onClick={() => setModal(key)}
    >
      <Icon size={small ? 17 : 16} />
      {!small && <span>{label}</span>}
    </button>
  ))
  const tools = (
    <div className="toolbar floating" role="toolbar" aria-label="Viewing tools">
      {[
        ['search', 'Search states', Search],
        ['display', 'Display options', SlidersHorizontal],
      ].map(([kind, label, Icon]) => (
        <button
          key={kind}
          className="tool-btn labeled"
          aria-label={label}
          title={label}
          aria-pressed={panel?.kind === kind}
          onClick={() => togglePanel(kind)}
        >
          <Icon size={17} />
          <span>{label}</span>
        </button>
      ))}
      {small && (
        <>
          <i className="split" />
          {tables}
        </>
      )}
    </div>
  )
  return (
    <div className="app share-viewer">
      <header className="top">
        {logo && (
          <>
            {logo}
            <i className="split brand-split" />
          </>
        )}
        <div className="project">
          <span className="project-title truncate" title={doc.name}>
            {doc.name}
          </span>
          <span className="save-status">
            <Eye size={13} />
            View only
          </span>
        </div>
        <div className="push" />
        <div className="themes" role="group" aria-label="Theme">
          {[
            ['light', 'Light', Sun],
            ['dark', 'Dark', Moon],
          ].map(([key, label, Icon]) => (
            <button
              key={key}
              aria-label={label + ' theme'}
              title={label + ' theme'}
              aria-pressed={theme === key}
              onClick={() => setTheme(key)}
            >
              <Icon size={15} />
              <span>{label}</span>
            </button>
          ))}
        </div>
        {!small && (
          <>
            <i className="split right-split" />
            {tables}
          </>
        )}
        <button className="primary viewer-copy" disabled={copying} onClick={() => onCopy()}>
          <Copy size={16} />
          {copying ? 'Copying…' : 'Edit a copy'}
        </button>
      </header>
      <div className="main">
        <ViewerCanvas
          doc={display}
          graph={graph}
          showFlow={showFlow}
          panel={panel}
          select={setPanel}
          modal={modal}
        >
          {tools}
        </ViewerCanvas>
        {panel && (
          <ViewerInspector
            doc={display}
            graph={graph}
            panel={panel}
            select={setPanel}
            commit={setDisplay}
            showFlow={showFlow}
            toggleFlow={() => setFlow((value) => !value)}
          />
        )}
      </div>
      {modal === 'transitions' && <TransitionTable readOnly doc={doc} close={close} compact={small} />}
      {modal === 'coverage' && <TransitionCoverage readOnly doc={doc} close={close} />}
      {modal === 'signals' && <SignalManager readOnly doc={doc} onClose={close} />}
    </div>
  )
}
