import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  ArrowRightLeft,
  Check,
  ChevronRight,
  Download,
  FileDown,
  GitCompareArrows,
  History,
  List,
  PanelsTopLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import {
  exportHistory,
  listVersions,
  loadCanvas,
  loadVersions,
  saveVersions,
  updateVersion,
} from './versionStore'
import { exportProject } from './files'
import { compareVersions } from './versionDiff'
import VersionGraph from './VersionGraph'
import './version-history.css'

const day = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
const clock = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})
const stamp = (time) => day.format(time) + ' ' + clock.format(time)
const changes = { added: 'Added', removed: 'Removed', changed: 'Changed' }

function IconButton({ icon: Icon, label, title, active, ...props }) {
  return (
    <button type="button" className="small-icon" aria-label={label} title={title || label} {...props}>
      <Icon size={16} fill={active ? 'currentColor' : 'none'} />
    </button>
  )
}

function useDialog() {
  const ref = useRef()
  useLayoutEffect(() => {
    const element = ref.current
    element.showModal()
    return () => element.close()
  }, [])
  return ref
}

export function VersionAction({ action, cancel, submit, busy, error }) {
  const ref = useDialog()
  const [name, setName] = useState(action.entry.name)
  const renaming = action.type === 'rename'
  const deleting = action.type === 'delete'
  const title = renaming ? 'Rename version' : deleting ? 'Delete version' : 'Restore version'
  const timestamp = action.entry.time == null ? '' : ' (' + stamp(action.entry.time) + ')'
  const deleteHint = action.last
    ? 'This permanently deletes the last canvas. The project will stay open on its start page.'
    : action.active
      ? 'This permanently deletes the canvas and opens a neighboring one.'
      : 'This permanently deletes the canvas. Your current canvas will stay the same.'
  useLayoutEffect(() => {
    if (renaming) ref.current.querySelector('input').select()
  }, [])
  return (
    <dialog
      className="sf-dialog"
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (!busy) cancel()
      }}
    >
      <div>
        <div className="dialog-title">
          <h2>{title}</h2>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy) submit(name.trim())
          }}
        >
          {renaming ? (
            <label className="stack">
              New version name
              <input
                className="field"
                type="text"
                maxLength={128}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          ) : (
            <p className="helper">
              {deleting ? 'Delete' : 'Restore'} “{name}”{timestamp}?{' '}
              {deleting
                ? deleteHint
                : action.empty
                  ? 'SM Board will open this saved canvas. You can undo the restore.'
                  : 'SM Board will save the current canvas as a version before restoring this one. You can undo the restore.'}
            </p>
          )}
          {error && (
            <p className="vh-error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="button" className="outline-btn" onClick={cancel} disabled={busy}>
              Cancel
            </button>
            <button
              className={deleting ? 'outline-btn vh-delete-confirm' : 'primary'}
              disabled={busy || !name.trim()}
            >
              {renaming ? 'Rename' : deleting ? 'Delete' : 'Restore'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  )
}

function Timeline({ entries, base, pick, edit, busy, starred, setStarred }) {
  const [ascending, setAscending] = useState(false)
  const list = useRef()
  const filtered = starred ? entries.filter((v) => v.starred) : entries
  const visible = ascending ? [...filtered].reverse() : filtered
  useLayoutEffect(() => {
    const item = list.current?.querySelector('.selected')
    if (item) item.scrollIntoView({ block: 'nearest' })
  }, [base, ascending])
  return (
    <>
      <div className="vh-filters">
        <span>
          {starred ? 'Starred' : 'All versions'} <b>{visible.length}</b>
        </span>
        <button aria-pressed={starred} aria-label="Starred only" onClick={() => setStarred(!starred)}>
          <Star size={14} fill={starred ? 'currentColor' : 'none'} />
          Starred only
        </button>
        <IconButton
          icon={ascending ? ArrowUpWideNarrow : ArrowDownWideNarrow}
          label={ascending ? 'Newest first' : 'Oldest first'}
          onClick={() => setAscending(!ascending)}
        />
      </div>
      <div className="version-list" role="list" aria-label="Saved versions" ref={list}>
        {!visible.length && (
          <div className="vh-empty-list">{starred ? 'No starred versions' : 'No saved versions'}</div>
        )}
        {visible.map((v, index) => {
          const selected = base === v.id
          const date = day.format(v.time)
          const newDay = !index || date !== day.format(visible[index - 1].time)
          return (
            <React.Fragment key={v.id}>
              {newDay && <h3>{date}</h3>}
              <li className={selected ? 'selected' : ''}>
                <button
                  className="vh-view"
                  title={v.name}
                  aria-label={'View version ' + v.name}
                  aria-pressed={selected}
                  onClick={() => pick(v.id)}
                >
                  <strong>{v.name}</strong>
                  <time dateTime={new Date(v.time).toISOString()}>{clock.format(v.time)}</time>
                </button>
                <IconButton
                  label={'Rename ' + v.name}
                  title="Rename"
                  icon={Pencil}
                  onClick={() => edit('rename', v)}
                  disabled={busy}
                />
                <IconButton
                  label={(v.starred ? 'Unstar ' : 'Star ') + v.name}
                  title={v.starred ? 'Unstar' : 'Star'}
                  active={v.starred}
                  icon={Star}
                  onClick={() => edit('star', v)}
                  disabled={busy}
                />
              </li>
            </React.Fragment>
          )
        })}
      </div>
    </>
  )
}

function VersionSelect({ label, value, options, change }) {
  return (
    <label className="vh-select">
      <span>{label}</span>
      <select
        aria-label={label}
        className="field"
        value={value.id}
        onChange={(e) => change(Number(e.target.value))}
        title={value.name + (value.id ? ' · ' + stamp(value.time) : '')}
      >
        {options.map((v) => (
          <option key={v.id} value={v.id}>
            {(v.starred ? '★ ' : '') + v.name + (v.id ? ' · ' + stamp(v.time) : '')}
          </option>
        ))}
      </select>
    </label>
  )
}

function Value({ value, other }) {
  if (value == null) return <span className="vh-none">—</span>
  if (value === '') return <span className="vh-none">Empty string</span>
  // A one-bit change in a long condition should be easy to locate. Keep
  // the original text selectable and never split a Unicode code point.
  if (other && (value[0] === other[0] || value.at(-1) === other.at(-1))) {
    const a = Array.from(value)
    const b = Array.from(other)
    const length = Math.min(a.length, b.length)
    let start = 0,
      tail = 0
    while (start < length && a[start] === b[start]) start++
    while (tail < length - start && a.at(-1 - tail) === b.at(-1 - tail)) tail++
    const end = a.length - tail
    if (end > start && end - start < a.length) {
      return (
        <span className="vh-value">
          {a.slice(0, start).join('')}
          <mark>{a.slice(start, end).join('')}</mark>
          {a.slice(end).join('')}
        </span>
      )
    }
  }
  return <span className="vh-value">{value}</span>
}

function Diff({ items }) {
  const [filter, setFilter] = useState('')
  const [limit, setLimit] = useState(80)
  const sections = [...new Set(items.map((item) => item.section))]
  const visible = filter ? items.filter((item) => item.section === filter) : items
  return (
    <div className="version-diff">
      <div className="vh-summary">
        {Object.entries(changes).map(([kind, text]) => (
          <span key={kind}>
            {text} <b>{items.filter((i) => i.kind === kind).length}</b>
          </span>
        ))}
        <select
          className="field"
          aria-label="Filter by type"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value)
            setLimit(80)
          }}
        >
          <option value="">All types</option>
          {sections.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <div className="vh-diff-scroll" key={filter}>
        {visible.slice(0, limit).map((item, i) => (
          <details key={i} open>
            <summary>
              <ChevronRight size={15} />
              <span className={'vh-kind ' + item.kind}>{changes[item.kind]}</span>
              <span>{item.section}</span>
              <strong>{item.title}</strong>
            </summary>
            <table aria-label={item.title}>
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Base version</th>
                  <th>Compare with</th>
                </tr>
              </thead>
              <tbody>
                {item.fields.map((field, j) => (
                  <tr key={j}>
                    <th scope="row">
                      {field.label}
                      {field.detail && <small className="vh-detail">{field.detail}</small>}
                    </th>
                    <td>
                      <Value value={field.before} other={field.after} />
                    </td>
                    <td>
                      <Value value={field.after} other={field.before} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        ))}
        {visible.length > limit && (
          <button className="outline-btn" onClick={() => setLimit(limit + 80)}>
            Show more ({visible.length - limit} remaining)
          </button>
        )}
      </div>
    </div>
  )
}

function Comparison({ pair, base, target, entry, doc, edit, busy, graph, setGraph }) {
  const [before, after] = pair
  const { all: diff, behavior } = useMemo(() => compareVersions(before, after), [before, after])
  const [behaviorOnly, setBehaviorOnly] = useState(false)
  const snapshot = base.id ? before : after
  const identical = !diff.length
  return (
    <>
      {base !== target && (
        <div className="vh-tabs">
          <button aria-pressed={!graph} onClick={() => setGraph(false)}>
            <List size={16} />
            Changes<span>{diff.length}</span>
          </button>
          <button aria-pressed={graph} onClick={() => setGraph(true)}>
            <PanelsTopLeft size={16} />
            Diagrams
          </button>
          {graph && (
            <div className="vh-scope" role="group" aria-label="Comparison scope">
              <button aria-pressed={!behaviorOnly} onClick={() => setBehaviorOnly(false)}>
                All changes
              </button>
              <button aria-pressed={behaviorOnly} onClick={() => setBehaviorOnly(true)}>
                Behavior only
              </button>
            </div>
          )}
        </div>
      )}
      {base === target ? (
        <div className="vh-graph">
          <VersionGraph before={before} beforeName={entry.name} />
        </div>
      ) : graph ? (
        <div className="vh-graph">
          <VersionGraph
            items={behaviorOnly ? behavior : diff}
            identical={identical}
            before={before}
            after={after}
            beforeName={base.name}
            afterName={target.name}
          />
        </div>
      ) : identical ? (
        <div className="vh-identical">
          <p>
            <Check size={16} />
            No changes. Choose another version to compare.
          </p>
          <div className="vh-graph">
            <VersionGraph before={snapshot} beforeName={entry.name} />
          </div>
        </div>
      ) : (
        <Diff items={diff} />
      )}
      <div className="vh-actions">
        <div className="vh-action-name">
          <small>Selected version</small>
          <strong title={entry.name} className="truncate">
            {entry.name}
          </strong>
        </div>
        <IconButton
          label="Download version"
          title="Download project JSON for this version"
          icon={FileDown}
          onClick={() => exportProject(snapshot)}
        />
        <IconButton
          label="Delete version"
          title="Delete this version"
          icon={Trash2}
          onClick={() => edit('delete', entry)}
          disabled={busy}
        />
        <button
          className="outline-btn"
          onClick={() => edit('restore', entry)}
          disabled={busy || snapshot === doc || (identical && (before === doc || after === doc))}
        >
          <RotateCcw size={15} />
          Restore this version
        </button>
      </div>
    </>
  )
}

function Workspace({
  doc,
  entries,
  isCurrent,
  busy,
  run,
  create,
  edit,
  back,
  activeId,
  compareId,
  firstCanvas,
}) {
  const [graph, setGraph] = useState(false)
  const [showTimeline, setShowTimeline] = useState(false)
  const [name, setName] = useState('')
  const [left, setLeft] = useState(compareId ?? entries.find((v) => v.id !== activeId)?.id ?? entries[0]?.id)
  const [right, setRight] = useState(isCurrent ? activeId : entries[1]?.id)
  const [loaded, setLoaded] = useState(null)
  const [starred, setStarred] = useState(false)
  const draft = { id: 0, name: activeId ? 'Working draft' : 'Current canvas', ...firstCanvas }
  const options = isCurrent && firstCanvas !== null ? [draft, ...entries] : entries
  const base = options.find((v) => v.id === left) || entries[0] || options[0]
  const target =
    options.find((v) => v.id === right && v.id !== base.id) || options.find((v) => v.id !== base.id) || base
  const entry = base.id ? base : target
  const key = base.id + '-' + target.id
  const displayed = loaded?.key === key ? loaded : null
  useEffect(() => {
    if (!entry.id) return
    let ignore = false
    // The selected tab may have just changed. Compare against the live
    // document so the newest keystroke is included without a storage race.
    const select = async (id) => {
      if (isCurrent && id === activeId) return doc
      const snapshot = await loadCanvas(entry.projectId, id)
      if (!snapshot) throw Error('Canvas not found.')
      return snapshot
    }
    Promise.all([select(base.id), select(target.id)])
      .then((pair) => {
        if (!ignore) setLoaded({ key, pair })
      })
      .catch((e) => {
        if (!ignore) setLoaded({ key, error: e.message })
      })
    return () => {
      ignore = true
    }
  }, [key, doc, activeId])
  function select(id, fromBase) {
    if (fromBase) {
      setLeft(id)
      if (id === target.id) setRight(base.id)
    } else {
      setRight(id)
      if (id === base.id) setLeft(target.id)
    }
  }
  function submit(e) {
    e.preventDefault()
    if (busy) return
    run(async () => {
      const saved = await create(name.trim())
      setStarred(false)
      setName('')
      setLeft(saved.id)
      setRight(activeId)
    })
  }
  return (
    <div
      className={
        'vh-body' + (graph && base !== target ? ' diagrams' + (showTimeline ? '' : ' collapsed') : '')
      }
    >
      <aside className="vh-timeline">
        {isCurrent ? (
          <form className="vh-create" onSubmit={submit}>
            <input
              className="field"
              aria-label="Version name"
              value={name}
              placeholder="Version name"
              maxLength={128}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
            />
            <button disabled={busy} className="primary">
              <Plus size={16} />
              Save version
            </button>
          </form>
        ) : (
          <div className="vh-create">
            <button className="outline-btn" onClick={back}>
              Back to current project
            </button>
          </div>
        )}
        <Timeline
          entries={entries}
          base={entry.id}
          pick={(id) => {
            setLeft(id)
            setRight(isCurrent && id !== activeId ? activeId : options.find((v) => v.id !== id)?.id)
          }}
          edit={edit}
          busy={busy}
          starred={starred}
          setStarred={setStarred}
        />
      </aside>
      <section className="vh-compare">
        {entry.id ? (
          <>
            {base !== target && (
              <div className="vh-sides">
                {graph && (
                  <IconButton
                    label={showTimeline ? 'Hide version list' : 'Show version list'}
                    icon={showTimeline ? PanelLeftClose : PanelLeftOpen}
                    onClick={() => setShowTimeline((v) => !v)}
                  />
                )}
                <VersionSelect
                  label="Base version"
                  value={base}
                  options={options}
                  change={(id) => select(id, true)}
                />
                <IconButton
                  label="Swap versions"
                  icon={ArrowRightLeft}
                  onClick={() => {
                    setRight(base.id)
                    setLeft(target.id)
                  }}
                  disabled={base === target}
                />
                <VersionSelect
                  label="Compare with"
                  value={target}
                  options={options}
                  change={(id) => select(id, false)}
                />
              </div>
            )}
            {!displayed ? (
              <p className="vh-message">Loading version…</p>
            ) : displayed.error ? (
              <p role="alert" className="vh-message">
                {displayed.error}
              </p>
            ) : (
              <Comparison
                key={key}
                pair={displayed.pair}
                base={base}
                target={target}
                entry={entry}
                graph={graph}
                setGraph={setGraph}
                doc={doc}
                edit={edit}
                busy={busy}
              />
            )}
          </>
        ) : (
          <div className="vh-first">
            <h2 className="truncate" title={base.name}>
              {base.name}
            </h2>
            <p>
              {doc.states.length} {doc.states.length === 1 ? 'state' : 'states'} · {doc.transitions.length}{' '}
              {doc.transitions.length === 1 ? 'transition' : 'transitions'} · {doc.signals.length}{' '}
              {doc.signals.length === 1 ? 'output' : 'outputs'}
            </p>
            <div className="vh-graph">
              <VersionGraph before={doc} beforeName={firstCanvas?.name ?? doc.name} />
            </div>
            <p>Save a version to compare changes or restore it later.</p>
          </div>
        )}
      </section>
    </div>
  )
}

export default function VersionHistory({
  doc,
  close,
  restore,
  onDelete,
  activeId,
  compareId,
  firstCanvas,
  currentProjectOnly = false,
}) {
  const ref = useDialog()
  const [all, setAll] = useState(null)
  const [projectId, setProject] = useState(doc.projectId)
  const [missingDraft, setMissingDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [action, setAction] = useState(null)
  useEffect(() => {
    let ignore = false
    listVersions()
      .then((rows) => {
        // A local copy must never switch to another project's timeline or share key.
        if (!ignore) setAll(currentProjectOnly ? rows.filter((row) => row.projectId === doc.projectId) : rows)
      })
      .catch((e) => {
        if (!ignore) setError(e.message)
      })
    return () => {
      ignore = true
    }
  }, [currentProjectOnly, doc.projectId])
  const entries = all?.filter((v) => v.projectId === projectId) || []
  const projects = new Map([[doc.projectId, doc.name]])
  for (const v of all || []) {
    if (!projects.has(v.projectId)) projects.set(v.projectId, v.projectName + ' · ' + stamp(v.time))
  }
  const isCurrent = projectId === doc.projectId
  const empty = firstCanvas === null && activeId === 0
  function cancel() {
    setError('')
    setAction(null)
  }
  async function run(fn) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  function backup(versionsOnly = false) {
    run(async () => {
      const saved = await exportHistory(
        projectId,
        isCurrent ? doc : null,
        activeId,
        versionsOnly,
        isCurrent ? firstCanvas : undefined,
      )
      setMissingDraft(saved ? null : projectId)
    })
  }
  async function create(name) {
    const [v] = await saveVersions([{ doc, name }])
    setAll((list) => [v, ...list].sort((a, b) => b.time - a.time || b.id - a.id))
    return v
  }
  async function patch(entry, data) {
    const saved = await updateVersion(entry.id, data)
    setAll((list) => list.map((v) => (v.id === entry.id ? saved : v)))
  }
  function edit(type, entry) {
    if (type === 'star') return run(() => patch(entry, { starred: !entry.starred }))
    setError('')
    setAction({
      type,
      entry,
      active: isCurrent && entry.id === activeId,
      last: isCurrent && firstCanvas === null && entries.length === 1,
      empty,
    })
  }
  function submit(name) {
    run(async () => {
      const { type, entry } = action
      if (type === 'rename') await patch(entry, { name })
      if (type === 'delete') {
        await onDelete(entry, entries)
        setAll((list) => list.filter((v) => v.id !== entry.id))
        if (entries.length === 1) setProject(doc.projectId)
      }
      if (type === 'restore') {
        const [snapshot] = await loadVersions([entry.id])
        if (currentProjectOnly && snapshot.projectId !== doc.projectId)
          throw Error('This version belongs to another project.')
        if (!empty) await saveVersions([{ doc, name: 'Before restore · ' + clock.format(new Date()) }])
        restore(snapshot)
      }
      cancel()
    })
  }
  return (
    <dialog
      ref={ref}
      className="vh-dialog"
      aria-label="Version history"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (e.target === ref.current && !busy) close()
      }}
    >
      <div className="vh-shell">
        <header className="vh-header">
          <History size={20} />
          <h2>Version history</h2>
          <i className="split" />
          {projects.size > 1 ? (
            <select
              className="vh-project"
              aria-label="Local projects"
              disabled={busy}
              value={projectId}
              onChange={(e) => {
                setProject(e.target.value)
                setError('')
              }}
            >
              {Array.from(projects, ([id, title]) => (
                <option key={id} value={id}>
                  {title}
                  {id === doc.projectId ? ' (current project)' : ''}
                </option>
              ))}
            </select>
          ) : (
            <span className="truncate">{doc.name}</span>
          )}
          <div className="push" />
          {(entries.length > 0 || (isCurrent && firstCanvas !== undefined)) && (
            <button
              className="vh-backup"
              aria-label="Back up history"
              disabled={busy}
              title="Download the project and all versions as JSON. Open it with Import project."
              onClick={() => backup()}
            >
              <Download size={16} />
              <span>Back up history</span>
            </button>
          )}
          <IconButton label="Close" icon={X} onClick={close} disabled={busy} />
        </header>
        {!isCurrent && missingDraft === projectId && (
          <div className="vh-error" role="alert">
            No local draft was found. Open the project for a full backup, or use the latest saved version as
            the draft.
            <button className="vh-backup" disabled={busy} onClick={() => backup(true)}>
              <Download size={16} /> Back up versions only
            </button>
          </div>
        )}
        {error && !action && (
          <p role="alert" className="vh-error">
            {error}
          </p>
        )}
        {all && isCurrent && empty ? (
          <p className="vh-message">
            This project has no canvases.
            {projects.size > 1
              ? ' Select a project above to browse its history.'
              : ' Add a canvas to start a version history.'}
          </p>
        ) : all && !entries.length && (!isCurrent || firstCanvas === null) ? (
          <p className="vh-message">No saved versions. Reopen version history to refresh the list.</p>
        ) : all ? (
          <Workspace
            key={projectId + '-' + activeId}
            activeId={isCurrent ? activeId : 0}
            compareId={isCurrent ? compareId : undefined}
            firstCanvas={firstCanvas}
            doc={doc}
            entries={entries}
            isCurrent={isCurrent}
            busy={busy}
            run={run}
            create={create}
            edit={edit}
            back={() => setProject(doc.projectId)}
          />
        ) : (
          !error && <p className="vh-message">Loading local versions…</p>
        )}
        <footer className="vh-footer">
          <GitCompareArrows size={15} />
          <span>Versions are stored in this browser. Use “Back up history” to take them with you.</span>
        </footer>
      </div>
      {action && <VersionAction action={action} busy={busy} cancel={cancel} submit={submit} error={error} />}
    </dialog>
  )
}
