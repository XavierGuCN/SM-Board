import React, { useState } from 'react'
import { Download, Package } from 'lucide-react'
import { download } from './files'
import { makeProjectZip, projectStem } from './projectZip'

const localZip = import.meta.env.MODE === 'cloudflare'

export default function PackageAction({ doc }) {
  const [busy, setBusy] = useState(false)
  const [archive, setArchive] = useState(null)
  const [error, setError] = useState('')
  async function prepare() {
    setBusy(true)
    setError('')
    try {
      if (localZip) {
        // Only fetch the clean editor shell. Keep the project and the ZIP in the browser.
        const res = await fetch('./', { mode: 'same-origin', referrerPolicy: 'no-referrer' })
        if (!res.ok) throw Error()
        const bytes = makeProjectZip(doc, await res.text())
        const blob = new Blob([bytes], { type: 'application/zip' })
        setArchive({ blob, size: blob.size })
        return
      }
      const res = await fetch('./api/project-package', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SM-Board': 'package' },
        body: JSON.stringify(doc),
        redirect: 'error',
      })
      if (!res.ok) throw Error()
      const data = await res.json()
      if (!/^\/packages\/[a-f0-9-]{36}\/[\w-]+\.zip$/.test(data.url)) throw Error()
      setArchive(data)
    } catch {
      setError(
        localZip
          ? 'Could not create the ZIP. Check your connection and try again, or copy the project JSON below.'
          : 'Could not create the ZIP. Try again or copy the project JSON below.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--line)' }}>
        {archive ? (
          <>
            <p role="status">
              Your ZIP ({Math.ceil(archive.size / 1024)} KB) includes the project JSON and offline editor.
            </p>
            <div className="actions">
              {localZip ? (
                <button
                  className="primary"
                  onClick={() => download(archive.blob, projectStem(doc.name) + '.zip')}
                >
                  <Download size={16} />
                  Download ZIP
                </button>
              ) : (
                <a
                  className="primary"
                  style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
                  href={archive.url}
                >
                  <Download size={16} />
                  Download ZIP
                </a>
              )}
            </div>
          </>
        ) : (
          <>
            <p>
              {localZip
                ? 'Create a ZIP on this device with the project JSON and offline editor. The project stays on this device. Version history is excluded.'
                : 'Send this project to the cloud workspace to create a ZIP with the project JSON and offline editor. Other projects and version history stay on this device.'}
            </p>
            {error && (
              <p role="alert" style={{ marginTop: 12 }}>
                {error}
              </p>
            )}
            <div className="actions">
              <button className="primary" disabled={busy} onClick={prepare}>
                <Package size={16} />
                {busy ? 'Creating ZIP…' : 'Create ZIP'}
              </button>
            </div>
          </>
        )}
      </div>
      <details style={{ marginTop: 18 }}>
        <summary style={{ cursor: 'pointer' }}>Copy project JSON</summary>
        <textarea
          aria-label="Project JSON"
          className="field code"
          style={{ marginTop: 8 }}
          readOnly
          rows={5}
          value={JSON.stringify(doc)}
          onFocus={(e) => e.target.select()}
        />
      </details>
    </>
  )
}
