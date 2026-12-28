import { copySlot } from './workspaceStorage.js'

// Compare the entire last-read revision (including the project ID). This also
// detects older editors and imports which have no revision counter.
export function draftWriter(key, initial, allowCopies) {
  let revision = initial
  let failed = false
  let exclusive = false
  let ready
  let channel

  // A lone editor needs synchronous autosave (including the last keystroke
  // before a reload). Yield its lock as soon as another writer appears.
  function connect() {
    if (!navigator.locks || !globalThis.BroadcastChannel) return
    try {
      channel = new BroadcastChannel(key)
    } catch {
      return
    }
    let unlock,
      released = false
    function release() {
      released = true
      exclusive = false
      unlock?.()
    }
    channel.onmessage = release
    window.addEventListener('pagehide', release)
    document.addEventListener('freeze', release)
    ready = new Promise((resolve) => {
      navigator.locks
        .request(key, { ifAvailable: true }, (lock) => {
          resolve()
          if (!lock || released) return
          exclusive = true
          return new Promise((done) => {
            unlock = done
          })
        })
        .catch(() => resolve())
    })
    return () => {
      release()
      channel.close()
      window.removeEventListener('pagehide', release)
      document.removeEventListener('freeze', release)
    }
  }

  function preserve(raw) {
    const previous = JSON.parse(raw)
    const id = crypto.randomUUID()
    const copy = copySlot(id)
    if (!copy || !previous?.projectId || localStorage.getItem(copy) !== null)
      throw Error('Cannot keep both drafts')
    // Recover the canvas as an independent local project, without reconnecting
    // either the source history or the previous tab's JSON/cloud destination.
    const name =
      previous.name
        .slice(0, 244)
        .replace(/[\uD800-\uDBFF]$/, '')
        .trimEnd() + ' (Recovered)'
    localStorage.setItem(
      copy,
      JSON.stringify({
        ...previous,
        name,
        projectId: id,
        _jsonDirty: true,
        _activeVersionId: undefined,
        _firstCanvas: previous._activeVersionId ? undefined : previous._firstCanvas,
        _fileToken: undefined,
        _cloud: undefined,
      }),
    )
  }

  function commit(doc, metadata, edited) {
    const current = localStorage.getItem(key)
    const conflict = current !== revision
    // A page load, delayed file write or network acknowledgement cannot take
    // ownership of a different draft. Only a real edit can replace it.
    if (conflict && (!edited || !allowCopies)) return 'stale'
    // Rehydration fills optional defaults. Do not rewrite a valid autosave
    // just because another tab opened it with a newer parser.
    if (!edited && doc && current) {
      const saved = JSON.parse(current)
      if (saved.projectId === doc.projectId && saved._jsonDirty !== undefined) return 'saved'
    }
    if (!doc && failed) return 'failed'
    // A metadata change only patches the revision we still own. Never rebuild
    // the project from the document captured by a pending cloud request.
    const next = JSON.stringify({ ...(doc || JSON.parse(current)), ...metadata })
    if (next !== current) {
      if (conflict && current !== null) preserve(current)
      localStorage.setItem(key, next)
    }
    revision = next
    failed = false
    return conflict && current !== null ? 'recovered' : 'saved'
  }

  return {
    connect,
    current: () => localStorage.getItem(key) === revision,
    async write(doc, metadata, edited, pending) {
      const save = () => {
        try {
          return commit(doc, metadata, edited)
        } catch {
          failed = true
          return 'failed'
        }
      }
      // A storage event arrives too late to serialize two simultaneous edits.
      // Older/offline contexts still check the revision immediately before writing.
      if (!navigator.locks || exclusive) return save()
      pending()
      if (ready) await ready
      if (exclusive) return save()
      channel?.postMessage('release')
      return navigator.locks.request(key, save)
    },
  }
}
