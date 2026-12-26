import React, { useEffect, useState } from 'react'
import {
  Check,
  Copy,
  Download,
  Ellipsis,
  LogOut,
  Pencil,
  RefreshCw,
  RotateCcw,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { requestProject } from './privateClient.js'
import { downloadCloudBundle, openCloudBundle } from './cloudBundle.js'

const stamp = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })
function size(bytes) {
  if (bytes < 1000) return bytes + ' B'
  const index = Math.min(3, Math.floor(Math.log10(bytes) / 3))
  return Number((bytes / 1000 ** index).toFixed(1)) + ' ' + ['B', 'KB', 'MB', 'GB'][index]
}

function Rename({ item, cancel, submit, busy }) {
  const [name, setName] = useState(item.name)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) submit(name.trim())
      }}
    >
      <input
        className="field"
        aria-label="Project name"
        value={name}
        maxLength={256}
        autoFocus
        onFocus={(e) => e.target.select()}
        onChange={(e) => setName(e.target.value)}
      />
      <button className="small-icon" aria-label="Save name" disabled={busy || !name.trim()}>
        <Check size={16} />
      </button>
      <button className="small-icon" aria-label="Cancel" type="button" onClick={cancel}>
        <X size={16} />
      </button>
    </form>
  )
}

export default function PrivateLibrary({
  auth,
  adminUrl,
  onAccounts,
  target,
  logout,
  changed,
  expired,
  busy,
  setBusy,
}) {
  const [items, setItems] = useState(null)
  const [reload, setReload] = useState(0)
  const [trash, setTrash] = useState(false)
  const [actions, setActions] = useState('')
  const [rename, setRename] = useState('')
  const [pending, setPending] = useState('Loading projects…')
  const [error, setError] = useState('')
  const [result, setResult] = useState('')
  const [query, setQuery] = useState('')
  const disabled = busy || !!pending
  const rows = items?.projects.filter(
    (p) => p.trashed === trash && p.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
  useEffect(() => {
    let closed = false
    setPending('Loading projects…')
    setError('')
    requestProject(auth, null, 'GET')
      .then((data) => {
        if (!closed) setItems(data)
      })
      .catch((err) => {
        if (!closed) err.status === 401 ? expired() : setError(err.message)
      })
      .finally(() => {
        if (!closed) setPending('')
      })
    return () => {
      closed = true
    }
  }, [reload])

  function hideActions() {
    setActions('')
    setRename('')
  }
  function switchTab(next) {
    setTrash(next)
    setQuery('')
    setResult('')
    hideActions()
  }
  async function act(item, op, name) {
    if (disabled) return
    setBusy('library')
    setResult('')
    setError('')
    setPending(op === 'open' ? 'Opening…' : 'Working…')
    try {
      if (op === 'open' || op === 'download' || op === 'duplicate') {
        const bundle = await requestProject(auth, item, 'GET')
        if (op === 'open') {
          const { id, revision } = item
          const { url } = await openCloudBundle(bundle, item.name, {
            id,
            revision,
            userId: auth.userId,
            sync: auth.marker,
          })
          location.assign(url)
          return
        }
        if (op === 'download') {
          downloadCloudBundle(bundle, item.name)
          hideActions()
          return
        }
        const copyName =
          item.name
            .slice(0, 249)
            .replace(/[\uD800-\uDBFF]$/, '')
            .trimEnd() + ' (Copy)'
        const current = bundle.active ? bundle.versions[bundle.active - 1].doc : bundle.project
        current.name = copyName
        await requestProject(auth, null, 'POST', bundle)
        setResult('Copy saved to the cloud.')
      } else {
        const saved = await requestProject(auth, item, 'PATCH', { op, name })
        changed(item, saved, op)
        setResult({ rename: 'Project renamed.', trash: 'Moved to Trash.', restore: 'Project restored.' }[op])
      }
      hideActions()
      setReload((v) => v + 1)
    } catch (err) {
      if (err.status === 401) expired()
      else setError(err.message)
    } finally {
      setBusy('')
      setPending('')
    }
  }

  return (
    <section className="private-library" aria-busy={disabled}>
      <div className="private-filter">
        <button aria-pressed={!trash} onClick={() => switchTab(false)}>
          Projects
        </button>
        <button aria-pressed={trash} onClick={() => switchTab(true)}>
          Trash
        </button>
        {(items?.projects.length > 5 || query) && (
          <input
            type="search"
            className="field"
            value={query}
            placeholder="Search projects"
            aria-label="Search projects"
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        <button
          className="small-icon"
          title="Refresh"
          aria-label="Refresh"
          disabled={disabled}
          onClick={() => {
            hideActions()
            setResult('')
            setReload((v) => v + 1)
          }}
        >
          <RefreshCw size={15} />
        </button>
      </div>
      <div className="private-files">
        {rows?.length > 0 && (
          <div className="private-file columns">
            <span>Project</span>
            <span>Last modified</span>
            <span>Size</span>
          </div>
        )}
        {rows?.map((item) => (
          <div className="private-row" key={item.id}>
            {rename === item.id ? (
              <Rename
                item={item}
                busy={disabled}
                cancel={hideActions}
                submit={(name) => act(item, 'rename', name)}
              />
            ) : (
              <div className="private-file">
                {trash ? (
                  <strong className="truncate" title={item.name}>
                    {item.name}
                  </strong>
                ) : (
                  <button
                    title={'Open ' + item.name}
                    className="private-name"
                    onClick={() => act(item, 'open')}
                    disabled={disabled}
                  >
                    <span className="truncate">{item.name}</span>
                    {target?.id === item.id && <small>Current</small>}
                  </button>
                )}
                <time>{stamp.format(item.updatedAt)}</time>
                <span>{size(item.size)}</span>
                {trash ? (
                  <button
                    className="small-icon"
                    aria-label={'Restore ' + item.name}
                    title="Restore"
                    disabled={disabled}
                    onClick={() => act(item, 'restore')}
                  >
                    <RotateCcw size={16} />
                  </button>
                ) : (
                  <button
                    className="small-icon"
                    aria-label={'More actions for ' + item.name}
                    title="More actions"
                    disabled={disabled}
                    aria-expanded={actions === item.id}
                    onClick={() => setActions(actions === item.id ? '' : item.id)}
                  >
                    <Ellipsis size={17} />
                  </button>
                )}
              </div>
            )}
            {actions === item.id && !rename && (
              <div className="private-options">
                <button disabled={disabled} onClick={() => setRename(item.id)}>
                  <Pencil size={14} /> Rename
                </button>
                <button disabled={disabled} onClick={() => act(item, 'duplicate')}>
                  <Copy size={14} /> Duplicate
                </button>
                <button disabled={disabled} onClick={() => act(item, 'download')}>
                  <Download size={14} /> Download
                </button>
                <button className="share-revoke" disabled={disabled} onClick={() => act(item, 'trash')}>
                  <Trash2 size={14} /> Move to Trash
                </button>
              </div>
            )}
          </div>
        ))}
        {!rows?.length && !pending && !error && (
          <p>
            {query
              ? 'No matching projects.'
              : trash
                ? 'Trash is empty.'
                : 'Choose Save to Cloud to store your first project here.'}
          </p>
        )}
      </div>
      {error && (
        <p className="share-error" role="alert">
          {error}
        </p>
      )}
      {(pending || result) && <p role="status">{pending || result}</p>}
      <p className="private-hint">
        {trash
          ? 'Projects in Trash stay here and count toward shared storage.'
          : 'Opening a project creates a local draft. Local drafts stay on this device after you sign out.'}
      </p>
      <footer>
        <strong className="truncate" title={auth.username}>
          {auth.username}
        </strong>
        {items && (
          <span>
            {size(items.used)} used · {size(items.limit)} shared limit
          </span>
        )}
        <div className="private-account-actions">
          {adminUrl && (
            <a className="text-btn" href={adminUrl} onClick={onAccounts} referrerPolicy="no-referrer">
              <Users size={14} /> Manage accounts
            </a>
          )}
          <button className="text-btn" onClick={logout} disabled={busy}>
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </footer>
    </section>
  )
}
