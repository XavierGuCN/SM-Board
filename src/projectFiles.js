import { exportProject, fileName, parseProject, projectBlob } from './files.js'
import { uid } from './model.js'

const types = [{ description: 'SM Board project', accept: { 'application/json': ['.json'] } }]

// Keep the file handle and its last known revision outside the portable project.
export function fileTarget(handle, file) {
  return { token: uid(), handle, size: file.size, modified: file.lastModified }
}

function matchesRevision(target, file) {
  return file.size === target.size && file.lastModified === target.modified
}

// Use the same defaults and migrations as the draft on reload. Older links
// have no snapshot. Never prompt for access or write to a file during startup.
export async function restoreBaseline(target, projectId) {
  function baseline(raw) {
    const doc = parseProject(raw)
    const { canvas } = JSON.parse(raw)
    return canvas === undefined ? doc : { ...doc, canvas }
  }
  if (target.baseline) return baseline(JSON.stringify(target.baseline))
  if ((await target.handle.queryPermission({ mode: 'read' })) !== 'granted') return
  const file = await target.handle.getFile()
  if (matchesRevision(target, file)) return { ...baseline(await file.text()), projectId }
}

// Project edits share unchanged objects with prior snapshots. Skip those
// subtrees, but compare copies (e.g. version tabs) independent of key order.
export function sameProject(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((value, i) => sameProject(value, b[i]))
  }
  if (Array.isArray(b)) return false
  // JSON omits optional fields set to undefined.
  for (const key of Object.keys(a)) {
    if (!sameProject(a[key], Object.hasOwn(b, key) ? b[key] : undefined)) return false
  }
  return Object.keys(b).every((key) => b[key] === undefined || Object.hasOwn(a, key))
}

export function canSaveFiles() {
  return window.self === window.top && typeof window.showSaveFilePicker === 'function'
}

export async function pickProject(input) {
  if (!canSaveFiles() || typeof window.showOpenFilePicker !== 'function') {
    input.click()
    return
  }
  try {
    const [handle] = await window.showOpenFilePicker({ types, multiple: false, excludeAcceptAllOption: true })
    return { handle, file: await handle.getFile() }
  } catch (err) {
    if (err.name === 'SecurityError') input.click()
    else if (err.name !== 'AbortError') throw err
  }
}

export async function saveProjectFile(doc, target) {
  if (!target && !canSaveFiles()) {
    exportProject(doc)
    return { message: 'Downloading a JSON copy. This browser cannot update the original file.' }
  }
  const blob = projectBlob(doc)
  if (blob.size > 16 * 1024 * 1024) throw Error('This project exceeds the 16 MB project file limit.')
  let handle = target?.handle
  if (handle) {
    if (handle.requestPermission && (await handle.requestPermission({ mode: 'readwrite' })) !== 'granted')
      throw Error('Write access denied. Use Save as… to choose another file.')
    const current = await handle.getFile()
    if (!matchesRevision(target, current))
      throw Error('The file changed on disk. Use Save as… to keep both copies.')
  } else {
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: fileName(doc.name + '.json'),
        types,
        excludeAcceptAllOption: true,
      })
    } catch (err) {
      if (err.name === 'AbortError') return
      throw err
    }
  }

  // Only a successful close commits the temporary file. Never report that a
  // failed write saved, or rebind the next Save to a failed Save As destination.
  const stream = await handle.createWritable()
  try {
    await stream.write(blob)
    await stream.close()
  } catch (err) {
    try {
      await stream.abort()
    } catch {}
    throw err
  }
  return { target: fileTarget(handle, await handle.getFile()), message: 'Saved to ' + handle.name }
}
