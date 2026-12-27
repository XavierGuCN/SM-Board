import { DAY } from './quotas.mjs'

const MAX_BYTES = 2_000_000_000
const LEASE = 15 * 60_000
const unavailable = { status: 503, error: 'Cloud storage is temporarily unavailable.' }
const denied = { status: 401, error: 'Please sign in again.' }
const invalid = { status: 400, error: 'Invalid cloud project request.' }
const missing = { status: 404, error: 'Cloud project not found.' }
const conflict = { status: 409, error: 'The cloud project changed. Reopen it or save a new copy.' }
const fields = 'SELECT p.*, o.size FROM private_projects p JOIN private_objects o USING (path)'
// Renames bypass bundle validation. The overlay must remain a valid, single
// line project name when opening, downloading or duplicating the archive.
function validName(name) {
  return (
    typeof name === 'string' &&
    name.length <= 256 &&
    name.trim() !== '' &&
    !/[\x00-\x1f\uD800-\uDFFF]/u.test(name)
  )
}

const info = ({ id, name, revision, updatedAt, size, trashed }) => ({
  id,
  name,
  revision,
  updatedAt,
  size,
  trashed: !!trashed,
})

// Only the owner-authenticated Worker calls this API. Keep the index and R2
// keys entirely separate from expiring shares. Share the persistent request
// budget and the DO event loop so both services reserve costs before R2 I/O.
export class PrivateStore {
  constructor(store, checkSession) {
    const { storage, budget, env, now } = store
    this.storage = storage
    this.budget = budget
    this.bucket = env.PRIVATE_BUCKET
    this.now = now
    this.checkSession = checkSession
    this.uploading = new Set()
    const limit = Number(env.PRIVATE_STORAGE_BYTES ?? MAX_BYTES)
    this.limit = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, MAX_BYTES) : 0
    storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS private_objects (
        path TEXT PRIMARY KEY, size INTEGER NOT NULL, purgeAfter INTEGER
      );
      CREATE INDEX IF NOT EXISTS private_cleanup ON private_objects(purgeAfter) WHERE purgeAfter IS NOT NULL;
      CREATE TABLE IF NOT EXISTS private_projects (
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, revision INTEGER NOT NULL,
        updatedAt INTEGER NOT NULL, trashed INTEGER NOT NULL, path TEXT UNIQUE NOT NULL REFERENCES private_objects(path)
      );
      CREATE INDEX IF NOT EXISTS private_by_owner ON private_projects(owner,updatedAt DESC,id);
      CREATE TABLE IF NOT EXISTS private_inventory (
        id INTEGER PRIMARY KEY, tracked INTEGER NOT NULL DEFAULT 0 CHECK(tracked>=0),
        external INTEGER NOT NULL DEFAULT 0, lastScan INTEGER, cursor TEXT, untracked INTEGER NOT NULL DEFAULT 0
      );
      INSERT OR IGNORE INTO private_inventory(id) VALUES (1);
    `)
  }

  sql = (query, ...bindings) => this.budget.query(query, ...bindings)

  usage() {
    const { tracked, external } = this.sql('SELECT tracked,external FROM private_inventory WHERE id=1')[0]
    return { used: tracked + external, limit: this.limit }
  }

  authorized({ owner, token }) {
    if (!owner || !token || !this.checkSession) return false
    const session = this.checkSession(token)
    return session?.status === 200 && session.userId === owner
  }

  lookup(owner, id) {
    return this.sql(fields + ' WHERE p.owner=? AND p.id=?', owner, id)[0]
  }

  check({ op, revision }, row) {
    if (op === 'create') return row ? conflict : null
    if (!row) return missing
    if (op === 'read' && revision == null) return null
    if (!Number.isSafeInteger(revision) || revision <= 0)
      return { status: 428, error: 'A cloud project revision is required.' }
    if (row.revision !== revision || (op !== 'read' && !!row.trashed !== (op === 'restore'))) return conflict
    return null
  }

  async execute(action) {
    const { op, name, bytes, owner } = action
    const c = this.budget.reset(this.now())
    c.requests++
    c.rpc++
    try {
      if (!this.bucket) return unavailable
      if (!this.authorized(action)) return denied
      if (op === 'list') {
        const projects = this.sql(fields + ' WHERE p.owner=? ORDER BY p.updatedAt DESC,p.id', owner).map(info)
        // Include the signed-in user's trash but never reveal other owners'
        // usage, temporary uploads or the administrative inventory.
        const used = projects.reduce((sum, row) => sum + row.size, 0)
        return { status: 200, projects, used, limit: this.limit }
      }
      if (!['create', 'update', 'read', 'rename', 'trash', 'restore'].includes(op)) return invalid
      const id = op === 'create' ? crypto.randomUUID() : action.id
      if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) return invalid
      if ((op === 'create' || op === 'rename' || (op === 'update' && name !== undefined)) && !validName(name))
        return invalid
      const row = this.lookup(owner, id)
      const error = this.check(action, row)
      if (error) return error
      if (op === 'read') return await this.read(action, row)
      if (op === 'create' || op === 'update') {
        if (!(bytes instanceof Uint8Array) || !bytes.length) return invalid
        if (this.budget.pressure() >= 2) return unavailable
        return await this.write({ ...action, id }, row)
      }
      // Trash and restore only change metadata. There is no trash expiry,
      // purge endpoint or lifecycle rule. Keep counting all retained bytes.
      this.sql(
        'UPDATE private_projects SET name=?,trashed=?,revision=revision+1,updatedAt=? WHERE owner=? AND id=?',
        op === 'rename' ? name.trim() : row.name,
        op === 'trash' ? 1 : 0,
        this.now(),
        owner,
        id,
      )
      return { status: 200, ...info(this.lookup(owner, id)) }
    } catch {
      c.failures++
      return unavailable
    } finally {
      this.budget.flush()
    }
  }

  async read(action, row) {
    if (!this.budget.reserveR2('classB', this.now())) return unavailable
    const object = await this.bucket.get(row.path)
    if (!this.authorized(action)) return denied
    const bytes = object?.size === row.size ? new Uint8Array(await object.arrayBuffer()) : null
    if (!this.authorized(action)) return denied
    if (this.lookup(action.owner, row.id)?.revision !== row.revision) return conflict
    if (bytes?.length !== row.size) return unavailable
    return { status: 200, ...info(row), bytes }
  }

  async write(action, previous) {
    const { id, bytes, name, owner } = action
    const size = bytes.length
    const { used, limit } = this.usage()
    // Even temporary uploads and pending deletions count toward the cap.
    if (used + size > limit) return { status: 507, error: 'Private cloud storage is full.' }
    const now = this.now()
    if (!this.budget.reserveR2('classA', now)) return unavailable
    const path = 'projects/' + crypto.randomUUID() + '.gz'
    this.storage.transactionSync(() => {
      this.sql('INSERT INTO private_objects VALUES (?,?,?)', path, size, now + LEASE)
      this.sql('UPDATE private_inventory SET tracked=tracked+? WHERE id=1', size)
    })
    this.uploading.add(path)
    let result
    try {
      const saved = await this.bucket.put(path, bytes, {
        storageClass: 'Standard',
        httpMetadata: { contentType: 'application/gzip', cacheControl: 'private, no-store' },
      })
      if (saved?.size !== size) throw Error('Incomplete cloud write')
      result = this.storage.transactionSync(() => {
        // A second device or admin may have changed the project or revoked
        // the session during PUT. Verify again before switching the pointer.
        if (!this.authorized(action)) return denied
        const error = this.check(action, this.lookup(owner, id))
        if (error) return error
        const at = this.now()
        const activated = this.sql(
          'UPDATE private_objects SET purgeAfter=NULL WHERE path=? AND purgeAfter>? RETURNING path',
          path,
          at,
        )
        if (!activated.length) return unavailable
        if (previous) {
          this.sql(
            'UPDATE private_projects SET name=?,revision=revision+1,updatedAt=?,path=? WHERE owner=? AND id=?',
            name === undefined ? previous.name : name.trim(),
            at,
            path,
            owner,
            id,
          )
          this.sql('UPDATE private_objects SET purgeAfter=0 WHERE path=?', previous.path)
        } else {
          this.sql('INSERT INTO private_projects VALUES (?,?,?,1,?,0,?)', id, owner, name.trim(), at, path)
        }
        return { status: 200, ...info(this.lookup(owner, id)) }
      })
    } catch {
      this.budget.counters.failures++
      result = unavailable
    } finally {
      this.uploading.delete(path)
    }
    if (result.status !== 200) await this.discard([path])
    else if (previous) {
      await this.discard([previous.path])
      if (!this.authorized(action)) return denied
    }
    return result
  }

  async discard(paths) {
    if (!paths.length) return
    try {
      await this.bucket.delete(paths)
      this.storage.transactionSync(() => {
        let total = 0
        for (const path of paths) {
          const row = this.sql(
            'DELETE FROM private_objects WHERE path=? AND purgeAfter IS NOT NULL RETURNING size',
            path,
          )[0]
          total += row?.size ?? 0
        }
        if (total) this.sql('UPDATE private_inventory SET tracked=tracked-? WHERE id=1', total)
      })
    } catch {
      // Maintenance retries retired objects, including interrupted uploads.
      this.budget.counters.failures++
    }
  }

  // A private object without an index entry could be the owner's last
  // remaining copy. Charge it to the budget, never infer permission to delete.
  async reconcile(now) {
    const scan = this.sql('SELECT * FROM private_inventory WHERE id=1')[0]
    if (scan.lastScan !== null && scan.lastScan > now - DAY) return
    if (!this.budget.reserveR2('classA', now)) return
    const page = await this.bucket.list({ limit: 1000, cursor: scan.cursor ?? undefined })
    let untracked = scan.untracked
    for (let i = 0; i < page.objects.length; i += 100) {
      const items = page.objects.slice(i, i + 100)
      const keys = items.map(({ key }) => key)
      const rows = this.sql(
        'SELECT path,size FROM private_objects WHERE path IN (' + keys.map(() => '?').join(',') + ')',
        ...keys,
      )
      const tracked = new Map(rows.map(({ path, size }) => [path, size]))
      for (const { key, size } of items) untracked += Math.max(0, size - (tracked.get(key) ?? 0))
    }
    if (page.truncated)
      this.sql('UPDATE private_inventory SET cursor=?,untracked=? WHERE id=1', page.cursor, untracked)
    else
      this.sql(
        'UPDATE private_inventory SET cursor=NULL,untracked=0,external=?,lastScan=? WHERE id=1',
        untracked,
        now,
      )
  }

  async maintenance() {
    if (this.busy) return
    this.busy = true
    const now = this.now()
    this.budget.reset(now)
    try {
      const pending = this.sql(
        'SELECT path FROM private_objects WHERE purgeAfter<=? AND NOT EXISTS (SELECT 1 FROM private_projects WHERE private_projects.path=private_objects.path) LIMIT 250',
        now,
      )
      await this.discard(pending.map(({ path }) => path).filter((path) => !this.uploading.has(path)))
      await this.reconcile(now)
    } catch {
      const c = this.budget.counters
      this.budget.warn('privateMaintenanceFailure', 1, ++c.failures)
    } finally {
      this.busy = false
      this.budget.flush(true)
    }
  }
}
