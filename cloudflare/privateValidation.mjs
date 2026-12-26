import { checkTimeline } from '../src/versionStore.js'
import { validateProject } from './validate-project.mjs'

const MAX = 8 * 1024 * 1024
const encoder = new TextEncoder()

// The HTTP reader already enforces the byte limit. Recheck the aggregate
// canonical size as the parser fills in defaults for older projects.
export function validatePrivateBundle(raw) {
  if (typeof raw !== 'string' || raw.length > MAX || encoder.encode(raw).length > MAX)
    throw Error('Project exceeds 8 MB.')
  const data = JSON.parse(raw)
  checkTimeline(data)
  let size = 0
  function clean(doc) {
    if (doc.projectId !== undefined) throw Error('Unexpected local identity.')
    const json = validateProject(JSON.stringify(doc))
    size += encoder.encode(json).length
    if (size > MAX) throw Error('Project exceeds 8 MB.')
    return JSON.parse(json)
  }
  data.project = clean(data.project)
  for (const version of data.versions) version.doc = clean(version.doc)
  const json = JSON.stringify(data)
  if (encoder.encode(json).length > MAX) throw Error('Project exceeds 8 MB.')
  const name = data.active ? data.versions[data.active - 1].doc.name : data.project.name
  return { json, name }
}
