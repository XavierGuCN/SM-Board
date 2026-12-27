export const mainSlot = 'stateflow.editor.project.v1'
export const copyPrefix = 'stateflow.editor.copy.v1.'
const copyID = /^[a-f0-9-]{36}$/
export const copySlot = (id) => (copyID.test(id) ? copyPrefix + id : null)

// A copy URL identifies a workspace. Importing into it can change the project's
// ID without changing that URL. Look inside the slot, never match by title.
export function findWorkspace(projectId) {
  const uncertain = 'Could not verify the latest draft. Open this project to back up its history.'
  let match
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key !== mainSlot && !(key?.startsWith(copyPrefix) && copySlot(key.slice(copyPrefix.length)))) continue
    const raw = localStorage.getItem(key)
    let saved
    try {
      saved = JSON.parse(raw)
    } catch {
      continue
    }
    if (saved?.projectId !== projectId) continue
    const activeId = saved._activeVersionId ?? 0
    if (match || !Number.isSafeInteger(activeId) || activeId < 0) throw Error(uncertain)
    match = { key, raw, activeId }
  }
  return match
}
