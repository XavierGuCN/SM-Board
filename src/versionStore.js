import { download, parseProject, readFsmSettings } from './files.js'
import { blank, uid } from './model.js'
import { sameProject } from './projectFiles.js'
import { readShape } from './shapes.js'
import { findWorkspace } from './workspaceStorage.js'

export const HISTORY_FORMAT = 'StateFlow.history.v1'
const MAX_BACKUP = 128 * 1024 * 1024
const unavailable = 'Local version history is unavailable. Allow site storage in your browser and try again.'

export function identify(doc) {
  return doc.projectId ? doc : { ...doc, projectId: uid() }
}

// Older timelines always have an unnamed draft. An explicit null means the
// slot has been removed, even when the project still has named versions.
export function readFirstCanvas(value) {
  if (value === undefined || value === null) return value
  if (
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== 2 ||
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    value.name.length > 128 ||
    /[\x00-\x1f\x7f-\x9f\u2028\u2029\uD800-\uDFFF]/u.test(value.name) ||
    typeof value.starred !== 'boolean'
  )
    throw Error('Invalid first canvas details.')
  return { name: value.name.trim(), starred: value.starred }
}

function checkActiveCanvas(project, count, active, firstCanvas) {
  if (!Number.isSafeInteger(active) || active < 0 || active > count) throw Error('Invalid active canvas.')
  if (firstCanvas !== null) return
  // A project without its first canvas still needs a name for the library.
  // Permit only the blank placeholder and its normalized JSON equivalent.
  if (
    (count && !active) ||
    !sameProject(
      { useStateOrder: false, showBlocks: true, ...project },
      { useStateOrder: false, showBlocks: true, ...blank(project.name), projectId: project.projectId },
    )
  )
    throw Error('The removed first canvas cannot be active or contain project data.')
}

// Keep the timeline light. Fetch full snapshots only for the chosen pair,
// and commit the snapshot and its entry together, including on import.
function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('stateflow.versions', 1)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('entries', { keyPath: 'id', autoIncrement: true })
      db.createObjectStore('snapshots')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function access(mode, execute) {
  let db
  try {
    db = await openDB()
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(['entries', 'snapshots'], mode)
      let result
      tx.onabort = () => reject(tx.error || Error('A version has changed. Reopen version history.'))
      tx.oncomplete = () => resolve(result)
      try {
        execute(tx.objectStore('entries'), tx.objectStore('snapshots'), (value) => {
          result = value
        })
      } catch (error) {
        tx.abort()
        reject(error)
      }
    })
  } catch (error) {
    if (error.name === 'QuotaExceededError')
      throw Error('Browser storage is full. Back up your history before freeing up space.')
    if (error.name === 'Error') throw error
    throw Error(unavailable)
  } finally {
    db?.close()
  }
}

export function listVersions() {
  return access('readonly', (entries, _, done) => {
    const request = entries.getAll()
    request.onsuccess = () => done(request.result.sort((a, b) => b.time - a.time || b.id - a.id))
  })
}

function read(store, key, receive, optional = false) {
  const request = store.get(key)
  request.onsuccess = () => {
    if (request.result === undefined && !optional) return store.transaction.abort()
    receive(request.result)
  }
}

// IndexedDB returns independent copies. Upgrade their display settings in
// memory just as parseProject does for imported projects and local drafts.
function upgradeDisplay(doc) {
  if (doc?.encoding !== undefined || doc?.lintIgnores !== undefined)
    readFsmSettings(doc, new Set(doc.states.map((state) => state.id)))
  for (const state of doc?.states ?? []) {
    state.shape = readShape(state.shape) ?? 'rect'
    delete state.hiddenSignals
  }
  return doc
}

function readSnapshots(store, ids) {
  const docs = []
  ids.forEach((id, i) =>
    read(store, id, (doc) => {
      docs[i] = upgradeDisplay(doc)
    }),
  )
  return docs
}

export function loadVersions(ids) {
  return access('readonly', (_, snapshots, done) => done(readSnapshots(snapshots, ids)))
}

