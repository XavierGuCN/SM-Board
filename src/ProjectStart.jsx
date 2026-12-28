import React, { useState } from 'react'
import { FolderOpen, Plus, SquarePlus } from 'lucide-react'
import './project-start.css'

function CanvasMark() {
  return (
    <svg width="140" height="76" viewBox="0 0 140 76" fill="none" aria-hidden="true">
      <g stroke="var(--muted)" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
        <path d="M70 23v14H29v12m41-12h41v12" />
        <path d="m25 46 4 4 4-4m74 0 4 4 4-4" />
        <circle cx="70" cy="37" r="2" fill="var(--muted)" />
        <rect x="5" y="53" width="48" height="21" rx="3" fill="var(--panel)" />
        <rect x="87" y="53" width="48" height="21" rx="3" fill="var(--panel)" />
      </g>
      <rect x="46" y="1" width="48" height="23" rx="3" fill="var(--accent)" />
      <path d="M58 12.5h24" stroke="var(--on-accent)" strokeWidth="2" strokeLinecap="round" />
      <path d="M18 63.5h22m60 0h22" stroke="var(--border)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

export default function ProjectStart({ create, open, busy, defaultName }) {
  const [customName, setName] = useState(null)
  const name = customName ?? defaultName
  const title = name.trim()
  const requested = customName === null ? undefined : title
  return (
    <main className="project-start" inert={busy}>
      <section className="empty-board" aria-labelledby="project-start-title">
        <CanvasMark />
        <h2 id="project-start-title">Create your first canvas</h2>
        <form
          id="create-first-canvas"
          onSubmit={(event) => {
            event.preventDefault()
            if (title) create(requested)
          }}
        >
          <label className="stack">
            Canvas name
            <input
              className="field"
              maxLength={128}
              value={name}
              onFocus={(event) => event.target.select()}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className="start-actions">
            <button className="primary" disabled={!title}>
              <Plus size={17} />
              Create canvas
            </button>
            <button
              className="outline-btn"
              type="button"
              title="Create a canvas with its first state"
              disabled={!title}
              onClick={() => create(requested, true)}
            >
              <SquarePlus size={16} />
              Add state
            </button>
          </div>
        </form>
        <div className="empty-actions">
          <span>or</span>
          <button className="outline-btn secondary-action" onClick={open}>
            <FolderOpen size={16} />
            Import project
          </button>
        </div>
      </section>
    </main>
  )
}
