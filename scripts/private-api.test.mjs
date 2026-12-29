import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { privateWorker } from './private-local.mjs'
import { fixture } from '../tests/fixtures.js'
import { validatePrivateBundle } from '../cloudflare/privateValidation.mjs'

const key = randomBytes(32).toString('base64url')
const username = 'engineer'
const bundle = JSON.stringify({
  format: 'StateFlow.history.v1',
  project: fixture,
  versions: [{ name: 'V01', time: 100, starred: true, doc: fixture }],
  active: 1,
  counter: 1,
})
async function start(t, config = {}) {
  const server = await privateWorker(config)
  t.after(server.dispose)
  const { base: root, manage } = server
  let id
  if (config.PRIVATE_ENABLED !== 'false') {
    const created = await manage({ op: 'create', username, password: key })
    assert.equal(created.status, 200)
    id = (await created.json()).users[0].id
  }
  const base = root + 'api/private/'
  const api = (path, method = 'GET', cookie = '', body, headers = {}) =>
    fetch(base + path, {
      method,
      headers: {
        'X-SM-Board': '1',
        'Content-Type': 'application/json',
        cookie,
        'X-SM-User': id || '',
        ...headers,
      },
      body,
    })
  const login = async (password = key, name = username) =>
    api('login', 'POST', '', JSON.stringify({ username: name, password }))
  return { ...server, api, login, id }
}
const asCookie = (res) => res.headers.get('set-cookie')?.split(';')[0]
const match = (n) => ({ 'If-Match': '"' + n + '"' })

