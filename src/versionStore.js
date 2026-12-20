import { download, parseProject } from './files.js'
import { uid } from './model.js'
import { readShape } from './shapes.js'

const FORMAT = 'StateFlow.history.v1'
const MAX_BACKUP = 128 * 1024 * 1024
const unavailable = 'Local version history is unavailable. Allow site storage in your browser and try again.'

export function identify(doc) {
  return doc.projectId ? doc : { ...doc, projectId: uid() }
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
          const request = entries.add(info)
          request.onsuccess = () => {
            const id = request.result
            snapshots.add(doc, id)
            created[i] = { ...info, id }
          }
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

export function saveCanvas(projectId, id, doc) {
  return access('readwrite', (entries, snapshots) => {
    if (doc.projectId !== projectId) throw Error('This canvas belongs to another project.')
    canvasKey(entries, projectId, id, (key, entry) => {
      if (entry && entry.projectName !== doc.name) entries.put({ ...entry, projectName: doc.name })
      snapshots.put(doc, key)
    })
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

// Include the original draft and the live active tab independently. A
// re-import restores the draft as the working canvas and every named tab.
export async function exportHistory(doc, entries, activeId = 0) {
  const ordered = [...entries].reverse()
  const projectId = doc?.projectId ?? ordered[0]?.projectId
  if (
    !projectId ||
    ordered.some((v) => v.projectId !== projectId) ||
    (activeId && !ordered.some((v) => v.id === activeId))
  )
    throw Error('The version list has changed. Reopen version history.')
  const data = await access('readonly', (_, snapshots, done) => {
    const result = {
      docs: readSnapshots(
        snapshots,
        ordered.map((v) => v.id),
      ),
    }
    read(
      snapshots,
      counterKey(projectId),
      (counter) => {
        result.counter = counter
      },
      true,
    )
    if (activeId || !doc)
      read(
        snapshots,
        draftKey(projectId),
        (draft) => {
          result.draft = upgradeDisplay(draft)
        },
        true,
      )
    done(result)
  })
  const versions = ordered.map(({ id, name, time, starred }, i) => ({
    name,
    time,
    starred,
    doc: doc && id === activeId ? doc : data.docs[i],
  }))
  const project = data.draft ?? doc ?? data.docs.at(-1)
  const blob = new Blob([JSON.stringify({ format: FORMAT, project, versions, counter: data.counter })], {
    type: 'application/json;charset=utf-8',
  })
  if (blob.size > MAX_BACKUP) throw Error('The backup exceeds 128 MB. Download individual versions instead.')
  download(blob, project.name + '-history.json')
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
  if (data?.format !== FORMAT) {
    if (file.size > 16 * 1024 * 1024) throw Error('The file exceeds 16 MB.')
    return { next: identify(parseProject(raw)) }
  }
  // Import as a separate project, even if a backup is opened twice.
  const projectId = uid()
  const read = (doc) => ({ ...parseProject(JSON.stringify(doc)), projectId })
  const next = read(data.project)
  if (!Array.isArray(data.versions) || !data.versions.length)
    throw Error('Version history is empty or invalid.')
  const versions = data.versions.map((v, i) => {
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
      throw Error('Invalid version record at position ' + (i + 1))
    }
    return { name: v.name.trim(), time: v.time, starred: v.starred, doc: read(v.doc) }
  })
  if (Number.isSafeInteger(data.counter) && data.counter > 0 && data.counter < Number.MAX_SAFE_INTEGER) {
    versions.at(-1).counter = data.counter
  }
  return { next, versions }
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
