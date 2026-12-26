import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { localWorker } from './share-local.mjs'
import { fixture } from '../tests/fixtures.js'
import { validateProject } from '../cloudflare/validate-project.mjs'

const content = JSON.stringify(fixture)
const admin = 'test-admin-'.repeat(4)
const upload = { 'Content-Type': 'application/json', 'X-Turnstile-Token': 'local-token' }
const auth = ({ token, revision }) => ({ Authorization: 'Bearer ' + token, 'If-Match': '"' + revision + '"' })
async function start(t, bindings = {}) {
  const worker = await localWorker({ SHARE_ADMIN_TOKEN: admin, ...bindings })
  t.after(() => worker.dispose())
  const base = String(await worker.ready)
  const call = (suffix = '', method = 'GET', headers = {}, body) =>
    fetch(base + 'api/shares' + suffix, { method, headers, body, duplex: 'half' })
  const create = (headers = {}, body = content) => call('', 'POST', { ...upload, ...headers }, body)
  const metrics = async () => (await call('/metrics', 'GET', { Authorization: 'Bearer ' + admin })).json()
  return { call, create, metrics, base, worker }
}

test('local Worker preserves canonical data, requires ownership and revision and never caches after revoke', async (t) => {
  const { call, create, metrics, base } = await start(t)
  const response = await create({ 'X-Share-Days': '1' })
  assert.equal(response.status, 200)
  const owner = await response.json()
  assert.match(owner.id, /^[\w-]{22}$/)
  assert.match(owner.token, /^[\w-]{43}$/)
  assert.equal(owner.revision, 1)
  const path = '/' + owner.id
  const shell = await fetch(base + 's' + path)
  assert.match(shell.headers.get('X-Robots-Tag'), /noindex/)
  assert.match(shell.headers.get('Referrer-Policy'), /no-referrer/)
  assert.doesNotMatch(await shell.text(), new RegExp(owner.token))
  const snapshot = await call(path)
  assert.equal(snapshot.headers.get('Content-Encoding'), 'gzip')
  assert.match(snapshot.headers.get('Cache-Control'), /no-store/)
  assert.equal(await snapshot.text(), validateProject(content))
  assert.equal((await create({}, 'x'.repeat(1048577))).status, 413)
  const usage = await metrics()
  assert.ok(usage.storageBytes > 0 && usage.storageBytes < Buffer.byteLength(content))
  assert.ok(!JSON.stringify(usage).includes(owner.id))
  assert.equal((await call('/metrics')).status, 404)
  assert.equal((await call('')).status, 405)
  assert.equal((await call(path, 'GET', { Origin: 'https://other.invalid' })).status, 403)
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    for (const headers of [{}, auth({ ...owner, token: 'X'.repeat(43) })])
      assert.equal((await call(path, method, headers)).status, 403)
  }
  assert.equal((await call(path + '/status')).status, 403)
  const status = await (await call(path + '/status', 'GET', auth(owner))).json()
  assert.equal(status.token, undefined)
  assert.equal(status.expiresAt, owner.expiresAt)
  assert.equal((await call(path, 'DELETE', { Authorization: 'Bearer ' + owner.token })).status, 428)
  const write = (body) => call(path, 'PUT', { ...upload, ...auth(owner) }, body)
  assert.equal((await write('{}')).status, 422)
  assert.equal(await (await call(path)).text(), validateProject(content))
  const next = JSON.stringify({ ...fixture, name: '改版' })
  const concurrent = await Promise.all([write(next), write(next)])
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409])
  const updated = await concurrent.find((r) => r.ok).json()
  assert.equal(updated.expiresAt, owner.expiresAt)
  assert.equal(updated.id, owner.id)
  assert.equal(updated.token, undefined)
  assert.equal(await (await call(path)).text(), validateProject(next))
  Object.assign(owner, updated)
  const renew = await call(path, 'PATCH', { ...auth(owner), 'X-Share-Days': '7' })
  assert.equal(renew.status, 200)
  Object.assign(owner, await renew.json())
  assert.ok(owner.expiresAt > updated.expiresAt)
  assert.equal(owner.updatedAt, updated.updatedAt)
  assert.equal((await call(path, 'DELETE', auth(owner))).status, 200)
  assert.equal((await call(path)).status, 404)
  assert.equal((await metrics()).storageBytes, 0)
})

