// The marker only tells this browser to check its HttpOnly session cookie.
// It cannot authenticate a request. A fresh login changes it, so signing out
// also revokes any previous consent to sync in this browser.
export const markerKey = 'smboard.private.browser.v1'

export function readMarker() {
  try {
    return localStorage.getItem(markerKey)
  } catch {
    return null
  }
}

export function remember(marker) {
  try {
    if (marker) localStorage.setItem(markerKey, marker)
    else localStorage.removeItem(markerKey)
  } catch {}
}

// This field lives exclusively in the editor's browser autosave envelope.
// Never accept it from a JSON import, a history snapshot or a shared project.
export function cloudTarget(value) {
  const { id, userId, revision, sync, status, name, renameTo } = value || {}
  if (!/^[a-f0-9-]{36}$/.test(id) || !Number.isSafeInteger(revision) || revision < 1) return
  if (!/^[a-f0-9-]{36}$/.test(userId)) return
  return {
    id,
    userId,
    revision,
    name: typeof name === 'string' ? name : undefined,
    renameTo: typeof renameTo === 'string' ? renameTo : undefined,
    sync: typeof sync === 'string' ? sync : false,
    status: ['saved', 'pending', 'paused'].includes(status) ? status : undefined,
  }
}

const unavailable = 'Private storage is temporarily unavailable. Your local project is safe.'
export async function privateRequest(path, { method = 'GET', body, revision, userId, renameTo } = {}) {
  const headers = { 'X-SM-Board': '1' }
  if (userId) headers['X-SM-User'] = userId
  if (renameTo && method === 'PUT') headers['X-SM-Rename'] = encodeURIComponent(renameTo)
  if (body) headers['Content-Type'] = 'application/json'
  if (revision) headers['If-Match'] = '"' + revision + '"'
  let response
  try {
    response = await fetch('/api/private/' + path, {
      method,
      headers,
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
      cache: 'no-store',
      credentials: 'same-origin',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
    })
  } catch {
    throw Error('Could not reach My Projects. Check your connection and try again.')
  }
  if (!response.headers.get('Content-Type')?.includes('application/json')) throw Error(unavailable)
  if (!response.ok) {
    const errors = {
      400: 'Check the project name and data, then try again.',
      401: path === 'login' ? 'Incorrect username or password.' : 'Session expired. Sign in again.',
      403: 'Access denied. Check your sign-in details.',
      404: 'This project is no longer available. Refresh My Projects.',
      409: 'This project changed elsewhere. Open its latest version or save a separate copy.',
      413: 'This project and its versions exceed the cloud size limit. Save locally instead.',
      422: 'Unsupported project data. Check the project and its versions before uploading.',
      429: 'Too many requests. Try again in a few minutes.',
      507: 'Private storage is full. Save locally instead.',
    }
    throw Object.assign(Error(errors[response.status] || unavailable), { status: response.status })
  }
  return response.json()
}

// A different tab may have replaced the session cookie. Pin the expected
// account for the server, and discard late responses on a session switch.
export async function requestProject(auth, item, method, body) {
  const check = () => {
    if (!auth.userId || readMarker() !== auth.marker)
      throw Object.assign(Error('Your session has changed. Sign in again.'), { status: 401 })
  }
  check()
  const data = await privateRequest(item ? 'projects/' + item.id : 'projects', {
    method,
    revision: item?.revision,
    renameTo: item?.renameTo,
    body,
    userId: auth.userId,
  })
  check()
  return data
}
