import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { ShareStore } from '../cloudflare/shareStore.mjs'
import { DAY } from '../cloudflare/quotas.mjs'

// Run the coordinator's real SQL, with a fault-injectable private bucket and
// clock. No Cloudflare credentials, network requests or large uploads.
function storage(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  return {
    transactionSync(callback) {
      db.exec('BEGIN')
      try {
        const value = callback()
        db.exec('COMMIT')
        return value
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    },
    sql: {
      databaseSize: 4096,
      exec(query, ...bindings) {
        if (/^\s*CREATE/.test(query)) return db.exec(query)
        const rows = db.prepare(query).all(...bindings)
        return { toArray: () => rows, rowsRead: rows.length, rowsWritten: /^SELECT/.test(query) ? 0 : 1 }
      },
    },
  }
}

class Bucket extends Map {
  async put(key, bytes, options) {
    assert.equal(options.storageClass, 'Standard')
    await this.delayPut
    this.set(key, bytes)
    if (this.failPut) throw new Error('Lost response after write')
    return { size: bytes.length }
  }
  async get(key) {
    if (this.failGet) throw new Error('Unavailable')
    const bytes = super.get(key)
    await this.delayGet
    return bytes ? { size: bytes.length, arrayBuffer: () => bytes.buffer.slice(0) } : null
  }
  async delete(keys) {
    if (this.failDelete) throw new Error('Delete unavailable')
    for (const key of keys) super.delete(key)
  }
  async list({ cursor = '' }) {
    const keys = [...this.keys()].sort().filter((k) => k > cursor)
    const objects = keys.slice(0, 2).map((key) => ({ key, size: super.get(key).byteLength }))
    return { objects, cursor: objects.at(-1)?.key, truncated: keys.length > 2 }
  }
}

const id = 'x'.repeat(22)
const otherId = 'y'.repeat(22)
const digest = '1'.repeat(64)
const data = (size) => new Uint8Array(size).fill(size)
const create = { op: 'create', id, digest, days: 1, bytes: data(8) }
const update = { op: 'update', id, digest, revision: 1, bytes: data(9) }
const revoke = { op: 'revoke', id, digest, revision: 1 }
const view = { op: 'view', id }

function fixture(t, options) {
  let now = Date.UTC(2026, 0, 10)
  const bucket = new Bucket()
  const db = storage(t)
  const restart = () => new ShareStore(db, { SHARE_BUCKET: bucket, ...options }, () => now)
  return { bucket, service: restart(), advance: (ms) => (now += ms), restart }
}

test('Updates use write-before-swap, require a revision, preserve expiry and release retired storage', async (t) => {
  const { service, bucket, advance, restart } = fixture(t)
  const first = await service.execute(create)
  assert.equal(first.revision, 1)
  assert.equal((await service.execute({ ...revoke, digest: '2'.repeat(64) })).status, 403)
  assert.equal((await service.execute({ ...update, revision: 0 })).status, 428)
  bucket.failPut = true
  assert.equal((await service.execute(update)).status, 503)
  assert.equal(service.metrics().storageBytes, 8)
  assert.equal(bucket.size, 1)
  assert.deepEqual((await restart().execute(view)).bytes, create.bytes)
  bucket.failPut = false
  advance(2000)
  const second = await service.execute(update)
  assert.equal(second.revision, 2)
  assert.equal(second.expiresAt, first.expiresAt)
  assert.equal(second.updatedAt, first.updatedAt + 2000)
  assert.equal(bucket.size, 1)
  assert.equal(service.metrics().storageBytes, 9)
  assert.equal((await service.execute(revoke)).status, 409)
  const renewed = await service.execute({ op: 'renew', id, digest, revision: 2, days: 7 })
  assert.equal(renewed.expiresAt, first.updatedAt + 2000 + 7 * DAY)
  assert.equal(renewed.updatedAt, second.updatedAt)
  assert.equal((await service.execute({ ...revoke, revision: 3 })).status, 200)
  assert.equal((await service.execute(view)).status, 404)
  assert.equal(service.metrics().storageBytes, 0)
})

test('Revoke and expiry block stale reads before physical cleanup, including cached reads', async (t) => {
  const { service, bucket, restart, advance } = fixture(t)
  await service.execute(create)
  const cold = restart()
  bucket.failGet = true
  assert.equal((await cold.execute(view)).status, 503)
  bucket.failGet = false
  const pending = Promise.withResolvers()
  bucket.delayGet = pending.promise
  const reading = cold.execute(view)
  bucket.failDelete = true
  assert.equal((await cold.execute(revoke)).status, 200)
  pending.resolve()
  assert.equal((await reading).status, 404)
  assert.equal(cold.metrics().storageBytes, 8)
  const next = await cold.execute({ ...create, id: otherId })
  advance(DAY)
  assert.equal((await cold.execute({ ...view, id: otherId })).status, 404)
  assert.equal((await cold.execute({ ...update, id: next.id })).status, 404)
  assert.equal(bucket.size, 2)
  bucket.failDelete = false
  await cold.maintenance()
  assert.equal(cold.metrics().storageBytes, 0)
  assert.equal(cold.metrics().active, 0)
  assert.equal(bucket.size, 0)
})

test('Concurrent updates never publish two winners or leave multiple snapshots', async (t) => {
  const { service, bucket } = fixture(t)
  await service.execute(create)
  const pending = Promise.withResolvers()
  bucket.delayPut = pending.promise
  const first = service.execute(update)
  const second = service.execute({ ...update, bytes: data(11) })
  pending.resolve()
  const results = await Promise.all([first, second])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  const winner = results[0].status === 200 ? 9 : 11
  assert.equal(service.metrics().storageBytes, winner)
  assert.equal(bucket.size, 1)
  assert.deepEqual((await service.execute(view)).bytes, data(winner))
  const metrics = JSON.stringify(service.metrics())
  assert.ok(!metrics.includes(id) && !metrics.includes(digest))
})

test('Revoke while a new snapshot is uploading cannot resurrect the share', async (t) => {
  const { service, bucket, restart } = fixture(t, { WARN_STORAGE_BYTES: 7 })
  await service.execute(create)
  assert.equal(service.metrics().usage.alerts.storageBytes, 1)
  const pending = Promise.withResolvers()
  bucket.delayPut = pending.promise
  const writing = service.execute(update)
  assert.equal((await service.execute(revoke)).status, 200)
  pending.resolve()
  assert.equal((await writing).status, 404)
  assert.equal((await restart().execute(view)).status, 404)
  assert.equal(service.metrics().storageBytes, 0)
  assert.equal(bucket.size, 0)
})

test('Reservations protect capacity, full storage still permits shrinking updates, reads and removal', async (t) => {
  const { service, bucket } = fixture(t, {
    WARN_STORAGE_BYTES: 6,
    MAX_STORAGE_BYTES: 8,
    EMERGENCY_STORAGE_BYTES: 16,
  })
  const pending = Promise.withResolvers()
  bucket.delayPut = pending.promise
  const first = service.execute(create)
  assert.equal((await service.execute({ ...create, id: otherId })).status, 507)
  pending.resolve()
  assert.equal((await first).status, 200)
  assert.equal(service.metrics().usage.alerts.storageBytes, 2)
  assert.equal((await service.execute(update)).status, 507)
  assert.equal((await service.execute({ ...update, bytes: data(6) })).status, 200)
  assert.equal(service.metrics().usage.alerts.storageBytes, 2)
  bucket.set('unexpected-object', data(10))
  await service.maintenance()
  assert.equal(service.metrics().storageBytes, 16)
  assert.equal(service.metrics().usage.alerts.storageBytes, 3)
  assert.equal((await service.execute({ ...update, revision: 2, bytes: data(1) })).status, 507)
  assert.equal((await service.execute(view)).status, 200)
  assert.equal((await service.execute({ ...revoke, revision: 2 })).status, 200)
  assert.equal(service.metrics().storageBytes, 10)
  assert.ok(bucket.has('unexpected-object'))
})

test('A paged inventory survives restarts, charges unknown objects and reclaims only owned orphans', async (t) => {
  const { service, bucket, restart } = fixture(t)
  await service.execute(create)
  await service.execute({ ...create, id: otherId })
  const orphan = 'snapshots/' + crypto.randomUUID() + '.gz'
  bucket.set(orphan, data(31))
  bucket.set('spare', data(5))
  await service.maintenance()
  assert.equal(service.metrics().scanning, true)
  const next = restart()
  await next.maintenance()
  assert.equal(next.metrics().scanning, false)
  assert.equal(next.metrics().usage.lastScan.observed, 52)
  assert.equal(next.metrics().usage.lastScan.orphans, 1)
  await next.maintenance()
  assert.equal(bucket.has(orphan), false)
  assert.equal(next.metrics().storageBytes, 21)
  assert.equal(next.metrics().externalBytes, 5)
  assert.equal(bucket.size, 3)
})

test('Sliding per-IP and per-share rates, including unauthorized requests and exact Retry-After', async (t) => {
  const { service, advance, restart } = fixture(t, {
    CREATE_PER_IP_HOUR: 2,
    VIEW_PER_IP_MINUTE: 2,
    UPDATE_PER_SHARE_MINUTE: 1,
    INVALID_PER_IP_MINUTE: 2,
  })
  const check = (action, ip = 'a') => service.gate({ ...action, ip })
  assert.equal(check(create).status, 200)
  advance(5000)
  assert.equal(check(create).status, 200)
  assert.equal(check(create).retryAfter, 3595)
  assert.equal(check(create, 'b').status, 200)
  assert.equal(restart().gate({ ...create, ip: 'a' }).status, 429)
  await service.execute(create)
  assert.equal(check({ ...update, digest: '5'.repeat(64) }, 'bad').status, 403)
  assert.equal(check({ ...update, digest: null }, 'bad').status, 403)
  assert.equal(check(view, 'bad').retryAfter, 60)
  assert.equal(check(update).status, 200)
  assert.equal(check(update, 'b').status, 429)
  assert.equal(check(view).status, 200)
  assert.equal(check(view).status, 200)
  assert.equal(check(view).retryAfter, 60)
  advance(60000)
  assert.equal(check(update).status, 200)
  assert.equal(check(view).status, 200)
})

test('Usage thresholds warn, stop new writes, then close sharing while preserving revocation', async (t) => {
  const { service, advance } = fixture(t, { WORKER_REQUESTS_DAY: 20 })
  await service.execute(create)
  const gate = (action) => service.gate({ ...action, ip: 'a' })
  for (let i = 1; i <= 14; i++) assert.equal(gate(view).status, 200)
  assert.equal(service.metrics().stage, 1)
  gate(view)
  gate(view)
  assert.equal(gate(create).status, 503)
  assert.equal(service.metrics().stage, 2)
  assert.equal(gate(view).status, 200)
  assert.equal(gate(view).status, 503)
  assert.equal(service.metrics().stage, 3)
  assert.equal(gate(revoke).status, 200)
  assert.equal((await service.execute(revoke)).status, 200)
  advance(DAY)
  assert.equal(gate(view).status, 200)
  assert.equal(service.metrics().stage, 0)
})

test('GraphQL rejects redirects, retains the previous sample on failure and enforces CPU thresholds', async (t) => {
  const { service } = fixture(t, { SHARE_ACCOUNT_ID: 'example', SHARE_ANALYTICS_TOKEN: 'test-secret' })
  const aggregate = { sum: { requests: 100, errors: 0 }, quantiles: { cpuTimeP50: 1000, cpuTimeP99: 9900 } }
  const sample = { data: { viewer: { accounts: [{ workersInvocationsAdaptive: [aggregate] }] } } }
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json(sample))
  await service.maintenance()
  assert.equal(request.mock.calls[0].arguments[1].redirect, 'manual')
  assert.equal(service.metrics().usage.analytics.cpuP99Us, 9900)
  assert.equal(service.metrics().stage, 3)
  request.mock.mockImplementation(async () => Response.redirect('https://example.com/'))
  await service.maintenance()
  assert.equal(service.metrics().usage.alerts.analyticsUnavailable, 1)
  assert.equal(service.metrics().stage, 3)
  assert.ok(!JSON.stringify(service.metrics()).includes('test-secret'))
})

