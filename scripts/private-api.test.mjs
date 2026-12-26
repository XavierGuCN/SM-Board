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
  const first = await login()
  assert.equal(first.status, 200)
  assert.match(
    first.headers.get('Set-Cookie'),
    /^__Host-smb-private=[\w-]{43}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=25919\d\d$/,
  )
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
  // dispatchFetch avoids an early HTTP 413 racing the local TCP upload.
  const tooBig = await worker.dispatchFetch(base + 'api/private/projects', {
    method: 'POST',
    headers: { cookie, 'X-SM-Board': '1', 'X-SM-User': id, 'Content-Type': 'application/json' },
    body: 'x'.repeat(8388609),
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