test('requires same-origin owner, uses a persistent secure cookie, enforces logout per browser', async (t) => {
  const { api, login } = await start(t)
  assert.equal((await api('projects')).status, 401)
  assert.equal(
    (await api('projects', 'GET', '', undefined, { Origin: 'https://foreign.example' })).status,
    403,
  )
  assert.equal((await api('session', 'GET', '', undefined, { 'X-SM-Board': '' })).status, 403)
  assert.equal((await login('wrong')).status, 401)
  const before = Date.now()
  const first = await login()
  assert.equal(first.status, 200)
  const cookie = /^__Host-smb-private=[\w-]{43}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=(\d+)$/
  const maxAge = Number(cookie.exec(first.headers.get('Set-Cookie'))?.[1])
  // Issuing the session and setting its cookie can happen in the same millisecond.
  const lifetime = 30 * 24 * 60 * 60
  assert.ok(maxAge >= lifetime - Math.ceil((Date.now() - before) / 1000) && maxAge <= lifetime)
  assert.match(first.headers.get('cache-control'), /no-store/)
  const a = asCookie(first),
    b = asCookie(await login())
  assert.notEqual(a, b)
  const state = await (await api('session', 'GET', a)).json()
  assert.equal(state.authenticated, true)
  assert.ok(state.expiresAt > Date.now() + 29 * 86400000)
  assert.equal((await api('projects', 'GET', a)).status, 200)
  assert.equal((await api('projects', 'GET', a, undefined, { 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  const logout = await api('logout', 'POST', a)
  assert.match(logout.headers.get('Set-Cookie'), /Max-Age=0/)
  assert.equal((await api('projects', 'GET', a)).status, 401)
  assert.equal((await api('projects', 'GET', b)).status, 200)
  assert.equal((await (await api('session', 'GET', a)).json()).authenticated, false)
})
test('Private storage retains counter resets and complex behavior notes across updates', async (t) => {
  const { api, login } = await start(t)
  const cookie = asCookie(await login())
  const data = JSON.parse(bundle)
  const doc = data.versions[0].doc
  Object.assign(doc.signals[0], { kind: 'counter', width: 16, resetCondition: 'reload_count' })
  doc.states[0].values.sig_0 = 'Increment'
  doc.states[1].values.sig_0 = 'Complex Behav'
  doc.states[1].outputNotes = { sig_0: '等待释放' }
  const created = await api('projects', 'POST', cookie, JSON.stringify(data))
  assert.equal(created.status, 200)
  const row = await created.json()
  const path = 'projects/' + row.id
  doc.states[1].outputNotes.sig_0 += '\nwait for ack'
  const saved = await api(path, 'PUT', cookie, JSON.stringify(data), match(row.revision))
  assert.equal(saved.status, 200)
  const loaded = await (await api(path, 'GET', cookie)).json()
  assert.equal(loaded.project.signals[0].kind, undefined)
  const version = loaded.versions[0].doc
  assert.equal(version.signals[0].resetCondition, 'reload_count')
  assert.equal(version.states[0].values.sig_0, 'Increment')
  assert.deepEqual(version.states[1].outputNotes, doc.states[1].outputNotes)
})

test('full cloud project lifecycle is fenced by revision and isolated from public cleanup', async (t) => {
  const { api, login, worker } = await start(t)
  const cookie = asCookie(await login())
  const create = await api('projects', 'POST', cookie, bundle)
  assert.equal(create.status, 200)
  const row = await create.json()
  const path = 'projects/' + row.id
  assert.equal(row.revision, 1)
  assert.ok(row.size < bundle.length)
  assert.equal((await api(path)).status, 401)
  assert.equal((await api(path, 'PUT', cookie, bundle)).status, 428)
  const old = await api(path, 'GET', cookie)
  assert.equal(old.headers.get('content-encoding'), 'gzip')
  assert.equal(await old.text(), validatePrivateBundle(bundle).json)
  const pair = await Promise.all([1, 2].map(() => api(path, 'PUT', cookie, bundle, match(1))))
  assert.deepEqual(pair.map((r) => r.status).sort(), [200, 409])
  assert.equal((await api(path, 'GET', cookie, undefined, match(1))).status, 409)
  const patch = (op, n, name) => api(path, 'PATCH', cookie, JSON.stringify({ op, name }), match(n))
  assert.equal((await patch('rename', 2, '示例')).status, 200)
  assert.equal((await patch('trash', 3)).status, 200)
  assert.equal((await patch('purge', 4)).status, 400)
  assert.equal((await api(path, 'DELETE', cookie, undefined, match(4))).status, 405)
  const w = await worker.getWorker()
  await w.scheduled()
  const list = await (await api('projects', 'GET', cookie)).json()
  assert.equal(list.projects.length, 1)
  assert.equal(list.projects[0].name, '示例')
  assert.equal(list.projects[0].trashed, true)
  assert.equal(list.used, row.size)
  assert.equal((await patch('restore', 4)).status, 200)
  assert.equal((await api(path, 'GET', cookie)).status, 200)
  assert.equal((await (await worker.getR2Bucket('SHARE_BUCKET')).list()).objects.length, 0)
})
test('private routes fail closed, reject oversized, compressed and unrecognized content and throttle login', async (t) => {
  const { api, login, worker, base, id } = await start(t)
  const cookie = asCookie(await login())
  assert.equal((await api('projects', 'POST', cookie, '{}')).status, 422)
  assert.equal((await api('projects', 'POST', cookie, bundle, { 'Content-Encoding': 'gzip' })).status, 415)
  // Stream without Content-Length, so the 413 is triggered by the last byte
  // instead of closing the connection before the local TCP write finishes.
  const tooBig = await worker.dispatchFetch(base + 'api/private/projects', {
    method: 'POST',
    headers: { cookie, 'X-SM-Board': '1', 'X-SM-User': id, 'Content-Type': 'application/json' },
    body: new ReadableStream({
      start(controller) {
        const chunk = new Uint8Array(65536).fill(120)
        for (let i = 0; i < 128; i++) controller.enqueue(chunk)
        controller.enqueue(new Uint8Array([120]))
        controller.close()
      },
    }),
    duplex: 'half',
  })
  assert.equal(tooBig.status, 413)
  assert.equal(
    (await api('projects', 'POST', cookie, JSON.stringify({ ...JSON.parse(bundle), token: key }))).status,
    422,
  )
  const disabled = await start(t, { PRIVATE_ENABLED: 'false' })
  assert.equal((await disabled.login()).status, 404)
  for (let i = 0; i < 9; i++) assert.equal((await login('bad')).status, 401)
  const limited = await login('bad')
  assert.equal(limited.status, 429)
  assert.ok(Number(limited.headers.get('Retry-After')) > 0)
})

test('Access protects admin pages and actions. No user session or email header can provision accounts', async (t) => {
  const { api, login, manage, sign, dispatch, id } = await start(t)
  const cookie = asCookie(await login())
  assert.equal((await dispatch('/', 'GET', undefined, '')).status, 403)
  assert.equal((await dispatch('/')).status, 200)
  assert.equal(
    (
      await api('admin/users', 'GET', cookie, undefined, {
        'Cf-Access-Authenticated-User-Email': 'admin@example.test',
      })
    ).status,
    403,
  )
  for (const bad of [
    { email: 'other@example.test' },
    { iss: 'https://other.example' },
    { aud: 'other' },
    { exp: 10 },
    { type: 'org' },
  ])
    assert.equal((await manage(null, await sign(bad))).status, 403)
  const roster = await (await manage()).json()
  assert.deepEqual(Object.keys(roster.users[0]).sort(), ['createdAt', 'disabled', 'id', 'username'])
  assert.equal((await manage({ op: 'create', username, password: key })).status, 409)
  assert.equal((await manage({ op: 'disable', id })).status, 200)
  assert.equal((await api('projects', 'GET', cookie)).status, 401)
  assert.equal((await login()).status, 401)
  assert.equal((await manage({ op: 'enable', id })).status, 200)
  const c2 = asCookie(await login())
  assert.equal((await manage({ op: 'reset', id, password: key + 'new' })).status, 200)
  assert.equal((await api('projects', 'GET', c2)).status, 401)
  assert.equal((await login()).status, 401)
  assert.equal((await login(key + 'new')).status, 200)
})
test('Access opens a stable private library without creating a password account', async (t) => {
  const { admin, api, base, dispatch, id, login, manage, proof, sign, worker } = await start(t)
  const origin = 'https://admin.example.test'
  const issue = async (assertion = proof) => {
    const result = await dispatch('/library', 'GET', undefined, assertion)
    assert.equal(result.status, 200)
    assert.match(result.headers.get('Cache-Control'), /no-store/)
    const html = await result.text()
    assert.ok(!html.includes(assertion))
    const match = /name="grant" value="([\w-]{43})"/.exec(html)
    assert.ok(match, 'the Access form contains an opaque grant')
    return match[1]
  }
  // Browser form navigation from the separate Access origin, no editor headers.
  const post = (grant, from = origin) =>
    worker.dispatchFetch(base + 'api/private/access', {
      method: 'POST',
      redirect: 'manual',
      headers: {
        Origin: from,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'cross-site',
      },
      body: new URLSearchParams({ grant }).toString(),
    })
  const redeem = async (grant, expiresAt) => {
    const before = Date.now()
    const response = await post(grant)
    assert.equal(response.status, 303)
    const destination = new URL(response.headers.get('Location'), base)
    assert.equal(destination.pathname + destination.search + destination.hash, '/#my-projects')
    const header = response.headers.get('Set-Cookie')
    assert.match(header, /^__Host-smb-private=[\w-]{43};/)
    for (const option of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Strict'])
      assert.ok(header.split('; ').includes(option))
    const cookie = asCookie(response)
    const session = await (await api('session', 'GET', cookie)).json()
    assert.equal(session.authenticated, true)
    assert.equal(session.admin, true)
    assert.equal(session.username, 'Administrator')
    if (expiresAt) assert.equal(session.expiresAt, expiresAt)
    else assert.ok(session.expiresAt > Date.now() && session.expiresAt <= Date.now() + 600000)
    const maxAge = Number(/Max-Age=(\d+)/.exec(header)?.[1])
    assert.ok(maxAge >= Math.floor((session.expiresAt - Date.now()) / 1000))
    assert.ok(maxAge <= Math.floor((session.expiresAt - before) / 1000))
    assert.ok(session.userId && session.userId !== id)
    return { cookie, owner: session.userId }
  }
  const denied = (response) => {
    assert.ok([401, 403].includes(response.status))
    assert.equal(response.headers.get('Set-Cookie'), null)
  }

  assert.equal((await dispatch('/library', 'GET', undefined, '')).status, 403)
  const grant = await issue()
  denied(await post(grant, origin + '.invalid'))
  const first = await redeem(grant)
  denied(await post(grant))
  assert.deepEqual(
    (await (await manage()).json()).users.map((u) => u.id),
    [id],
  )

  const userCookie = asCookie(await login())
  const userProject = await (await api('projects', 'POST', userCookie, bundle)).json()
  const ownerHeader = { 'X-SM-User': first.owner }
  assert.equal((await api('projects', 'GET', first.cookie)).status, 401)
  assert.equal((await api('projects', 'GET', userCookie, undefined, ownerHeader)).status, 401)
  assert.equal(
    (await api('projects/' + userProject.id, 'GET', first.cookie, undefined, ownerHeader)).status,
    404,
  )
  const created = await api('projects', 'POST', first.cookie, bundle, ownerHeader)
  assert.equal(created.status, 200)
  const path = 'projects/' + (await created.json()).id
  assert.equal((await api(path, 'GET', userCookie)).status, 404)
  const second = await redeem(await issue())
  assert.equal(second.owner, first.owner)
  assert.notEqual(second.cookie, first.cookie)
  assert.equal((await api(path, 'GET', second.cookie, undefined, ownerHeader)).status, 200)

  const pending = await issue()
  const logout = await admin.dispatchFetch(origin + '/logout', {
    method: 'POST',
    redirect: 'manual',
    headers: { Origin: origin, 'Cf-Access-Jwt-Assertion': proof },
  })
  assert.equal(logout.status, 303)
  assert.equal(new URL(logout.headers.get('Location'), origin).href, origin + '/cdn-cgi/access/logout')
  denied(await post(pending))
  for (const { cookie } of [first, second])
    assert.equal((await api(path, 'GET', cookie, undefined, ownerHeader)).status, 401)
  assert.equal((await api('projects', 'GET', userCookie)).status, 200)

  const exp = Math.floor(Date.now() / 1000) + 30 * 86400
  const renewed = await redeem(await issue(await sign({ exp })), exp * 1000)
  assert.equal(renewed.owner, first.owner)
  assert.equal((await api(path, 'GET', renewed.cookie, undefined, ownerHeader)).status, 200)
  assert.equal((await api('logout', 'POST', renewed.cookie, '', ownerHeader)).status, 200)
  assert.equal((await api(path, 'GET', renewed.cookie, undefined, ownerHeader)).status, 401)
})

test('six-character passwords accept mixed case on create and reset and reject five characters', async (t) => {
  const { api, login, manage } = await start(t)
  const name = 'reviewer'
  const create = (password) => manage({ op: 'create', username: name, password })
  assert.equal((await create('AbC12')).status, 400)
  const created = await create('AbC123')
  assert.equal(created.status, 200)
  const { id } = (await created.json()).users.find((u) => u.username === name)
  assert.equal((await login('abc12', name)).status, 401)
  const first = await login('aBc123', name)
  assert.equal(first.status, 200)
  const reset = (password) => manage({ op: 'reset', id, password })
  assert.equal((await reset('Def45')).status, 400)
  assert.equal((await login('ABC123', name)).status, 200)
  assert.equal((await reset('dEf456')).status, 200)
  assert.equal((await (await api('session', 'GET', asCookie(first))).json()).authenticated, false)
  assert.equal((await login('AbC123', name)).status, 401)
  assert.equal((await login('DeF456', name)).status, 200)
})

test('reusing a cloud ID never grants a second account access', async (t) => {
  const { api, login, manage } = await start(t)
  const a = asCookie(await login())
  const project = await (await api('projects', 'POST', a, bundle)).json()
  const username = 'other'
  const user = (await (await manage({ op: 'create', username, password: key })).json()).users.find(
    (u) => u.username === username,
  )
  const b = asCookie(await login(key, username))
  const h = { ...match(1), 'X-SM-User': user.id }
  assert.equal((await api('projects', 'GET', b)).status, 401)
  assert.deepEqual((await (await api('projects', 'GET', b, undefined, h)).json()).projects, [])
  for (const [method, content] of [['GET'], ['PUT', bundle], ['PATCH', JSON.stringify({ op: 'trash' })]]) {
    assert.equal((await api('projects/' + project.id, method, b, content, h)).status, 404)
  }
  assert.equal((await api('projects/' + project.id, 'GET', a)).status, 200)
})

test('sync keeps the library title across snapshot changes and accepts only explicit, valid renames', async (t) => {
  const { api, login } = await start(t)
  const cookie = asCookie(await login())
  const { id } = await (await api('projects', 'POST', cookie, bundle)).json()
  const path = 'projects/' + id
  const title = 'Library α'
  const patch = JSON.stringify({ op: 'rename', name: title })
  assert.equal((await api(path, 'PATCH', cookie, patch, match(1))).status, 200)
  const draft = JSON.stringify({ ...JSON.parse(bundle), active: 0 })
  const synced = await api(path, 'PUT', cookie, draft, match(2))
  assert.equal((await synced.json()).name, title)
  assert.equal(await (await api(path, 'GET', cookie)).text(), validatePrivateBundle(draft).json)
  for (const value of ['%', 'a%0Ab', 'x'.repeat(257)]) {
    assert.equal((await api(path, 'PUT', cookie, bundle, { ...match(3), 'X-SM-Rename': value })).status, 400)
  }
  const next = '工程 β'
  const renamed = await api(path, 'PUT', cookie, bundle, {
    ...match(3),
    'X-SM-Rename': encodeURIComponent(next),
  })
  assert.equal((await renamed.json()).name, next)
  assert.equal(await (await api(path, 'GET', cookie)).text(), validatePrivateBundle(bundle).json)
})
