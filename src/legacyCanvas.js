import { listVersions } from './versionStore.js'

// Unmodified autosaves from the previous release, with only the random project
// ID omitted. Desktop and portrait layouts each had first-load and reload forms.
// Never infer this from a project name or discard edits that parseProject ignores.
const fingerprints = new Map([
  [3921, '685ba666f65ccca1bf063b87ac051da53daa3360a564980c9a48a27398150062'],
  [4113, 'e284721a85ad1144728569bbd757bc3ce8b856a32087019f90aa1b8ea90f0b32'],
  [4075, 'b3e02252488bae3cf8860708219eb997f35d98ae58a20dd6dee79d8448571d66'],
  [4267, '09050a3330a93bb7f5ec9843f38f48a1e2db2d7f5b18bf04428d5f687f3719c3'],
])

export async function isUntouchedAutosave(saved) {
  if (!saved.projectId || saved._activeVersionId || saved.states?.length !== 8) return false
  try {
    const { projectId, ...content } = saved
    const json = JSON.stringify(content)
    const expected = fingerprints.get(json.length)
    if (!expected) return false
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(json))
    const hex = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
    return hex === expected && !(await listVersions()).some((v) => v.projectId === projectId)
  } catch {
    // If the browser blocks hashing or history access, always keep the project.
    return false
  }
}
