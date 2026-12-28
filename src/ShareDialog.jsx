import React, { useEffect, useRef, useState } from 'react'
import { Check, Copy, RefreshCw, Link2Off, ShieldAlert, Link2 } from 'lucide-react'
import { manageShare, shareSettings, snapshot } from './shareClient.js'
import './sharing.css'

let script
function verificationScript() {
  if (script) return script
  if (window.turnstile?.render) return Promise.resolve(window.turnstile)
  script = new Promise((resolve, reject) => {
    const tag = document.createElement('script')
    const fail = () => {
      clearTimeout(timeout)
      delete window.smBoardTurnstileLoaded
      tag.remove()
      script = null
      reject(Error('Could not load verification. Please try again.'))
    }
    const timeout = setTimeout(fail, 20000)
    // Async SDK loads must use the explicit callback. Calling ready() from
    // a script load event throws even if the SDK is already on the page.
    window.smBoardTurnstileLoaded = () => {
      if (!window.turnstile?.render) return fail()
      clearTimeout(timeout)
      delete window.smBoardTurnstileLoaded
      resolve(window.turnstile)
    }
    tag.src =
      'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=smBoardTurnstileLoaded'
    tag.async = true
    tag.onerror = fail
    document.head.appendChild(tag)
  })
  return script
}

async function verify(host, sitekey, theme, signal) {
  let stopped = false
  let id
  let timer
  try {
    return await Promise.race([
      verificationScript().then(
        (widget) =>
          new Promise((resolve, reject) => {
            if (stopped || signal.aborted || !host.isConnected)
              return reject(Error('Verification cancelled.'))
            const fail = () => reject(Error('Verification failed. Please try again.'))
            id = widget.render(host, {
              sitekey,
              theme,
              action: 'create_share',
              size: host.parentElement.clientWidth < 300 ? 'compact' : 'flexible',
              appearance: 'interaction-only',
              callback: resolve,
              'error-callback': fail,
              'expired-callback': fail,
              'timeout-callback': fail,
              retry: 'never',
            })
          }),
      ),
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(Error('Verification cancelled.')), { once: true })
        timer = setTimeout(() => reject(Error('Verification timed out. Please try again.')), 90000)
      }),
    ])
  } finally {
    stopped = true
    clearTimeout(timer)
    if (id !== undefined) window.turnstile?.remove(id)
  }
}

function remaining(ms) {
  if (ms < 60000) return 'Less than a minute'
  if (ms < 3600000) return Math.ceil(ms / 60000) + ' min'
  if (ms < 86400000) return Math.ceil(ms / 3600000) + ' hr'
  const days = Math.ceil(ms / 86400000)
  return days + (days === 1 ? ' day' : ' days')
}

