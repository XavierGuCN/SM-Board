import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { DAY } from '../cloudflare/quotas.mjs'
import { ShareStore } from '../cloudflare/shareStore.mjs'
import { PrivateStore } from '../cloudflare/privateStore.mjs'

class Bucket extends Map {
  async put(key, bytes, options) {
    assert.equal(options.storageClass, 'Standard')
    await this.putWait
    this.set(key, bytes)
    if (this.putError) throw Error('Missing PUT response')
    return { size: bytes.length }
  }
  async get(key) {
    const value = super.get(key)
    await this.getWait
    return value && { size: value.length, arrayBuffer: () => value.slice().buffer }
  }
  async list({ cursor = '' }) {
    const keys = [...this.keys()].sort().filter((key) => key > cursor)
    const objects = keys.slice(0, 2).map((key) => ({ key, size: super.get(key).length }))
    return { objects, cursor: objects.at(-1)?.key, truncated: keys.length > objects.length }
  }
  async delete(paths) {
    if (this.deleteError) throw Error('Bucket unavailable')
    for (const path of paths) super.delete(path)
  }
}

function fixture(t, options) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const storage = {
    transactionSync(callback) {
      db.exec('BEGIN')
      try {
        const result = callback()
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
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
  let now = Date.UTC(2026, 0, 1)
  const bucket = new Bucket()
  const env = { SHARE_BUCKET: new Bucket(), PRIVATE_BUCKET: bucket, ...options }
  const first = { owner: crypto.randomUUID(), token: 'a'.repeat(64) }
  const second = { owner: crypto.randomUUID(), token: 'b'.repeat(64) }
  const sessions = new Map([first, second].map(({ token, owner }) => [token, owner]))
  const restart = () => {
    const shares = new ShareStore(storage, env, () => now)
    const library = new PrivateStore(shares, (token) =>
      sessions.has(token) ? { status: 200, userId: sessions.get(token) } : { status: 401 },
    )
    return { shares, library, send: (action, user = first) => library.execute({ ...action, ...user }) }
  }
  return { ...restart(), first, second, sessions, bucket, restart, advance: (ms) => (now += ms) }
}

const create = { op: 'create', name: '时序 <1>', bytes: Uint8Array.of(5, 6, 7) }
const share = {
  op: 'create',
  id: 'x'.repeat(22),
  days: 1,
  digest: 'a'.repeat(64),
  bytes: Uint8Array.of(1),
}
const update = (id, n = 1) => ({ ...create, id, op: 'update', revision: n, bytes: Uint8Array.of(8, 9) })

test('Private projects and trash survive restarts and public expiry. Listing returns only metadata.', async (t) => {
  const { send, shares, bucket, advance, restart } = fixture(t)
  const { id, name, size, revision } = await send(create)
  assert.match(id, /^[0-9a-f-]{36}$/)
  assert.equal(name, create.name)
  assert.equal(size, 3)
  assert.equal(revision, 1)
  assert.equal((await shares.execute(share)).status, 200)
  const second = await send(create)
  assert.notEqual(id, second.id)
  assert.equal((await send({ op: 'trash', id, revision })).trashed, true)
  advance(3650 * DAY)
  const cold = restart()
  await cold.shares.maintenance()
  await cold.library.maintenance()
  assert.equal(cold.shares.bucket.size, 0)
  assert.equal(bucket.size, 2)
  const { projects, used, limit } = await cold.send({ op: 'list' })
  assert.equal(limit, 2_000_000_000)
  assert.equal(used, 6)
  assert.equal(projects.length, 2)
  const item = projects.find((p) => p.id === id)
  assert.deepEqual(Object.keys(item).sort(), ['id', 'name', 'revision', 'size', 'trashed', 'updatedAt'])
  assert.equal(item.trashed, true)
  assert.equal((await cold.send(update(id, 2))).status, 409)
  assert.equal((await cold.send({ op: 'restore', id, revision: 2 })).trashed, false)
  const renamed = await cold.send({ op: 'rename', id, name: 'Saved', revision: 3 })
  assert.equal(renamed.name, 'Saved')
  assert.equal(renamed.revision, 4)
  const result = await cold.send({ op: 'read', id })
  assert.equal(result.name, 'Saved')
  assert.deepEqual(result.bytes, create.bytes)
  assert.equal((await cold.send({ op: 'read', id, revision: 3 })).status, 409)
  assert.equal((await cold.send({ op: 'trash', id })).status, 428)
  assert.equal((await cold.send({ op: 'purge', id, revision: 4 })).status, 400)
  assert.equal((await cold.send({ ...create, name: ' ' })).status, 400)
  assert.equal((await cold.send({ op: 'read', id: crypto.randomUUID() })).status, 404)
  assert.ok(!JSON.stringify(cold.shares.metrics()).includes(id))
})

test('A rename rejects invalid fragments without changing the archived name or revision', async (t) => {
  const { send } = fixture(t)
  const { id, revision } = await send(create)
  const rename = (name) => send({ op: 'rename', id, revision, name })
  for (const name of ['a\nb', 'a\tb', 'a\rb', 'a\x01b', 'a\uD800b', 'a\uDFFFb', 'x'.repeat(257), '   ', null])
    assert.equal((await rename(name)).status, 400)
  const original = await send({ op: 'read', id, revision })
  assert.equal(original.name, create.name)
  assert.deepEqual(original.bytes, create.bytes)
  const renamed = await rename('  时序 🔧  ')
  assert.equal(renamed.name, '时序 🔧')
  assert.equal(renamed.revision, revision + 1)
})

test('A concurrent save, rename, or trash on a second device prevents stale publication', async (t) => {
  const { send, bucket, library } = fixture(t)
  const { id } = await send(create)
  const waiting = Promise.withResolvers()
  bucket.putWait = waiting.promise
  const first = send(update(id))
  const second = send(update(id))
  waiting.resolve()
  const results = await Promise.all([first, second])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  assert.equal(bucket.size, 1)
  assert.equal(library.usage().used, 2)
  const reading = Promise.withResolvers()
  bucket.getWait = reading.promise
  const read = send({ op: 'read', id })
  assert.equal((await send({ op: 'rename', id, revision: 2, name: 'Other device' })).status, 200)
  reading.resolve()
  assert.equal((await read).status, 409)
  const writing = Promise.withResolvers()
  bucket.putWait = writing.promise
  const write = send(update(id, 3))
  assert.equal((await send({ op: 'trash', id, revision: 3 })).status, 200)
  writing.resolve()
  assert.equal((await write).status, 409)
  assert.equal(bucket.size, 1)
  assert.equal((await send({ op: 'list' })).projects[0].trashed, true)
})

test('Reservations count parallel uploads, trash and failed cleanup against private capacity', async (t) => {
  const { send, bucket, restart } = fixture(t, { PRIVATE_STORAGE_BYTES: 5 })
  const waiting = Promise.withResolvers()
  bucket.putWait = waiting.promise
  const first = send(create)
  assert.equal((await send(create)).status, 507)
  waiting.resolve()
  const { id } = await first
  bucket.deleteError = true
  assert.equal((await send(update(id))).status, 200)
  const cold = restart()
  assert.equal(cold.library.usage().used, 5)
  assert.equal((await cold.send(update(id, 2))).status, 507)
  bucket.deleteError = false
  await cold.library.maintenance()
  assert.equal(cold.library.usage().used, 2)
  assert.equal((await cold.send({ op: 'trash', id, revision: 2 })).status, 200)
  await cold.send(create)
  assert.equal((await cold.send(create)).status, 507)
  assert.equal(bucket.size, 2)
})

test('A failed or interrupted upload never retires the last good object', async (t) => {
  const { send, bucket, advance, restart, library } = fixture(t)
  const { id } = await send(create)
  bucket.putError = true
  assert.equal((await send(update(id))).status, 503)
  assert.equal(bucket.size, 1)
  bucket.putError = false
  const waiting = Promise.withResolvers()
  bucket.putWait = waiting.promise
  const pending = send(update(id))
  advance(16 * 60_000)
  await library.maintenance()
  assert.equal(library.usage().used, 5)
  waiting.resolve()
  assert.equal((await pending).status, 503)
  assert.equal(library.usage().used, 3)
  assert.deepEqual((await restart().send({ op: 'read', id })).bytes, create.bytes)
})

test('Reconciliation preserves unindexed backups and resumes a paged scan after restart', async (t) => {
  const { send, bucket, library, restart } = fixture(t, { PRIVATE_STORAGE_BYTES: 7 })
  await send(create)
  const unknown = 'projects/' + crypto.randomUUID() + '.gz'
  bucket.set(unknown, Uint8Array.of(9, 2))
  bucket.set('backup', Uint8Array.of(1))
  await library.maintenance()
  const cold = restart()
  await cold.library.maintenance()
  await cold.library.maintenance()
  assert.equal(cold.library.usage().used, 6)
  assert.equal(bucket.size, 3)
  assert.equal(bucket.has(unknown), true)
  assert.equal((await cold.send(create)).status, 507)
  assert.equal(cold.shares.metrics().usage.classA, 3)
})

test('Public and owner workflows share persistent operation caps, including failed calls and cron', async (t) => {
  const { send, bucket, shares, restart, advance } = fixture(t, { R2_A_MONTH: 3 })
  assert.equal((await send(create)).status, 200)
  assert.equal((await shares.execute(share)).status, 200)
  bucket.putError = true
  assert.equal((await send(create)).status, 503)
  const cold = restart()
  const list = t.mock.method(bucket, 'list')
  await cold.library.maintenance()
  assert.equal(list.mock.callCount(), 0)
  assert.equal((await cold.shares.execute({ ...share, id: 'y'.repeat(22) })).status, 503)
  assert.equal((await cold.send(create)).status, 503)
  assert.equal(cold.shares.metrics().usage.classA, 3)
  advance(32 * DAY)
  await cold.library.maintenance()
  assert.equal(list.mock.callCount(), 1)
  assert.equal(cold.shares.metrics().usage.classA, 1)
})

test('Each account sees only its own items, trash and byte total even after restart', async (t) => {
  const { first, second, send, restart, bucket } = fixture(t, { PRIVATE_STORAGE_BYTES: 7 })
  const a = await send(create)
  const b = await send({ ...create, name: 'Other account', bytes: Uint8Array.of(3, 4) }, second)
  assert.equal(a.status, 200)
  assert.equal(b.status, 200)
  assert.equal((await send({ op: 'trash', id: a.id, revision: a.revision })).status, 200)
  const cold = restart()
  const mine = await cold.send({ op: 'list' })
  const theirs = await cold.send({ op: 'list' }, second)
  assert.equal(mine.projects.length, 1)
  assert.equal(mine.projects[0].trashed, true)
  assert.equal(mine.projects[0].id, a.id)
  assert.equal(theirs.projects.length, 1)
  assert.equal(theirs.projects[0].id, b.id)
  assert.equal(mine.used, 3)
  assert.equal(theirs.used, 2)
  assert.equal(cold.library.usage().used, 5)
  assert.equal((await cold.send(create, second)).status, 507)
  const archived = await cold.send({ op: 'read', id: a.id })
  assert.deepEqual(archived.bytes, create.bytes)
  assert.equal(bucket.size, 2)
  const responses = JSON.stringify([a, b, mine, theirs, archived])
  for (const value of [first.owner, first.token, second.owner, second.token])
    assert.ok(!responses.includes(value))
})

test('Foreign project IDs return 404 across all operations without reading or writing R2', async (t) => {
  const { send, first, second, library, shares } = fixture(t)
  const { id, revision } = await send(create)
  const foreign = [
    { op: 'read', id },
    { op: 'read', id, revision: 999 },
    update(id),
    { op: 'rename', id, name: 'Changed', revision },
    { op: 'trash', id, revision },
    { op: 'restore', id, revision },
  ]
  for (const action of foreign) {
    const result = await send(action, second)
    assert.equal(result.status, 404)
    assert.deepEqual(result, await send({ ...action, id: crypto.randomUUID() }, second))
  }
  assert.equal((await send({ op: 'trash', id, revision })).status, 200)
  assert.equal((await send({ op: 'restore', id, revision: 2 }, second)).status, 404)
  assert.equal((await send({ op: 'list' })).projects[0].trashed, true)
  assert.equal((await send({ op: 'read', id }, { ...second, owner: first.owner })).status, 401)
  assert.equal((await library.execute({ op: 'list' })).status, 401)
  assert.equal((await library.execute({ ...create, owner: first.owner })).status, 401)
  assert.equal(shares.metrics().usage.classA, 1)
  assert.equal(shares.metrics().usage.classB, 0)
})

test('Revoked sessions cannot access in-flight reads, publish a pending update or create new content', async (t) => {
  const { send, first, second, sessions, library, bucket } = fixture(t)
  const { id } = await send(create)
  const waiting = Promise.withResolvers()
  bucket.putWait = waiting.promise
  bucket.getWait = waiting.promise
  const reading = send({ op: 'read', id })
  const creating = send(create)
  const updating = send(update(id))
  assert.equal(library.usage().used, 8)
  sessions.delete(first.token)
  waiting.resolve()
  for (const result of await Promise.all([reading, creating, updating])) {
    assert.equal(result.status, 401)
    assert.equal(result.bytes, undefined)
    assert.equal(result.name, undefined)
  }
  assert.equal((await send({ op: 'list' })).status, 401)
  assert.equal((await send({ op: 'trash', id, revision: 1 })).status, 401)
  assert.equal((await send({ op: 'list' }, second)).projects.length, 0)
  assert.equal(bucket.size, 1)
  assert.equal(library.usage().used, 3)
  const reopened = { owner: first.owner, token: 'c'.repeat(64) }
  sessions.set(reopened.token, reopened.owner)
  const saved = await send({ op: 'read', id }, reopened)
  assert.equal(saved.revision, 1)
  assert.deepEqual(saved.bytes, create.bytes)
})
