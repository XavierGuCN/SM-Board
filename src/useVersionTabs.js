import { useEffect, useRef, useState } from 'react'
import {
  readFirstCanvas,
  defaultVersionName,
  getNextVersionNumber,
  reserveVersionNumber,
  versionNumber,
  getTabOrder,
  saveTabOrder,
  orderedTabs,
  deleteDraft,
  listVersions,
  loadCanvas,
  saveCanvas,
  saveVersions,
  updateVersion,
} from './versionStore'
import { blank } from './model'

// ID 0 is the original canvas, if present. A project with no canvas also
// uses 0 as its idle selection but must never write or reopen a draft.
// The working document in localStorage always mirrors the tab on screen.
export function useVersionTabs({
  doc,
  activeId,
  firstCanvas,
  setFirstCanvas,
  popup,
  modal,
  close,
  notify,
  activate,
  discard,
  currentWorkspace,
}) {
  const { projectId } = doc
  const [rows, setRows] = useState([])
  const [metadata, setMetadata] = useState(null)
  const loaded = metadata?.projectId === projectId
  const order = loaded ? metadata.order : []
  const nextNumber = loaded ? metadata.next : null
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [writeFailed, setWriteFailed] = useState(false)
  const pending = useRef(Promise.resolve())
  const pendingRename = useRef(null)
  const lastTab = useRef(null)
  const lock = useRef(false)
  const generation = useRef(0)
  const historyOpen = modal?.type === 'versions'
  const empty = !activeId && firstCanvas === null
  const starting = empty && !nextNumber
  const entries = rows.filter((v) => v.projectId === projectId)
  const tabs = orderedTabs(entries, firstCanvas, order)

  // Only metadata is read until the user actually opens a tab. Invalidate a
  // late read when the user creates a tab before the initial read finishes.
  useEffect(() => {
    if (historyOpen) return
    const token = ++generation.current
    Promise.all([listVersions(), getTabOrder(projectId), empty ? getNextVersionNumber(projectId) : null])
      .then(([all, order, next]) => {
        if (token !== generation.current) return
        setRows(all)
        setMetadata({ projectId, order, next })
        if (activeId && !all.some((v) => v.projectId === projectId && v.id === activeId)) {
          // An entry can be removed in another window while this editor is closed.
          activate(0, doc, { name: 'Recovered canvas', starred: false })
          notify('Version removed. Your changes are in a recovered canvas.')
        }
      })
      .catch(() => {
        // Keep single-canvas editing available without IndexedDB.
        if (token === generation.current) setMetadata({ projectId, order: [], next: 1 })
      })
    return () => {
      generation.current++
    }
  }, [projectId, historyOpen, activeId, empty])

  // The original canvas lives in the workspace instead of the entries store.
  // Count it once, including when a standalone named canvas is imported.
  const firstNumber = firstCanvas ? Math.max(nextNumber ?? 1, versionNumber(firstCanvas.name)) : 0
  useEffect(() => {
    if (firstNumber) reserveVersionNumber(projectId, firstNumber).catch(() => {})
  }, [projectId, firstNumber])

  function newFirstCanvas(name) {
    return readFirstCanvas({ name: name ?? defaultVersionName(nextNumber ?? 1), starred: false })
  }

  function reorder(ids) {
    run(async () => {
      if (!(await saveTabOrder(projectId, ids, currentWorkspace)))
        throw Error('This project changed in another tab. Reload it before reordering canvases.')
      setMetadata((previous) => ({ ...previous, order: ids }))
    })
  }

  // Serialize tab writes. Switching waits for this queue so a fast edit and
  // click cannot read a stale snapshot or write to the destination tab.
  function write(guard) {
    const save = () => saveCanvas(projectId, activeId, doc, guard)
    const task = pending.current.then(save, save)
    pending.current = task
    return task
  }
  useEffect(() => {
    const previous = lastTab.current
    lastTab.current = activeId
    setWriteFailed(false)
    // A switch has just read or created this snapshot. Only edits and
    // recovering the last local document on page load need a write.
    if (!activeId || (previous !== null && previous !== activeId)) return
    const task = write(previous === null ? currentWorkspace : undefined)
    task.catch((err) => {
      if (pending.current === task) {
        setWriteFailed(true)
        notify('Could not sync the version. ' + err.message)
      }
    })
  }, [doc, activeId])

  async function run(fn, inDialog = false) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (err) {
      if (inDialog) setError(err.message)
      else notify(err.message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  async function flush() {
    if (!activeId || writeFailed) await write()
    else await pending.current
    await pendingRename.current
  }
  async function read(id) {
    const next = await loadCanvas(projectId, id)
    if (!next) throw Error('Could not open the working draft. Your current version is safe.')
    return next
  }
  function select(id) {
    if (id === activeId || (!id && firstCanvas === null)) return
    run(async () => {
      await flush()
      activate(id, await read(id))
    })
  }
  function add(sourceId) {
    if (empty) return
    run(async () => {
      await flush()
      // Only Duplicate has a source. ID 0 is a valid source as well.
      const source =
        sourceId === undefined
          ? { ...blank(doc.name), projectId }
          : sourceId === activeId
            ? doc
            : await read(sourceId)
      const [entry] = await saveVersions([{ doc: source }])
      setRows((list) => [entry, ...list])
      activate(entry.id, source)
    })
  }
  async function patch(entry, fields) {
    if (entry.id === 0) {
      setFirstCanvas(readFirstCanvas({ name: entry.name, starred: !!entry.starred, ...fields }))
      return
    }
    const saved = await updateVersion(entry.id, fields)
    setRows((list) => list.map((v) => (v.id === entry.id ? saved : v)))
  }
  async function remove(entry, available = entries) {
    if (!currentWorkspace())
      throw Error('This project changed in another tab. Reload it before deleting a canvas.')
    const deletingActive = activeId === entry.id
    const first = entry.id === 0 ? null : firstCanvas
    let next, id
    if (deletingActive) {
      const visible = orderedTabs(available, firstCanvas, order)
      const index = visible.findIndex((v) => v.id === activeId)
      id = visible[index + 1]?.id ?? visible[index - 1]?.id
      await pending.current.catch(() => {})
      if (id != null) next = await read(id)
    }
    if (entry.id === 0) {
      await deleteDraft(projectId)
      if (!deletingActive) setFirstCanvas(null)
    } else {
      await updateVersion(entry.id, null)
      setRows((list) => list.filter((v) => v.id !== entry.id))
    }
    if (deletingActive) {
      activate(id ?? 0, next, first)
      if (!next) close()
    }
    discard(entry.id)
  }
  function action(type, entry) {
    if (type === 'copy') return add(entry.id)
    if (type === 'diff') return popup('versions', { compareId: entry.id })
    if (type === 'star') return run(() => patch(entry, { starred: !entry.starred }))
    setError('')
    popup('tab-action', {
      action: {
        type,
        entry,
        active: entry.id === activeId,
        last: entries.length + Number(firstCanvas !== null) === 1,
      },
    })
  }
  function rename(entry, name) {
    // Blur can be the start of a click on a different canvas. Keep the bar
    // interactive and let the next switch wait for the metadata write.
    pendingRename.current = patch(entry, { name }).catch((err) => notify(err.message))
    return pendingRename.current
  }
  function submit() {
    run(async () => {
      await remove(modal.action.entry)
      close()
    }, true)
  }
  return {
    props: {
      tabs,
      onReorder: reorder,
      activeId,
      busy: busy || starting,
      onSelect: select,
      onAction: action,
      onRename: rename,
      onHistory: () => popup('versions'),
      onAdd: () => add(),
    },
    remove,
    newFirstCanvas,
    defaultName: defaultVersionName(nextNumber ?? 1),
    submit,
    busy,
    error,
    writeFailed,
    loaded,
    starting,
  }
}