test('optional storage alerts retry after a restart and never transmit project metadata', async (t) => {
  const { service, restart } = fixture(t, {
    WARN_STORAGE_BYTES: 7,
    SHARE_ALERT_WEBHOOK: 'https://admin.invalid/private',
  })
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }))
  assert.equal((await service.execute(create)).status, 200)
  await service.maintenance()
  assert.ok(service.metrics().usage.alertDeliveryFailedAt)
  request.mock.mockImplementation(async () => new Response(null, { status: 204 }))
  const live = restart()
  await live.maintenance()
  await live.maintenance()
  assert.equal(request.mock.callCount(), 2)
  const options = request.mock.calls[1].arguments[1]
  assert.equal(options.redirect, 'manual')
  assert.deepEqual(JSON.parse(options.body), {
    service: 'SM Board',
    alerts: [{ metric: 'storageBytes', stage: 1, value: 8, day: Date.UTC(2026, 0, 10) / DAY }],
  })
  assert.equal(live.metrics().usage.alertDeliveryFailedAt, undefined)
  assert.ok(!JSON.stringify(live.metrics()).includes('private'))
})

test('Rolling usage survives calendar changes and restarts, limits cron, but cleanup is always available', async (t) => {
  const { service, restart, bucket, advance } = fixture(t, { R2_A_MONTH: 2 })
  const list = t.mock.method(bucket, 'list')
  assert.equal((await service.execute({ ...create, days: 90 })).status, 200)
  advance(22 * DAY) // Feb 1: resetting by calendar month here would double the allowance.
  const february = restart()
  assert.equal(february.metrics().usage.classA, 1)
  await february.maintenance()
  assert.equal(february.metrics().usage.classA, 2)
  advance(9 * DAY)
  const paused = restart()
  assert.equal(paused.metrics().r2WindowDays, 32)
  assert.equal(paused.metrics().stage, 3)
  assert.equal((await paused.execute(update)).status, 503)
  assert.equal((await paused.execute(view)).status, 503)
  await paused.maintenance()
  assert.equal(list.mock.callCount(), 1)
  assert.equal((await paused.execute(revoke)).status, 200)
  assert.equal(bucket.size, 0)
  advance(DAY)
  const resumed = restart()
  assert.equal(resumed.metrics().usage.classA, 1)
  assert.equal(resumed.metrics().stage, 0)
  await resumed.maintenance()
  assert.equal(list.mock.callCount(), 2)
})

