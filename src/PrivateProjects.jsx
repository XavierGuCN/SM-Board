import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Cloud, CloudSync, CloudUpload, LockKeyhole } from 'lucide-react'
import { buildCloudBundle } from './cloudBundle.js'
import {
  cloudTarget,
  markerKey,
  privateRequest,
  readMarker,
  remember,
  requestProject,
} from './privateClient.js'
import PrivateLibrary from './PrivateLibrary.jsx'
import { copySlot } from './SharedPage.jsx'
import './private.css'

function fifthClick(taps) {
  const now = Date.now()
  taps.current = [...taps.current.filter((time) => now - time <= 3200), now]
  if (taps.current.length < 5) return false
  taps.current = []
  return true
}

function adminDestination(value) {
  if (!value) return null
  try {
    const url = new URL(value)
    const local = ['localhost', '127.0.0.1', '[::1]']
    const testing = local.includes(location.hostname) && local.includes(url.hostname)
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null
    if (url.protocol === 'https:' || (testing && url.protocol === 'http:')) return url.origin
  } catch {}
  return null
}

// Keep the copy ID in this tab only. Neither Access nor the administration
// site needs a draft ID, a project payload, or an arbitrary return URL.
const returnCopy = 'smboard.private.returnCopy.v1'
function rememberAdminDraft() {
  try {
    const id = new URLSearchParams(location.search).get('copy')
    if (copySlot(id)) sessionStorage.setItem(returnCopy, id)
    else sessionStorage.removeItem(returnCopy)
  } catch {}
}

export function restoreAdminDraft() {
  if (location.pathname !== '/' || location.hash !== '#my-projects') return
  try {
    const id = sessionStorage.getItem(returnCopy)
    sessionStorage.removeItem(returnCopy)
    const key = copySlot(id)
    if (!location.search && key && localStorage.getItem(key))
      history.replaceState(history.state, '', '/?copy=' + id + '#my-projects')
  } catch {}
}

function SignIn({ busy, submit, adminUrl, setError }) {
  const taps = useRef([])
  const timer = useRef()
  useEffect(() => () => clearTimeout(timer.current), [])
  function click(event) {
    // Keyboard submission is immediate. Keep quick taps (including when a
    // password manager autofills the form) out of the login rate limiter.
    if (!event.detail) return
    event.preventDefault()
    clearTimeout(timer.current)
    const form = event.currentTarget.form
    if (fifthClick(taps)) {
      if (!adminUrl) return setError('Administrator sign-in is unavailable.')
      rememberAdminDraft()
      location.assign(adminUrl + '/library')
      return
    }
    if (form.elements.username.value.trim() && form.elements.password.value)
      timer.current = setTimeout(() => form.requestSubmit(), 350)
  }

  return (
    <form
      className="private-signin"
      onSubmit={(event) => {
        event.preventDefault()
        clearTimeout(timer.current)
        taps.current = []
        const { username, password } = event.currentTarget.elements
        if (busy || !username.value.trim() || !password.value) return
        submit(username.value.trim(), password.value)
        password.value = ''
      }}
    >
      <label className="stack">
        Username
        <input
          className="field"
          name="username"
          required
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          disabled={busy}
        />
      </label>
      <label className="stack">
        Password
        <input
          className="field"
          name="password"
          type="password"
          required
          autoComplete="current-password"
          disabled={busy}
        />
      </label>
      <p className="private-hint">
        This browser stays signed in for 30 days. Use a separate browser profile on shared devices. Local
        drafts remain after sign-out.
      </p>
      <div className="actions">
        <button className="primary" disabled={busy} onClick={click}>
          <LockKeyhole size={15} />
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </div>
    </form>
  )
}

