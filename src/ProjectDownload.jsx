import React, { useEffect, useState } from 'react'
import PackageAction from './PackageAction'
import { Download } from 'lucide-react'
import { exportProject, parseProject } from './files'
import { listVersions, loadVersions } from './versionStore'

// Read an existing project without mounting the editor. In particular, never
// initialize a demo, replace the current drawing, or write to autosave here.
async function findProject(storageKey, name) {
  let raw
  try {
    raw = localStorage.getItem(storageKey)
  } catch {
    throw Error(
      'Open this link in the browser you used to edit the project and allow local storage for this site.',
    )
  }
  if (raw) {
    const doc = parseProject(raw)
    if (doc.name === name) return { doc, source: 'Current canvas · Autosaved in browser' }
  }

  // The history is newest first. Keep projects with identical names separate.
  const matches = new Map()
  for (const v of await listVersions()) {
    if (v.projectName === name && !matches.has(v.projectId)) matches.set(v.projectId, v)
  }
  if (!matches.size)
    throw Error(
      'No matching project or version found. Open this link in the browser profile you used to edit the project. For offline projects, open the original file and press Ctrl+S or ⌘+S.',
    )
  if (matches.size > 1) return { choices: [...matches.values()] }
  return fromVersion(matches.values().next().value, name)
}

const caption = (v) => v.name + ' · ' + new Date(v.time).toLocaleString('en-US')

async function fromVersion(v, name) {
  const [snapshot] = await loadVersions([v.id])
  const doc = parseProject(JSON.stringify(snapshot))
  if (doc.projectId !== v.projectId || doc.name !== name)
    throw Error('Export stopped because the version belongs to a different project.')
  return { doc, source: 'Latest matching version · ' + caption(v) }
}

export default function ProjectDownload({ name, storageKey, packaging }) {
  const [result, setResult] = useState({})
  const { doc, source, choices, error } = result
  function deliver(found) {
    setResult(found)
    if (found.doc && !packaging) exportProject(found.doc)
  }
  function fail(e) {
    setResult({ error: e.message })
  }
  useEffect(() => {
    document.title = 'Export ' + name + ' · SM Board'
    findProject(storageKey, name).then(deliver).catch(fail)
  }, [name, storageKey])
  return (
    <main style={{ display: 'grid', placeItems: 'center', height: '100%', padding: 16, overflow: 'auto' }}>
      <section
        style={{
          width: 'min(100%, 460px)',
          minWidth: 0,
          background: 'var(--panel)',
          border: '1px solid var(--border)',
          borderRadius: 14,
          padding: 24,
          overflowWrap: 'anywhere',
        }}
      >
        <div className="dialog-title">
          <h2>Export project</h2>
          <a style={{ color: 'var(--soft)' }} href="./">
            Back to editor
          </a>
        </div>
        <h3 className="code" style={{ fontSize: 18, marginBottom: 10 }}>
          {name}
          {packaging ? '.zip' : '.json'}
        </h3>
        {doc ? (
          <>
            <p>{source}</p>
            <p className="helper">
              {doc.states.length} {doc.states.length === 1 ? 'state' : 'states'} · {doc.transitions.length}{' '}
              {doc.transitions.length === 1 ? 'transition' : 'transitions'} · {doc.signals.length}{' '}
              {doc.signals.length === 1 ? 'output signal' : 'output signals'}
            </p>
            {!packaging && (
              <>
                <p style={{ marginTop: 18 }}>If the download does not start, click the button below.</p>
                <div className="actions">
                  <button className="primary" onClick={() => exportProject(doc)}>
                    <Download size={16} />
                    Download project JSON
                  </button>
                </div>
              </>
            )}
            <PackageAction doc={doc} />
          </>
        ) : choices ? (
          <>
            <p>Several projects share this name. Choose a version to download.</p>
            {choices.map((v) => (
              <button
                className="outline-btn"
                key={v.id}
                style={{ whiteSpace: 'normal', height: 'auto', padding: 12, marginTop: 10, lineHeight: 1.5 }}
                onClick={() => fromVersion(v, name).then(deliver).catch(fail)}
              >
                <Download size={16} />
                {caption(v)}
              </button>
            ))}
          </>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : (
          <p role="status">Looking for the project on this device…</p>
        )}
      </section>
    </main>
  )
}
