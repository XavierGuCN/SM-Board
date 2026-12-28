import { useEffect, useRef, useState } from 'react'
import {
  readFirstCanvas,
  deleteDraft,
  listVersions,
  loadCanvas,
  saveCanvas,
  saveVersions,
  updateVersion,
} from './versionStore'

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
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [writeFailed, setWriteFailed] = useState(false)
  const pending = useRef(Promise.resolve())
  const lastTab = useRef(null)
  const lock = useRef(false)
  const generation = useRef(0)
  const historyOpen = modal?.type === 'versions'
  const empty = !activeId && firstCanvas === null
  const entries = rows.filter((v) => v.projectId === projectId)

  // Only metadata is read until the user actually opens a tab. Invalidate a
  // late read when the user creates a tab before the initial read finishes.
  useEffect(() => {
    if (historyOpen) return
    const token = ++generation.current
    listVersions()
      .then((all) => {
        if (token !== generation.current) return
        setRows(all)
        setLoaded(true)
        if (activeId && !all.some((v) => v.projectId === projectId && v.id === activeId)) {
          // An entry can be removed in another window while this editor is closed.
          activate(0, doc, { name: 'Recovered canvas', starred: false })
          notify('Version removed. Your changes are in a recovered canvas.')
        }
      })
      .catch(() => {
        /* The editor is still usable without IndexedDB. */
      })
    return () => {
      generation.current++
    }
  }, [projectId, historyOpen, activeId])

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
  function add(sourceId = activeId) {
    if (empty) return
    run(async () => {
      await flush()
      const source = sourceId === activeId ? doc : await read(sourceId)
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
      const index = available.findIndex((v) => v.id === activeId)
      // The first canvas sits to the right of all named versions.
      id = entry.id === 0 ? available.at(-1)?.id : (available[index + 1]?.id ?? available[index - 1]?.id)
      if (id == null && first !== null) id = 0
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
  function submit(name) {
    const { entry, type } = modal.action
    run(async () => {
      if (type === 'delete') await remove(entry)
      else await patch(entry, { name })
      close()
    }, true)
  }
  return {
    props: {
      entries,
      firstCanvas,
      activeId,
      busy,
      onSelect: select,
      onAction: action,
      onHistory: () => popup('versions'),
      onAdd: () => add(),
    },
    remove,
    submit,
    busy,
    error,
    writeFailed,
    loaded,
  }
}