// Local drafts can share a project ID after a JSON import. Bind cloud saves
// to the specific editor session, just like the local JSON destination.
export function usePrivateProjects({
  enabled,
  initial,
  doc,
  session,
  activeId,
  firstCanvas,
  entries,
  paused,
  inlineDirty,
  modal,
  popup,
  close,
  notify,
  Dialog,
}) {
  const [auth, setAuth] = useState(null)
  const [adminUrl, setAdminUrl] = useState(null)
  const [links, setLinks] = useState(() => new Map([[session, cloudTarget(initial)]]))
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const taps = useRef([])
  const generation = useRef(0)
  const upload = useRef(null)
  // Keep the old association in the browser draft across logout. It must
  // never become an upload destination for the next account on this device.
  const localLink = links.get(session)
  const foreign = !!localLink && localLink.userId !== auth?.userId
  const target = foreign ? undefined : localLink
  const syncing = !!auth && auth.marker === target?.sync
  const open = modal?.type === 'private'
  const transferring = busy === 'save:' + session

  function link(value) {
    setLinks((old) => new Map(old).set(session, value))
  }

  // A library title belongs to the cloud record. Version switches and
  // restored snapshots can have entirely different document names.
  function rename(name) {
    if (upload.current?.session === session) upload.current.renameTo = name
    if (localLink) link({ ...localLink, renameTo: name })
  }

  function show(view) {
    setError('')
    popup('private', { view, owner: auth?.marker })
  }

  function forget() {
    generation.current++
    upload.current = null
    setAuth(null)
    setBusy('')
    setError('')
    // Signing out invalidates the random marker without rewriting the draft.
    // Another tab may have newer local edits under the same storage key.
  }

  function expired() {
    if (readMarker() !== auth?.marker) return
    remember(null)
    forget()
    if (open) show('login')
    notify('Session expired. Sign in again.')
  }

  function accept(data, marker) {
    remember(marker)
    setAuth({
      userId: data.userId,
      username: data.username,
      expiresAt: data.expiresAt,
      admin: data.admin === true,
      marker,
    })
  }

  async function check(interactive, fromAccess = false) {
    const id = ++generation.current
    const marker = readMarker()
    if (interactive) {
      show('check')
      setBusy('check')
    }
    try {
      const data = await privateRequest('session')
      if (generation.current !== id) return
      setAdminUrl(adminDestination(data.adminUrl))
      if (data.authenticated) {
        // A fresh Access sign-in must not inherit another session's sync consent.
        accept(data, fromAccess || !marker ? crypto.randomUUID() : marker)
        if (interactive) show('library')
      } else {
        if (readMarker() === marker) remember(null)
        forget()
        if (interactive) show('login')
      }
    } catch (err) {
      if (id === generation.current && interactive) setError(err.message)
    } finally {
      if (interactive && generation.current === id) setBusy('')
    }
  }

  useEffect(() => {
    if (!enabled) return
    // Public visits, viewers and offline files make no private API calls.
    function resume() {
      if (readMarker()) check(false)
    }
    function changed(event) {
      if (event.key !== markerKey && event.key !== null) return
      forget()
      resume()
    }
    if (location.hash === '#my-projects') {
      history.replaceState(history.state, '', location.pathname + location.search)
      check(true, true)
    } else resume()
    window.addEventListener('storage', changed)
    window.addEventListener('online', resume)
    return () => {
      generation.current++
      window.removeEventListener('storage', changed)
      window.removeEventListener('online', resume)
    }
  }, [enabled])

  useEffect(() => {
    if (!auth) return
    // 30 days exceeds the single setTimeout range.
    function verify() {
      if (Date.now() >= auth.expiresAt || readMarker() !== auth.marker) {
        if (readMarker() === auth.marker) remember(null)
        forget()
      }
    }
    const timer = setInterval(verify, 60000)
    window.addEventListener('pageshow', verify)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pageshow', verify)
    }
  }, [auth])

  function reveal() {
    if (busy || !fifthClick(taps)) return
    if (auth) show('library')
    else check(true)
  }

  async function login(username, password) {
    setError('')
    setBusy('login')
    try {
      const data = await privateRequest('login', { method: 'POST', body: { username, password } })
      if (!data.authenticated) throw Error('Sign-in failed.')
      accept(data, crypto.randomUUID())
      show('library')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  async function logout() {
    setBusy('logout')
    setError('')
    try {
      await privateRequest('logout', { method: 'POST', userId: auth.userId })
      remember(null)
      forget()
      close()
      if (auth.admin && adminUrl) location.assign(adminUrl + '/cdn-cgi/access/logout')
      else notify('Signed out of My Projects.')
    } catch (err) {
      setError('Could not sign out. Check your connection and try again.')
    } finally {
      setBusy('')
    }
  }

  async function save({ automatic = false, enable = false, separate = false } = {}) {
    if (busy || !auth || foreign) return
    const attempt = { session, changed: false }
    upload.current = attempt
    setBusy('save:' + session)
    setError('')
    const destination = separate ? null : target
    const sync = (enable || (syncing && !separate)) && auth.marker
    try {
      const bundle = await buildCloudBundle(doc, activeId, firstCanvas)
      const saved = await requestProject(auth, destination, destination ? 'PUT' : 'POST', bundle)
      if (upload.current !== attempt) return
      // A late acknowledgement advances the remote revision, but cannot
      // acknowledge edits made after this upload started.
      const status = attempt.changed ? (sync ? 'pending' : undefined) : 'saved'
      link(cloudTarget({ ...saved, userId: auth.userId, sync, status, renameTo: attempt.renameTo }))
      if (open) close()
      if (!automatic && !attempt.changed) notify(enable ? 'Cloud Sync enabled.' : 'Saved to the cloud.')
    } catch (err) {
      if (upload.current !== attempt || readMarker() !== auth.marker) return
      if (err.status === 401) return expired()
      // Never silently take the latest revision as our own after a conflict.
      if (target)
        link({
          ...target,
          renameTo: attempt.renameTo ?? target.renameTo,
          sync: false,
          status: syncing ? 'paused' : undefined,
        })
      if (err.status === 409 || err.status === 404) {
        if (automatic) notify('Cloud Sync paused. Save to Cloud to review this conflict.')
        else {
          show('conflict')
          setError(err.message)
        }
      } else if (open) setError(err.message)
      else notify((automatic ? 'Cloud Sync paused. ' : '') + err.message)
    } finally {
      if (upload.current === attempt) {
        upload.current = null
        setBusy('')
      }
    }
  }

  // Track committed edits separately from the upload timer. The first
  // IndexedDB read only hydrates the tab list, even if it contains versions.
  const versionKey =
    entries && (localLink || transferring)
      ? JSON.stringify(entries.map(({ id, name, starred }) => [id, name, starred]))
      : null
  const previous = useRef()
  useLayoutEffect(() => {
    const last = previous.current
    previous.current = { doc, activeId, firstCanvas, versionKey, session }
    if (!last || last.session !== session) return
    const versionsChanged = last.versionKey !== null && versionKey !== null && last.versionKey !== versionKey
    if (
      last.doc === doc &&
      last.activeId === activeId &&
      last.firstCanvas === firstCanvas &&
      !versionsChanged
    )
      return
    if (upload.current?.session === session) upload.current.changed = true
    if (!localLink || localLink.status === 'paused' || localLink.status === 'pending') return
    // Persist pending work in this draft only. A refresh before the timer
    // fires must not claim it was saved or lose the pending upload.
    const status = syncing || (localLink.sync && localLink.sync === readMarker()) ? 'pending' : undefined
    if (localLink.status !== status) link({ ...localLink, status })
  }, [session, doc, activeId, firstCanvas, versionKey])

  useEffect(() => {
    if (!syncing || target.status !== 'pending' || busy || paused || modal) return
    const timer = setTimeout(() => save({ automatic: true }), 3000)
    return () => clearTimeout(timer)
  }, [session, doc, activeId, firstCanvas, versionKey, syncing, target, busy, paused, modal])

  function changed(item, saved, op) {
    if (item.id !== target?.id) return
    if (op === 'trash') link(undefined)
    if (op === 'rename' && item.revision === target.revision) {
      link({ ...target, revision: saved.revision, name: saved.name, renameTo: undefined })
    }
  }

  function toggle() {
    if (!syncing) return show('sync')
    link({ ...target, sync: false, status: undefined })
    notify('Cloud Sync off. Cloud saves are now manual.')
  }

  const controls = [
    { label: 'My Projects', Icon: Cloud, action: () => show('library') },
    { label: 'Save to Cloud', Icon: CloudUpload, action: () => (target ? save() : show('save')) },
    { label: 'Cloud Sync', Icon: CloudSync, action: toggle, pressed: syncing },
  ]

  function buttons(menu = false) {
    if (!auth) return null
    return controls.map(({ label, Icon, action, pressed }) => (
      <button
        role={menu ? 'menuitem' : undefined}
        key={label}
        className={menu ? 'private-menu' : 'square-btn'}
        title={pressed === undefined ? label : label + (pressed ? ' on' : ' off')}
        aria-label={label}
        aria-pressed={pressed}
        disabled={!!busy}
        onClick={
          foreign && label !== 'My Projects'
            ? () => notify('This draft belongs to another account. Sign in to that account to save it.')
            : action
        }
      >
        <Icon size={17} />
        {menu && (
          <>
            {label}
            {pressed !== undefined && <small>{pressed ? 'On' : 'Off'}</small>}
          </>
        )}
      </button>
    ))
  }
  let status = ''
  if (transferring || (syncing && (inlineDirty || target.status === 'pending'))) status = 'Syncing…'
  else if (target?.status === 'paused') status = 'Sync paused'
  else if (target?.status === 'saved' && (syncing || !target.sync) && !inlineDirty) status = 'Saved to cloud'
  else if (syncing) status = 'Cloud Sync on'
  // A confirmation opened in one session cannot authorize a later account.
  const view = auth && modal?.owner !== auth.marker ? 'library' : modal?.view
  const enabling = view === 'sync'
  const conflict = view === 'conflict'
  const title =
    !auth || view === 'library'
      ? 'My Projects'
      : enabling
        ? 'Cloud Sync'
        : conflict
          ? 'Cloud project changed'
          : 'Save to Cloud'
  return {
    reveal: enabled ? reveal : undefined,
    target: localLink,
    rename,
    syncing,
    status,
    toolbar: auth && (
      <div className="private-tools" role="group" aria-label="Private cloud" aria-busy={transferring}>
        {buttons()}
      </div>
    ),
    menu: buttons(true),
    dialog: open && (
      <Dialog
        title={title}
        close={() => {
          if (!busy) close()
        }}
      >
        {view === 'check' && !error ? (
          <p role="status">Checking sign-in…</p>
        ) : !auth ? (
          <SignIn busy={!!busy} submit={login} adminUrl={adminUrl} setError={setError} />
        ) : view === 'library' ? (
          <PrivateLibrary
            key={auth.marker}
            auth={auth}
            adminUrl={auth.admin ? adminUrl : null}
            onAccounts={rememberAdminDraft}
            target={target}
            busy={!!busy}
            setBusy={setBusy}
            logout={logout}
            changed={changed}
            expired={expired}
          />
        ) : (
          <div className="private-save">
            <h3>{doc.name}</h3>
            <p>
              {enabling
                ? 'Save this project now and sync future edits from this browser. This includes all versions, hidden signals and notes.'
                : conflict
                  ? 'Keep your local work as a new cloud project, or open the latest cloud version separately.'
                  : 'Save the current project, all versions, hidden signals and notes to your private library. Future changes are saved manually.'}
            </p>
            <div className="actions">
              <button
                className="outline-btn"
                disabled={!!busy}
                onClick={conflict ? () => show('library') : close}
              >
                {conflict ? 'My Projects' : 'Cancel'}
              </button>
              <button
                className="primary"
                disabled={!!busy}
                onClick={() => save({ enable: enabling, separate: conflict })}
              >
                {transferring
                  ? 'Saving…'
                  : enabling
                    ? 'Enable sync'
                    : conflict
                      ? 'Save a copy'
                      : 'Save to Cloud'}
              </button>
            </div>
          </div>
        )}
        {error && (
          <p className="private-error share-error" role="alert">
            {error}
          </p>
        )}
      </Dialog>
    ),
  }
}