// Numeric keys remain the original v1 snapshot IDs. These two string keys
// never appear in the timeline or clash with an auto-incremented entry.
const counterKey = (projectId) => 'counter:' + projectId
const draftKey = (projectId) => 'draft:' + projectId
const pad = (n) => String(n).padStart(2, '0')
export function defaultVersionName(number, time = Date.now()) {
  const d = new Date(time)
  return 'V' + pad(number) + ' ' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

function versionNumber(name) {
  const n = Number(/^V(\d+)(?:\s|$)/i.exec(name)?.[1])
  return Number.isSafeInteger(n) && n < Number.MAX_SAFE_INTEGER ? n : 0
}

// The first mutation of a pre-tab project seeds the counter from metadata
// only. Keeping the high-water mark even after deletion prevents reuse.
function withCounter(entries, snapshots, projectId, apply) {
  const key = counterKey(projectId)
  const run = (last) => snapshots.put(apply(last), key)
  read(
    snapshots,
    key,
    (last) => {
      if (last !== undefined) return run(last)
      const request = entries.getAll()
      request.onsuccess = () => {
        let count = 0
        let highest = 0
        for (const row of request.result) {
          if (row.projectId !== projectId) continue
          highest = Math.max(highest, ++count, versionNumber(row.name))
        }
        run(highest)
      }
    },
    true,
  )
}

function insertVersion(entries, snapshots, info, doc, receive) {
  const request = entries.add(info)
  request.onsuccess = () => {
    const id = request.result
    snapshots.add(doc, id)
    receive({ ...info, id })
  }
}

export function saveVersions(versions) {
  return access('readwrite', (entries, snapshots, done) => {
    const created = []
    done(created)
    const groups = new Map()
    versions.forEach(({ doc }, i) => {
      if (typeof doc.projectId !== 'string' || !doc.projectId.trim()) throw Error('Invalid project ID')
      if (!groups.has(doc.projectId)) groups.set(doc.projectId, [])
      groups.get(doc.projectId).push(i)
    })
    for (const [projectId, indexes] of groups) {
      withCounter(entries, snapshots, projectId, (last) => {
        let highest = last
        for (const i of indexes) {
          const { doc, starred = false, time = Date.now(), counter = 0 } = versions[i]
          const name = versions[i].name?.trim() || defaultVersionName(highest + 1, time)
          last++
          highest = Math.max(highest, last, versionNumber(name), counter)
          const info = { projectId, projectName: doc.name, name, starred, time }
          insertVersion(entries, snapshots, info, doc, (row) => {
            created[i] = row
          })
        }
        return highest
      })
    }
  })
}

export function updateVersion(id, patch) {
  return access('readwrite', (entries, snapshots, done) => {
    read(entries, id, (entry) => {
      // Seed legacy numbering before removing or replacing a name.
      withCounter(entries, snapshots, entry.projectId, (last) => {
        if (!patch) {
          snapshots.delete(id)
          entries.delete(id)
        } else {
          const updated = { ...entry, ...patch }
          entries.put(updated)
          done(updated)
        }
        return Math.max(last, versionNumber(patch?.name))
      })
    })
  })
}

// Validate identity and access the snapshot in the same transaction. In
// particular, a late autosave cannot re-create a deleted version.
function canvasKey(entries, projectId, id, use) {
  if (typeof projectId !== 'string' || !projectId.trim() || !Number.isSafeInteger(id) || id < 0)
    throw Error('Invalid project or version ID')
  if (id === 0) return use(draftKey(projectId))
  read(entries, id, (entry) => {
    if (entry.projectId !== projectId) return entries.transaction.abort()
    use(id, entry)
  })
}

export function saveCanvas(projectId, id, doc, currentWorkspace) {
  return access('readwrite', (entries, snapshots) => {
    if (doc.projectId !== projectId) throw Error('This canvas belongs to another project.')
    canvasKey(entries, projectId, id, (key, entry) => {
      // A delayed recovery on page load must not rewind an entry that
      // another tab already owns. Check just before writing, inside the transaction.
      if (currentWorkspace && !currentWorkspace()) return
      if (entry && entry.projectName !== doc.name) entries.put({ ...entry, projectName: doc.name })
      snapshots.put(doc, key)
    })
  })
}

export function deleteDraft(projectId) {
  return access('readwrite', (_, snapshots) => {
    if (typeof projectId !== 'string' || !projectId.trim()) throw Error('Invalid project ID')
    snapshots.delete(draftKey(projectId))
  })
}

export function loadCanvas(projectId, id) {
  return access('readonly', (entries, snapshots, done) => {
    canvasKey(entries, projectId, id, (key) => {
      read(
        snapshots,
        key,
        (doc) => {
          if (doc && doc.projectId !== projectId) return snapshots.transaction.abort()
          done(upgradeDisplay(doc) ?? null)
        },
        id === 0,
      )
    })
  })
}

// Capture a single project at one IndexedDB revision. A live tab can contain
// newer text than its queued autosave. Never include file handles or IDs from
// other projects in the returned backup.
export async function captureTimeline(doc, activeId = 0, backupProjectId, firstCanvas) {
  const projectId = doc?.projectId ?? backupProjectId
  if (!projectId) throw Error('This project has no local identity.')
  firstCanvas = readFirstCanvas(firstCanvas)
  const data = await access('readonly', (entries, snapshots, done) => {
    function collect(rows) {
      const result = {
        rows,
        docs: readSnapshots(
          snapshots,
          rows.map((row) => row.id),
        ),
      }
      read(
        snapshots,
        counterKey(projectId),
        (n) => {
          result.counter = n
        },
        true,
      )
      if (activeId && firstCanvas !== null)
        read(
          snapshots,
          draftKey(projectId),
          (draft) => {
            result.draft = upgradeDisplay(draft)
          },
          true,
        )
      done(result)
    }
    const request = entries.getAll()
    request.onsuccess = () => {
      const rows = request.result
        .filter((row) => row.projectId === projectId)
        .sort((a, b) => a.time - b.time || a.id - b.id)
      if (!backupProjectId && rows.length > 1024) return done(null)
      collect(rows)
    }
  })
  if (!data) throw Error('Cloud storage supports up to 1,024 versions per project.')
  if (!doc && !data.rows.length) throw Error('There are no saved versions left. Reopen version history.')
  const active = activeId ? data.rows.findIndex((row) => row.id === activeId) + 1 : 0
  if (activeId && !active) throw Error('This version was removed. Open the draft and try again.')
  if (activeId && firstCanvas !== null && !data.draft)
    throw Error('The working draft is missing. Open the project and check its history.')
  // For an explicitly requested versions-only archive, the latest saved
  // version is the starting canvas on import. Never claim it is a live draft.
  const project =
    firstCanvas === null
      ? { ...blank(doc.name), projectId }
      : activeId
        ? data.draft
        : (doc ?? data.docs.at(-1))
  checkActiveCanvas(project, data.rows.length, active, firstCanvas)
  const versions = data.rows.map(({ id, name, time, starred }, i) => ({
    name,
    time,
    starred,
    doc: id === activeId ? doc : data.docs[i],
  }))
  if (project.projectId !== projectId || versions.some((row) => row.doc.projectId !== projectId))
    throw Error('Some versions belong to another project. Backup stopped.')
  const counter = versions.reduce(
    (n, row) => Math.max(n, versionNumber(row.name)),
    Math.max(data.counter ?? 0, versions.length),
  )
  return {
    format: HISTORY_FORMAT,
    project,
    versions,
    active,
    counter,
    ...(firstCanvas === undefined ? {} : { firstCanvas }),
  }
}

// Only call with a newly generated project ID. Publish its recovery slot when
// all numeric IDs are known. A storage quota error aborts the entire import.
export function restoreTimeline({ project, versions, active, counter, firstCanvas }, publish) {
  const { projectId } = project
  let failure
  return access('readwrite', (entries, snapshots) => {
    if (firstCanvas !== null) snapshots.add(project, draftKey(projectId))
    snapshots.add(counter, counterKey(projectId))
    const finish = (id) => {
      try {
        publish(id)
      } catch (err) {
        failure = err
        snapshots.transaction.abort()
      }
    }
    let current = 0
    if (!versions.length) finish(current)
    versions.forEach(({ name, time, starred, doc }, i) => {
      const info = { projectId, projectName: doc.name, name, time, starred }
      insertVersion(entries, snapshots, info, doc, (row) => {
        if (active === i + 1) current = row.id
        if (i === versions.length - 1) finish(current)
      })
    })
  }).catch((err) => {
    throw failure ?? err
  })
}

// Include the original draft and the live active tab independently.
export async function exportHistory(projectId, doc, activeId, versionsOnly = false, firstCanvas) {
  // The open tab lives in localStorage and may be ahead of IndexedDB. Only
  // replace that tab, never the draft when a named version is open.
  const slot = doc || versionsOnly ? null : findWorkspace(projectId)
  if (!doc && !slot && !versionsOnly) return false
  if (slot) {
    doc = parseProject(slot.raw)
    activeId = slot.activeId
    firstCanvas = JSON.parse(slot.raw)._firstCanvas
  }
  if (doc && doc.projectId !== projectId) throw Error('The project changed. Reopen version history.')
  const timeline = await captureTimeline(
    doc,
    versionsOnly ? 0 : activeId,
    projectId,
    versionsOnly ? undefined : firstCanvas,
  )
  if (slot) {
    // Check the exact revision again after the asynchronous snapshot read.
    const latest = findWorkspace(projectId)
    if (latest?.key !== slot.key || latest.raw !== slot.raw)
      throw Error('The project changed during backup. Open it and try again.')
  }
  // Unmodified legacy projects historically reopen on their draft.
  if (timeline.firstCanvas === undefined) delete timeline.active
  const blob = new Blob([JSON.stringify(timeline)], {
    type: 'application/json;charset=utf-8',
  })
  if (blob.size > MAX_BACKUP) throw Error('The backup exceeds 128 MB. Download individual versions instead.')
  download(blob, timeline.project.name + (versionsOnly ? '-versions.json' : '-history.json'))
  return true
}

function checkVersion(v, index) {
  if (
    typeof v?.name !== 'string' ||
    !v.name.trim() ||
    v.name.length > 128 ||
    /[\x00-\x1f]/.test(v.name) ||
    !Number.isSafeInteger(v.time) ||
    v.time < 0 ||
    v.time > 8640000000000000 ||
    typeof v.starred !== 'boolean'
  ) {
    throw Error('Invalid version record at position ' + (index + 1))
  }
}

// Private backups address their active tab by array position, never by an ID
// from another browser. Reject metadata not needed to reconstruct that tab.
export function checkTimeline(data) {
  if (
    data?.format !== HISTORY_FORMAT ||
    Object.keys(data).length !== (data.firstCanvas === undefined ? 5 : 6) ||
    !data.project ||
    !Array.isArray(data.versions) ||
    data.versions.length > 1024 ||
    !Number.isSafeInteger(data.counter) ||
    data.counter < data.versions.length ||
    data.counter >= Number.MAX_SAFE_INTEGER - 1
  )
    throw Error('Invalid project history or more than 1,024 versions.')
  checkActiveCanvas(data.project, data.versions.length, data.active, readFirstCanvas(data.firstCanvas))
  data.versions.forEach((v, i) => {
    checkVersion(v, i)
    if (
      Object.keys(v).length !== 4 ||
      !v.doc ||
      versionNumber(v.name) > data.counter ||
      /[\uD800-\uDFFF]/u.test(v.name)
    )
      throw Error('Invalid version record at position ' + (i + 1))
  })
}

export async function readProjectFile(file) {
  if (file.size > MAX_BACKUP)
    throw Error('The file is too large. Projects can be up to 16 MB and backups up to 128 MB.')
  const raw = (await file.text()).replace(/^\uFEFF/, '')
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw Error('Invalid JSON. Choose a valid project file.')
  }
  if (data?.format !== HISTORY_FORMAT) {
    if (file.size > 16 * 1024 * 1024) throw Error('The file exceeds 16 MB.')
    const next = identify(parseProject(raw))
    if (data.canvas === undefined) return { next }
    const firstCanvas = readFirstCanvas(data.canvas)
    checkActiveCanvas(next, 0, 0, firstCanvas)
    return { next, firstCanvas }
  }
  // Import as a separate project, even if a backup is opened twice.
  const projectId = uid()
  const read = (doc) => ({ ...parseProject(JSON.stringify(doc)), projectId })
  const next = read(data.project)
  if (!Array.isArray(data.versions)) throw Error('Invalid version history.')
  const firstCanvas = readFirstCanvas(data.firstCanvas)
  const active = data.active === undefined ? 0 : data.active
  checkActiveCanvas(next, data.versions.length, active, firstCanvas)
  const versions = data.versions.map((v, i) => {
    checkVersion(v, i)
    return { name: v.name.trim(), time: v.time, starred: v.starred, doc: read(v.doc) }
  })
  const validCounter =
    Number.isSafeInteger(data.counter) && data.counter > 0 && data.counter < Number.MAX_SAFE_INTEGER
  const counter = versions.reduce(
    (highest, row) => Math.max(highest, versionNumber(row.name)),
    Math.max(versions.length, validCounter ? data.counter : 0),
  )
  if (versions.length && validCounter) {
    versions.at(-1).counter = data.counter
  }
  return { next, versions, firstCanvas, active, counter }
}

// A browser draft can resume its file after reload. A copied project ID or a
// history snapshot alone must never grant a new import the old destination.
export function rememberFile(storage, target) {
  return access('readwrite', (_, snapshots) => snapshots.put(target, 'file:' + storage))
}

export async function recallFile(storage, token) {
  if (!token) return
  const target = await access('readonly', (_, snapshots, done) =>
    read(snapshots, 'file:' + storage, done, true),
  )
  if (target?.token === token) return target
}