test('Turnstile, size, encoding, invalid data and expiry failures never reach R2', async (t) => {
  const { create, metrics } = await start(t, { MAX_PROJECT_SIZE: '8000' })
  for (const proof of ['', 'bad-host', 'bad-action', 'old', 'wrong'])
    assert.equal((await create({ 'X-Turnstile-Token': proof })).status, 403)
  assert.equal((await create({ 'Content-Encoding': 'gzip' }, 'invalid')).status, 415)
  assert.equal((await create({ 'Content-Type': 'text/html' })).status, 415)
  assert.equal((await create({}, new Uint8Array([255]))).status, 422)
  assert.equal((await create({}, '{"states":[],"junk":true}')).status, 422)
  assert.equal((await create({ 'X-Share-Days': '365' })).status, 400)
  assert.equal((await create({}, 'x'.repeat(8001))).status, 413)
  assert.equal((await create({}, Readable.from(['x'.repeat(7999), 'xx']))).status, 413)
  const m = await metrics()
  assert.equal(m.storageBytes, 0)
  assert.equal(m.usage.classA, 0)
})
test('configured read, write and creation rate limits return Retry-After', async (t) => {
  const { call, create } = await start(t, {
    VIEW_PER_IP_MINUTE: '1',
    UPDATE_PER_SHARE_MINUTE: '1',
    CREATE_PER_IP_HOUR: '1',
  })
  const owner = await (await create()).json()
  const write = () => call('/' + owner.id, 'PUT', { ...auth(owner), ...upload }, content)
  const view = () => call('/' + owner.id)
  assert.equal((await view()).status, 200)
  Object.assign(owner, await (await write()).json())
  for (const res of [await create({ 'X-Forwarded-For': '10.0.0.2' }), await view(), await write()]) {
    assert.equal(res.status, 429)
    assert.ok(Number(res.headers.get('Retry-After')) > 0)
  }
})
test('service kill switch leaves editor usable, granular switches fail closed', async (t) => {
  const { call, create, base } = await start(t, { SHARING_ENABLED: 'false' })
  assert.equal((await create()).status, 503)
  assert.equal((await call('/config')).status, 503)
  assert.equal((await fetch(base)).status, 200)
  const limited = await start(t, {
    SHARE_CREATE_ENABLED: 'false',
    SHARE_VIEW_ENABLED: 'false',
    SHARE_UPDATE_ENABLED: 'false',
  })
  assert.equal((await limited.create()).status, 503)
  for (const method of ['GET', 'PUT', 'PATCH'])
    assert.equal((await limited.call('/' + 'x'.repeat(22), method)).status, 503)
})

test('an emergency budget pause blocks new traffic, still accepts an authenticated revoke', async (t) => {
  const { create, call, metrics } = await start(t, { WORKER_REQUESTS_DAY: '3' })
  const owner = await (await create()).json()
  assert.equal((await call('/' + owner.id)).status, 200)
  assert.equal((await call('/config')).status, 503)
  assert.equal((await metrics()).stage, 3)
  assert.equal((await call('/' + owner.id, 'DELETE', auth(owner))).status, 200)
  assert.equal((await metrics()).storageBytes, 0)
})
test('scheduled reconciliation reaches the real SQLite actor and R2 even when sharing is disabled', async (t) => {
  const { metrics, worker } = await start(t, { SHARING_ENABLED: 'false' })
  const entry = await worker.getWorker()
  assert.equal((await entry.scheduled({ cron: '*/10 * * * *' })).outcome, 'ok')
  const report = await metrics()
  assert.equal(report.usage.classA, 1)
  assert.equal(report.usage.lastScan.drift, 0)
})

test('reaching the create threshold hides the form before loading a challenge', async (t) => {
  const { create, call } = await start(t, { R2_A_MONTH: '20' })
  for (let i = 0; i < 17; i++) assert.equal((await create()).status, 200)
  const config = await (await call('/config')).json()
  assert.equal(config.create, false)
  assert.equal(config.siteKey, null)
  assert.equal((await create()).status, 503)
})

test('combined deployment accounts both bucket scans once even with no active projects', async (t) => {
  const { metrics, worker } = await start(t, { PRIVATE_ENABLED: 'true' })
  const entry = await worker.getWorker()
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal((await entry.scheduled({ cron: '*/10 * * * *' })).outcome, 'ok')
    const report = await metrics()
    assert.equal(report.usage.classA, 2)
    assert.equal(report.usage.lastScan.drift, 0)
    assert.deepEqual(report.privateStorage, { used: 0, limit: 2_000_000_000 })
    assert.equal(report.limits.EMERGENCY_STORAGE_BYTES, 7_000_000_000)
  }
})
