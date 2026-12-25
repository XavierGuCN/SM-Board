import { Budget, DAY, R2_WINDOW_DAYS, unavailable, workerSample } from './quotas.mjs'

const expired = { status: 404, error: 'This shared project has expired or is no longer available.' }
const conflict = { status: 409, error: 'The shared project has changed. Reopen Share and try again.' }
const forbidden = { status: 403, error: 'A valid management token is required.' }
const invalid = { status: 400, error: 'Invalid share request.' }
const ok = { status: 200 }
const timeout = 15 * 60000
const cacheLimit = 8 * 1024 * 1024
const encoder = new TextEncoder()

function matches(stored, digest) {
  if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) return false
  // Workers has a native timing-safe comparison. Node's Web Crypto does not.
  if (crypto.subtle.timingSafeEqual)
    return crypto.subtle.timingSafeEqual(encoder.encode(stored), encoder.encode(digest))
  let difference = 0
  for (let i = 0; i < 64; i++) difference |= stored.charCodeAt(i) ^ digest.charCodeAt(i)
  return difference === 0
}

function metadata({ id, revision, updatedAt, expiresAt }) {
  return { status: 200, id, revision, updatedAt, expiresAt }
}

// The public ID never identifies a mutable R2 key. Only the SQL pointer makes
// a completed upload visible. Any uncommitted object is already on the
// cleanup queue, even if the isolate is evicted during an R2 operation.
export class ShareStore {
  constructor(storage, env, now = Date.now) {
    this.storage = storage
    this.env = env
    this.now = now
    this.bucket = env.SHARE_BUCKET
    this.budget = new Budget(storage.sql, env, now())
    this.cache = new Map()
    this.cachedBytes = 0
    this.creating = 0
    this.uploading = new Set()
    storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS shares (
        id TEXT PRIMARY KEY, digest TEXT NOT NULL, revision INTEGER NOT NULL,
        updatedAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL,
        path TEXT NOT NULL, bytes INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS expirations ON shares(expiresAt);
      CREATE TABLE IF NOT EXISTS objects (
        path TEXT PRIMARY KEY, bytes INTEGER NOT NULL, purgeAfter INTEGER
      );
      CREATE INDEX IF NOT EXISTS removals ON objects(purgeAfter) WHERE purgeAfter IS NOT NULL;
      CREATE TABLE IF NOT EXISTS inventory (
        id INTEGER PRIMARY KEY, bytes INTEGER NOT NULL DEFAULT 0 CHECK(bytes>=0),
        external INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 0,
        generation INTEGER NOT NULL DEFAULT 0
      );
      INSERT OR IGNORE INTO inventory(id) VALUES (1);
    `)
  }

  sql = (statement, ...params) => this.budget.query(statement, ...params)

  start() {
    const counters = this.budget.reset(this.now())
    counters.rpc++
    return counters
  }

  inventory() {
    return this.sql('SELECT * FROM inventory WHERE id=1')[0]
  }

  lookup(id) {
    return this.sql('SELECT * FROM shares WHERE id=?', id)[0]
  }

  check({ op, digest, revision }, row, now) {
    if (op === 'create') return row ? conflict : null
    if (!row || row.expiresAt <= now) return expired
    if (op === 'view') return null
    if (!matches(row.digest, digest)) return forbidden
    if (op !== 'status' && !revision) return { status: 428, error: 'Missing project revision.' }
    if (op !== 'status' && row.revision !== revision) return conflict
    return null
  }

  gate(action) {
    const c = this.start()
    const now = this.now()
    const error = this.budget.gate(action, now, () => this.check(action, this.lookup(action.id), now))
    if (error?.status === 429) c.throttled++
    this.budget.flush()
    if (!error && action.op === 'config') {
      const { bytes, external } = this.inventory()
      const limits = this.budget.limits
      const paused =
        bytes + external >= limits.MAX_STORAGE_BYTES ||
        this.budget.pressure() >= 2 ||
        c.created + this.creating >= limits.MAX_NEW_SHARES_PER_DAY
      return { ...ok, paused }
    }
    return error || ok
  }

  forget(path) {
    const entry = this.cache.get(path)
    if (!entry) return
    this.cache.delete(path)
    this.cachedBytes -= entry.bytes.byteLength
  }

  remember(path, bytes) {
    this.forget(path)
    if (bytes.byteLength > cacheLimit) return
    while (this.cachedBytes + bytes.byteLength > cacheLimit) this.forget(this.cache.keys().next().value)
    this.cache.set(path, { bytes, until: this.now() + 300000 })
    this.cachedBytes += bytes.byteLength
  }

  async view(action, row) {
    const entry = this.cache.get(row.path)
    if (entry?.until > this.now()) return { ...metadata(row), bytes: entry.bytes }
    if (!this.budget.reserveR2('classB', this.now())) return unavailable
    const object = await this.bucket.get(row.path)
    const bytes = object?.size === row.bytes ? new Uint8Array(await object.arrayBuffer()) : null
    // A revocation, renewal, update or expiry can race an in-flight read.
    const current = this.lookup(row.id)
    const error = this.check(action, current, this.now())
    if (error) return error
    if (row.path !== current.path) return conflict
    if (!bytes || bytes.byteLength !== current.bytes) return unavailable
    this.remember(current.path, bytes)
    return { ...metadata(current), bytes }
  }

  reserve(path, size, purgeAfter) {
    this.sql('INSERT INTO objects VALUES(?,?,?)', path, size, purgeAfter)
    this.sql('UPDATE inventory SET bytes=bytes+?, generation=generation+1 WHERE id=1', size)
  }

  retire(row) {
    this.sql('DELETE FROM shares WHERE id=?', row.id)
    this.sql('UPDATE objects SET purgeAfter=0 WHERE path=?', row.path)
    this.sql('UPDATE inventory SET active=active-1 WHERE id=1')
    this.forget(row.path)
  }

  async discard(paths) {
    if (!paths.length) return
    // Keep charging for retired objects until the physical delete succeeds.
    // Concurrent cleanups can delete the same key, but release its bytes once.
    try {
      await this.bucket.delete(paths)
      this.storage.transactionSync(() => {
        let released = 0
        for (const path of paths) {
          const item = this.sql(
            'DELETE FROM objects WHERE path=? AND purgeAfter IS NOT NULL RETURNING bytes',
            path,
          )[0]
          released += item?.bytes ?? 0
        }
        if (released)
          this.sql('UPDATE inventory SET bytes=bytes-?, generation=generation+1 WHERE id=1', released)
      })
    } catch {
      this.budget.counters.failures++
    }
  }

  async write(action, previous) {
    const { id, bytes, digest, days } = action
    const size = bytes.byteLength
    const now = this.now()
    const c = this.budget.counters
    const { bytes: tracked, external } = this.inventory()
    const full = this.budget.storage(tracked + external, size, previous?.bytes ?? 0)
    if (full) return full
    if (!previous && c.created + this.creating >= this.budget.limits.MAX_NEW_SHARES_PER_DAY)
      return {
        status: 429,
        error: 'Daily sharing limit reached.',
        retryAfter: Math.ceil((DAY - (now % DAY)) / 1000),
      }

    if (!this.budget.reserveR2('classA', now)) return unavailable
    const path = 'snapshots/' + crypto.randomUUID() + '.gz'
    this.storage.transactionSync(() => this.reserve(path, size, now + timeout))
    this.uploading.add(path)
    if (!previous) this.creating++
    let result
    try {
      const saved = await this.bucket.put(path, bytes, {
        storageClass: 'Standard',
        httpMetadata: { contentType: 'application/gzip', cacheControl: 'private, no-store' },
      })
      if (saved?.size !== size) throw new Error('Upload failed')
      result = this.storage.transactionSync(() => {
        const at = this.now()
        // Recheck in the same transaction as publication. No async calls here.
        const error = this.check(action, this.lookup(id), at)
        if (error) return error
        const activated = this.sql(
          'UPDATE objects SET purgeAfter=NULL WHERE path=? AND purgeAfter>? RETURNING path',
          path,
          at,
        )
        if (!activated.length) return unavailable
        const revision = (previous?.revision ?? 0) + 1
        const expiresAt = previous ? previous.expiresAt : at + days * DAY
        if (previous) this.retire(previous)
        this.sql('INSERT INTO shares VALUES (?,?,?,?,?,?,?)', id, digest, revision, at, expiresAt, path, size)
        this.sql('UPDATE inventory SET active=active+1 WHERE id=1')
        return metadata({ id, revision, updatedAt: at, expiresAt })
      })
    } catch {
      c.failures++
      result = unavailable
    } finally {
      this.uploading.delete(path)
      if (!previous) this.creating--
    }
    if (result.status !== 200) {
      await this.discard([path])
    } else {
      if (previous) c.updated++
      else c.created++
      this.remember(path, bytes)
      this.budget.flush(true)
      if (previous) await this.discard([previous.path])
    }
    const inventory = this.inventory()
    this.budget.storage(inventory.bytes + inventory.external)
    return result
  }

  async execute(action) {
    this.start()
    const { op, id, days, bytes, digest } = action
    if (!/^[\w-]{22}$/.test(id) || !['view', 'status', 'create', 'update', 'renew', 'revoke'].includes(op))
      return invalid
    if ((op === 'create' || op === 'renew') && ![1, 7, 30, 90].includes(days)) return invalid
    if (
      (op === 'create' || op === 'update') &&
      (!/^[a-f0-9]{64}$/.test(digest) || !(bytes instanceof Uint8Array) || bytes.byteLength < 1)
    )
      return invalid
    try {
      const now = this.now()
      const row = this.lookup(id)
      const error = this.check(action, row, now)
      if (error) return error
      const stage = this.budget.pressure()
      if (op !== 'revoke' && (stage >= 3 || (stage === 2 && op === 'create'))) return unavailable
      if (op === 'view') return await this.view(action, row)
      if (op === 'status') return metadata(row)
      if (op === 'revoke') {
        this.storage.transactionSync(() => this.retire(row))
        await this.discard([row.path])
        return metadata(row)
      }
      if (op === 'renew') {
        const expiresAt = Math.max(row.expiresAt, now + days * DAY)
        this.sql('UPDATE shares SET expiresAt=?, revision=revision+1 WHERE id=?', expiresAt, id)
        return metadata({ ...row, revision: row.revision + 1, expiresAt })
      }
      return await this.write(action, row)
    } catch {
      this.budget.counters.failures++
      return unavailable
    } finally {
      this.budget.flush()
    }
  }

  // Advance one bounded page per scheduled invocation. Include foreign data
  // in the dedicated bucket's billable estimate but never delete it.
  async reconcile(now) {
    const c = this.budget.counters
    if (!c.scan && c.lastScan?.at > now - DAY) return
    const scan = c.scan
      ? { ...c.scan }
      : { observed: 0, external: 0, orphans: 0, generation: this.inventory().generation }
    if (!this.budget.reserveR2('classA', this.now())) return
    const page = await this.bucket.list({ limit: 1000, cursor: scan.cursor })
    this.storage.transactionSync(() => {
      // SQLite Durable Objects allow at most 100 bound values per statement.
      for (let i = 0; i < page.objects.length; i += 100) {
        const items = page.objects.slice(i, i + 100)
        const keys = items.map((item) => item.key)
        const tracked = new Map(
          this.sql(
            'SELECT path,bytes FROM objects WHERE path IN (' + keys.map(() => '?').join(',') + ')',
            ...keys,
          ).map(({ path, bytes }) => [path, bytes]),
        )
        for (const { key, size } of items) {
          scan.observed += size
          if (tracked.has(key)) {
            const delta = size - tracked.get(key)
            if (delta) {
              this.sql('UPDATE objects SET bytes=? WHERE path=?', size, key)
              this.sql('UPDATE inventory SET bytes=bytes+? WHERE id=1', delta)
              this.forget(key)
              this.budget.warn('objectSizeMismatch', 1, Math.abs(delta))
            }
          } else if (/^snapshots\/[a-f0-9-]{36}\.gz$/.test(key)) {
            this.reserve(key, size, 0)
            scan.orphans++
          } else scan.external += size
        }
      }
      if (page.truncated) {
        c.scan = { ...scan, cursor: page.cursor }
      } else {
        this.sql('UPDATE inventory SET external=? WHERE id=1', scan.external)
        const { generation, bytes } = this.inventory()
        const changed = generation !== scan.generation
        const drift = scan.observed - scan.external - bytes
        c.lastScan = { at: now, observed: scan.observed, orphans: scan.orphans, changed, drift }
        if (!changed && drift) this.budget.warn('reconciliationDrift', 1, drift)
        if (scan.orphans) this.budget.warn('orphanCount', 1, scan.orphans)
        c.scan = null
      }
    })
  }

  async maintenance() {
    if (this.busy) return
    this.busy = true
    const c = this.start()
    const now = this.now()
    try {
      this.budget.cleanup(now)
      this.storage.transactionSync(() => {
        const expired = this.sql(
          'SELECT id,path FROM shares WHERE expiresAt<=? ORDER BY expiresAt LIMIT 250',
          now,
        )
        for (const row of expired) this.retire(row)
      })
      const pending = this.sql(
        'SELECT path FROM objects WHERE purgeAfter<=? ORDER BY purgeAfter LIMIT 500',
        now,
      )
      // A slow PUT may outlive its lease. Keep the bytes reserved until it
      // settles. After eviction, the normal orphan timeout still applies.
      await this.discard(pending.map(({ path }) => path).filter((path) => !this.uploading.has(path)))
      for (const [path, entry] of this.cache) if (entry.until <= now) this.forget(path)
      await this.reconcile(now)
      if (this.env.SHARE_ANALYTICS_TOKEN && this.env.SHARE_ACCOUNT_ID) {
        try {
          c.analytics = await workerSample(this.env, now)
        } catch {
          this.budget.warn('analyticsUnavailable', 1, 1)
        }
      }
      this.budget.pressure()
      const inventory = this.inventory()
      this.budget.storage(inventory.bytes + inventory.external)
    } catch {
      c.failures++
      this.budget.warn('maintenanceFailure', 1, c.failures)
    } finally {
      await this.budget.notify(this.env.SHARE_ALERT_WEBHOOK, now)
      this.busy = false
      this.budget.flush(true)
    }
  }

  metrics() {
    const c = this.start()
    const inventory = this.inventory()
    const { scan, r2Days, ...usage } = c
    const storageBytes = inventory.bytes + inventory.external
    return {
      limits: this.budget.limits,
      usage,
      r2WindowDays: R2_WINDOW_DAYS,
      storageBytes,
      externalBytes: inventory.external,
      active: inventory.active,
      scanning: !!scan,
      sqliteBytes: this.storage.sql.databaseSize,
      stage: this.budget.pressure(),
    }
  }
}
