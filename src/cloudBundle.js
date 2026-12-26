import { download, parseProject } from './files.js'
import { captureTimeline, checkTimeline, restoreTimeline } from './versionStore.js'
import { copySlot } from './SharedPage.jsx'
import { cloudTarget } from './privateClient.js'

const limit = 8 * 1024 * 1024

function portable(doc) {
  // Rebuild from design fields only. This strips file handles, browser-only
  // metadata, sharing keys, private sync targets and the local project ID.
  const clean = parseProject(JSON.stringify(doc))
  delete clean.projectId
  return clean
}

function mapBundle(data, transform) {
  checkTimeline(data)
  return {
    ...data,
    project: transform(data.project, data.active === 0),
    versions: data.versions.map((row, i) => ({ ...row, doc: transform(row.doc, data.active === i + 1) })),
  }
}

export async function buildCloudBundle(doc, activeId = 0) {
  const bundle = mapBundle(await captureTimeline(doc, activeId), portable)
  if (new Blob([JSON.stringify(bundle)]).size > limit)
    throw Error('This project and its versions exceed 8 MB. Back up your history locally.')
  return bundle
}

function imported(data, name, projectId) {
  return mapBundle(data, (source, current) => {
    const doc = portable(name && current ? { ...source, name } : source)
    if (projectId) doc.projectId = projectId
    return doc
  })
}

export async function openCloudBundle(bundle, name, target) {
  const projectId = crypto.randomUUID()
  const key = copySlot(projectId)
  const timeline = imported(bundle, name, projectId)
  const { active, versions, project } = timeline
  const current = active ? versions[active - 1].doc : project
  let written
  try {
    await restoreTimeline(timeline, (id) => {
      if (!key || localStorage.getItem(key) !== null)
        throw Error('Could not open an independent workspace. Please try again.')
      const raw = JSON.stringify({
        ...current,
        _jsonDirty: true,
        _activeVersionId: id || undefined,
        _cloud: cloudTarget({ ...target, status: 'saved' }),
      })
      localStorage.setItem(key, raw)
      written = raw
    })
  } catch (error) {
    // IndexedDB can reject the commit after localStorage accepted the slot.
    // Roll back only our own slot, never an autosave from another tab.
    if (written && localStorage.getItem(key) === written) localStorage.removeItem(key)
    if (error.name === 'QuotaExceededError' || error.name === 'SecurityError')
      throw Error('Cannot open this project. Allow browser storage or free up space.')
    throw error
  }
  return { projectId, url: '/?copy=' + projectId }
}

export function downloadCloudBundle(bundle, name) {
  const data = imported(bundle, name)
  const history = data.versions.length > 0
  const current = data.active ? data.versions[data.active - 1].doc : data.project
  const blob = new Blob([JSON.stringify(history ? data : data.project)], {
    type: 'application/json;charset=utf-8',
  })
  download(blob, current.name + (history ? '-history.json' : '.json'))
}
