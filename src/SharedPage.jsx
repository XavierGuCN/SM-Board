import React, { useEffect, useLayoutEffect, useState } from 'react'
import { openShared, shareId } from './shareClient.js'
import { prepareFrames } from './geometry.js'
import ShareViewer from './ShareViewer.jsx'

export const copyPrefix = 'stateflow.editor.copy.v1.'
const copyID = /^[a-f0-9-]{36}$/
export const copySlot = (id) => (copyID.test(id) ? copyPrefix + id : null)

export function LocalCopies() {
  const copies = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key?.startsWith(copyPrefix)) continue
      const id = key.slice(copyPrefix.length)
      if (!copySlot(id)) continue
      try {
        const { name } = JSON.parse(localStorage.getItem(key))
        if (typeof name === 'string') copies.push({ id, name })
      } catch {}
    }
  } catch {}
  return (
    <div className="share-copies">
      <a href="/">Main workspace</a>
      {copies.length ? (
        copies.map(({ id, name }) => (
          <a
            key={id}
            href={'/?copy=' + id}
            aria-current={location.search === '?copy=' + id ? 'page' : undefined}
          >
            {name}
          </a>
        ))
      ) : (
        <p className="helper">Copies you make from shared links will appear here.</p>
      )}
    </div>
  )
}

function editCopy(doc) {
  const projectId = crypto.randomUUID()
  const key = copySlot(projectId)
  if (!key || localStorage.getItem(key) !== null) throw Error()
  // Each copy has its own recovery slot, file link, version timeline, and management key.
  const name =
    doc.name
      .slice(0, 249)
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd() + ' (Copy)'
  const copy = { ...doc, name, projectId, _jsonDirty: true }
  localStorage.setItem(key, JSON.stringify(copy))
  location.assign('/?copy=' + projectId)
}

export function Landing({ logo, children }) {
  return (
    <main className="share-landing">
      {logo}
      {children}
      <a className="primary" href="/">
        Open SM-Board
      </a>
    </main>
  )
}

const gone = 'This shared project has expired or is no longer available.'

export default function SharedPage({ id, logo, initialTheme }) {
  const [theme, setTheme] = useState(initialTheme)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  const [copying, setCopying] = useState(false)
  const [copyError, setCopyError] = useState(false)
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement)
      .getPropertyValue('--panel')
      .trim()
  }, [theme])
  useEffect(() => {
    if (!shareId.test(id)) {
      setError(gone)
      return
    }
    let timer
    const ac = new AbortController()
    const restore = (e) => {
      if (e.persisted) location.reload()
    }
    const freeze = () => {
      document.getElementById('root').hidden = true
    }
    window.addEventListener('pageshow', restore)
    window.addEventListener('pagehide', freeze)
    setError('')
    openShared(id, ac.signal)
      .then(({ doc, expiresAt }) => {
        if (ac.signal.aborted) return
        function check() {
          const time = expiresAt - Date.now()
          if (time <= 0) {
            setData(null)
            setError(gone)
          } else timer = setTimeout(check, Math.min(time, 2147483647))
        }
        setData(prepareFrames(doc))
        check()
      })
      .catch((err) => {
        if (ac.signal.aborted) return
        setError(
          [404, 410].includes(err.status)
            ? gone
            : err.status === 429
              ? err.message
              : 'The shared project could not be loaded. Please try again.',
        )
      })
    return () => {
      clearTimeout(timer)
      ac.abort()
      window.removeEventListener('pageshow', restore)
      window.removeEventListener('pagehide', freeze)
    }
  }, [id, attempt])
  if (error)
    return (
      <Landing logo={logo}>
        <p role="alert">{error}</p>
        {error !== gone && (
          <button className="outline-btn" onClick={() => retry((n) => n + 1)}>
            Try again
          </button>
        )}
      </Landing>
    )
  if (!data)
    return (
      <main className="share-landing">
        {logo}
        <p role="status">Loading shared project…</p>
      </main>
    )
  function copy() {
    setCopying(true)
    try {
      editCopy(data)
    } catch {
      setCopyError(true)
      setCopying(false)
    }
  }
  return (
    <>
      <ShareViewer doc={data} theme={theme} setTheme={setTheme} logo={logo} copying={copying} onCopy={copy} />
      {copyError && (
        <div role="alert" className="toast">
          Could not create a copy. Allow browser storage or free up space.
        </div>
      )}
    </>
  )
}