test('At 95 percent even a failed in-flight PUT prevents other uploads and LIST', async (t) => {
  const { service, bucket, restart, advance } = fixture(t, { R2_A_MONTH: 20 })
  const put = t.mock.method(bucket, 'put')
  const list = t.mock.method(bucket, 'list')
  await service.execute(create)
  bucket.failPut = true
  for (let i = 1; i < 14; i++) await service.execute(update)
  assert.equal(service.metrics().stage, 1)
  for (let i = 14; i < 18; i++) await service.execute(update)
  assert.equal(service.metrics().stage, 2)
  assert.equal((await service.execute({ ...create, id: otherId })).status, 503)
  const waiting = Promise.withResolvers()
  bucket.delayPut = waiting.promise
  const first = service.execute(update)
  assert.equal((await service.execute(update)).status, 503)
  assert.equal(put.mock.callCount(), 19)
  await service.maintenance()
  assert.equal(list.mock.callCount(), 0)
  waiting.resolve()
  assert.equal((await first).status, 503)
  const paused = restart()
  assert.equal(paused.metrics().stage, 3)
  assert.equal(paused.metrics().usage.classA, 19)
  advance(DAY)
  await paused.maintenance()
  assert.equal(list.mock.callCount(), 0)
  assert.equal(bucket.size, 0)
  assert.equal(paused.metrics().storageBytes, 0)
})

