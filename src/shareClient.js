import { parseProject } from './files.js'

export const shareId = /^[A-Za-z0-9_-]{22}$/
const ownerKey = (projectId) => 'smboard.shares.v1.' + projectId
const unavailable = 'Sharing is temporarily unavailable. Your local project is safe.'
const sizeMessage = (limit) =>
  'This project exceeds the ' +
  (limit / 1048576).toLocaleString('en', { maximumFractionDigits: 3 }) +
  ' MB sharing limit. You can still save or export it locally.'

async function request(path, { method = 'GET', owner, days, proof, body, limit, signal } = {}) {
  const headers = {}
  if (owner) {
    headers.Authorization = 'Bearer ' + owner.token
    if (method !== 'GET') headers['If-Match'] = '"' + owner.revision + '"'
  }
  if (days) headers['X-Share-Days'] = String(days)
  if (proof) headers['X-Turnstile-Token'] = proof
  if (body) headers['Content-Type'] = 'application/json'
  let response
  try {
    response = await fetch('/api/shares' + path, {
      method,
      body,
      signal,
      headers,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    })
  } catch {
    throw Error('Unable to reach the sharing service. Check your connection and try again.')
  }
  if (!response.ok) {
    const wait = Number(response.headers.get('Retry-After')) || 60
    const messages = {
      403: owner
        ? 'This browser no longer has permission to manage this link.'
        : 'Verification failed. Please try again.',
      404: path === '/config' ? unavailable : 'This shared project has expired or is no longer available.',
      410: 'This shared project has expired or is no longer available.',
      409: 'This link changed in another tab. Reopen Share to review it before updating.',
      413: sizeMessage(limit || 1048576),
      422: 'This project contains unsupported data. Check the project before sharing.',
      429:
        'Too many requests. Try again in ' +
        (wait < 60 ? wait + ' seconds.' : Math.ceil(wait / 60) + ' min.'),
      507: 'Shared storage is full. Save locally or try again later.',
    }
    const apiError = response.headers.get('Content-Type')?.includes('application/json')
    throw Object.assign(Error(apiError ? messages[response.status] || unavailable : unavailable), {
      status: apiError ? response.status : 503,
    })
  }
  if (!response.headers.get('Content-Type')?.includes('application/json')) throw Error(unavailable)
  return response
}

export function snapshot(doc, limit) {
  // Never serialize the autosave envelope, file target, project identity or history.
  const { projectId, ...project } = doc
  const text = JSON.stringify(project)
  if (new Blob([text]).size > limit) throw Error(sizeMessage(limit))
  return text
}

export async function openShared(id, signal) {
  const response = await request('/' + id, { signal })
  const expiresAt = Number(response.headers.get('X-Share-Expires'))
  if (!Number.isFinite(expiresAt) || expiresAt <= 0) throw Error(unavailable)
  return { doc: parseProject(await response.text()), expiresAt }
}

export async function shareSettings(projectId, signal) {
  const key = ownerKey(projectId)
  let record
  try {
    record = JSON.parse(localStorage.getItem(key) || 'null')
  } catch {
    throw Error('Cannot read the management key. Check browser storage.')
  }
  if (
    record &&
    (!shareId.test(record.id) || !/^[\w-]{43}$/.test(record.token) || !Number.isSafeInteger(record.revision))
  )
    throw Error('The management key in this browser is damaged.')
  let config
  try {
    config = await (await request('/config', { signal })).json()
    if (!record) return { config }
    const latest = await (await request('/' + record.id + '/status', { owner: record, signal })).json()
    return { config, owner: { ...record, ...latest } }
  } catch (err) {
    if (!record || signal.aborted) throw err
    if (err.status === 503 || err.status === 429) {
      // A budget pause can still permit revocation with a known revision.
      return {
        config: { defaultDays: 30, update: false, create: false },
        owner: record,
        warning: err.message,
      }
    }
    if (!config || (err.status !== 404 && err.status !== 410)) throw err
    if (JSON.parse(localStorage.getItem(key) || 'null')?.id === record.id) localStorage.removeItem(key)
    return { config, expired: true }
  }
}

export async function manageShare(projectId, action, owner, options) {
  const key = ownerKey(projectId)
  const send = async () => {
    const current = JSON.parse(localStorage.getItem(key) || 'null')
    if (current?.id !== owner?.id || (current && current.revision > owner.revision))
      throw Error('This link changed in another tab. Reopen Share to see the latest version.')
    if (!owner) {
      // Prove that we can retain the management credential before uploading.
      try {
        const probe = key + '.probe.' + crypto.randomUUID()
        localStorage.setItem(probe, ' '.repeat(512))
        localStorage.removeItem(probe)
      } catch {
        throw Error('Allow browser storage and make space to manage this link.')
      }
    }
    const method = { create: 'POST', update: 'PUT', renew: 'PATCH', revoke: 'DELETE' }[action]
    const result = await (await request(owner ? '/' + owner.id : '', { ...options, owner, method })).json()
    if (action === 'revoke') {
      localStorage.removeItem(key)
      return null
    }
    const next = { ...owner, ...result }
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      if (!owner) {
        try {
          await request('/' + next.id, { owner: next, method: 'DELETE' })
        } catch {
          throw Error(
            'Could not save the key or confirm revocation. The new link may remain active until it expires.',
          )
        }
        throw Error('Cannot store the management key. The link was revoked.')
      }
      // The existing key still works. Status loads the current revision.
    }
    return next
  }
  return navigator.locks ? navigator.locks.request(key, send) : send()
}