export default function ShareDialog({ doc, Dialog, close, theme, emptyProject }) {
  const [owner, setOwner] = useState(null)
  const [config, setConfig] = useState(null)
  const [days, setDays] = useState(30)
  const [busy, setBusy] = useState('loading')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [now, setNow] = useState(Date.now)
  const challenge = useRef()
  const verification = useRef()
  const link = useRef()
  const timer = useRef()
  const url = owner && location.origin + '/s/' + owner.id
  useEffect(() => {
    const ac = new AbortController()
    shareSettings(doc.projectId, ac.signal)
      .then(({ config, owner, expired, warning }) => {
        if (ac.signal.aborted) return
        setConfig(config)
        if (warning) setError(warning)
        setOwner(owner)
        setDays(config.defaultDays)
        if (expired) setMessage('The previous link is no longer available.')
      })
      .catch((e) => setError(e.message))
      .finally(() => setBusy(''))
    return () => {
      ac.abort()
      verification.current?.abort()
      clearTimeout(timer.current)
    }
  }, [doc.projectId])
  useEffect(() => {
    if (!owner) return
    const tick = setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(tick)
  }, [owner])
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setError('')
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 2100)
    } catch {
      link.current?.select()
      setError('Copy the selected link with Ctrl+C or ⌘C.')
    }
  }
  async function perform(action) {
    if (busy) return
    setBusy(action)
    setError('')
    setMessage('')
    try {
      const options = { limit: config.maxBytes }
      if (action === 'create' || action === 'update') options.body = snapshot(doc, config.maxBytes)
      if (action === 'create' || action === 'renew') options.days = days
      if (action === 'create') {
        const ac = new AbortController()
        verification.current = ac
        try {
          options.proof = await verify(challenge.current, config.siteKey, theme, ac.signal)
          if (ac.signal.aborted) return
        } finally {
          verification.current = null
        }
      }
      const next = await manageShare(doc.projectId, action, owner, options)
      setNow(Date.now())
      setOwner(next)
      setCopied(false)
      setMessage(
        {
          create: 'Link created.',
          update: 'Shared project updated.',
          renew: 'Link renewed.',
          revoke: 'Link revoked.',
        }[action],
      )
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }
  const expired = owner && owner.expiresAt <= now
  const active = !!owner && !expired
  return (
    <Dialog
      title="Share project"
      close={() => {
        if (!busy || busy === 'loading' || verification.current) {
          verification.current?.abort()
          close()
        }
      }}
    >
      <section className="share-panel" aria-busy={!!busy}>
        <h3>{doc.name}</h3>
        {emptyProject && <p>Create a canvas before sharing a new snapshot.</p>}
        {(!emptyProject || owner) && <p>Anyone with the link can view this project and make a copy.</p>}
        {busy === 'loading' && <p role="status">Checking link…</p>}
        {active && (
          <>
            <div className="share-link">
              <input
                className="field"
                ref={link}
                aria-label="Share link"
                readOnly
                value={url}
                onFocus={(e) => e.target.select()}
              />
              <button className="primary" onClick={copy}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? 'Copied' : 'Copy link'}
              </button>
            </div>
            <dl className="share-summary">
              <div>
                <dt>Time remaining</dt>
                <dd title={new Date(owner.expiresAt).toLocaleString()}>{remaining(owner.expiresAt - now)}</dd>
              </div>
              <div>
                <dt>Last updated</dt>
                <dd>
                  {new Date(owner.updatedAt).toLocaleString('en', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </dd>
              </div>
            </dl>
          </>
        )}
        {expired && <p>This link expired. Reopen Share to create a new one.</p>}
        {config && !expired && ((!owner && !emptyProject && config.create) || (owner && config.update)) && (
          <div className="share-duration">
            <label htmlFor="share-expiry">{owner ? 'Renew from today' : 'Expires in'}</label>
            <select
              className="field"
              id="share-expiry"
              value={days}
              disabled={!!busy}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              {[1, 7, 30, 90].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? 'day' : 'days'}
                </option>
              ))}
            </select>
            {owner && (
              <button
                className="outline-btn"
                disabled={!!busy || now + days * 86400000 <= owner.expiresAt}
                onClick={() => perform('renew')}
              >
                {busy === 'renew' ? 'Renewing…' : 'Renew'}
              </button>
            )}
          </div>
        )}
        {config && !expired && !(owner ? config.update : config.create) && (
          <p>{owner ? 'Updates are temporarily paused.' : 'Creating links is temporarily unavailable.'}</p>
        )}
        <div className="share-privacy">
          <ShieldAlert size={16} />
          <div>
            Sharing includes the complete project data, including hidden signals and notes.
            <p>
              Updates are manual. Clearing browser data may permanently remove your access to link controls.
            </p>
          </div>
        </div>
        <div ref={challenge} className="share-challenge" />
        {error && (
          <p className="share-error" role="alert">
            {error}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        {config && !expired && (
          <div className="share-actions">
            {owner ? (
              <>
                <button className="text-btn share-revoke" disabled={!!busy} onClick={() => perform('revoke')}>
                  <Link2Off size={15} />
                  {busy === 'revoke' ? 'Revoking…' : 'Revoke link'}
                </button>
                {!emptyProject && config.update && (
                  <button className="primary" disabled={!!busy} onClick={() => perform('update')}>
                    <RefreshCw size={15} />
                    {busy === 'update' ? 'Updating…' : 'Update shared project'}
                  </button>
                )}
              </>
            ) : (
              !emptyProject &&
              config.create && (
                <button className="primary" disabled={!!busy} onClick={() => perform('create')}>
                  <Link2 size={16} />
                  {busy === 'create' ? 'Creating…' : 'Create link'}
                </button>
              )
            )}
          </div>
        )}
      </section>
    </Dialog>
  )
}