test('Cache hits are free, cold GET failures and concurrent reads consume the same durable budget', async (t) => {
  const { service, bucket, restart } = fixture(t, { R2_B_MONTH: 2 })
  await service.execute(create)
  await service.execute(view)
  assert.equal(service.metrics().usage.classB, 0)
  const get = t.mock.method(bucket, 'get')
  bucket.failGet = true
  assert.equal((await restart().execute(view)).status, 503)
  bucket.failGet = false
  const waiting = Promise.withResolvers()
  bucket.delayGet = waiting.promise
  const cold = restart()
  const first = cold.execute(view)
  assert.equal((await cold.execute(view)).status, 503)
  waiting.resolve()
  assert.equal((await first).status, 200)
  const paused = restart()
  assert.equal(paused.metrics().usage.classB, 2)
  assert.equal((await paused.execute(view)).status, 503)
  assert.equal(get.mock.callCount(), 2)
  assert.equal((await paused.execute(revoke)).status, 200)
})

test('A failed inventory page is charged before retry and cannot grow the Class A budget', async (t) => {
  const { service, restart, bucket } = fixture(t, { R2_A_MONTH: 1 })
  const list = t.mock.method(bucket, 'list', async () => {
    throw Error('temporarily unavailable')
  })
  await service.maintenance()
  await restart().maintenance()
  assert.equal(list.mock.callCount(), 1)
  assert.equal(restart().metrics().stage, 3)
})

test('A pending PUT cannot release its byte reservation while waiting past the upload lease', async (t) => {
  const { service, bucket, advance } = fixture(t, { MAX_STORAGE_BYTES: 8, EMERGENCY_STORAGE_BYTES: 9 })
  const waiting = Promise.withResolvers()
  bucket.delayPut = waiting.promise
  const pending = service.execute(create)
  advance(16 * 60000)
  await service.maintenance()
  assert.equal(service.metrics().storageBytes, 8)
  assert.equal((await service.execute({ ...create, id: otherId })).status, 507)
  waiting.resolve()
  assert.equal((await pending).status, 503)
  assert.equal(service.metrics().storageBytes, 0)
  assert.equal(bucket.size, 0)
})
