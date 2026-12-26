// Shared guardrails for the public snapshot and private project buckets. Actual account-wide bills and enforcement
// belong to Cloudflare. Other Workers and buckets can use the same allowances.
export const DAY = 86400000
// Today and the preceding 31 UTC dates cover every interval of up to 31 days,
// even if account billing cycles begin in the middle of a UTC day.
export const R2_WINDOW_DAYS = 32
const MINUTE = 60000
const HOUR = 60 * MINUTE
const defaults = {
  CREATE_PER_IP_HOUR: 20,
  UPDATE_PER_SHARE_MINUTE: 10,
  VIEW_PER_IP_MINUTE: 120,
  INVALID_PER_IP_MINUTE: 30,
  MAX_SHARE_REQUESTS_PER_HOUR: 10000,
  MAX_NEW_SHARES_PER_DAY: 3000,
  WARN_STORAGE_BYTES: 6_000_000_000,
  MAX_STORAGE_BYTES: 7_000_000_000,
  EMERGENCY_STORAGE_BYTES: 7_000_000_000,
  R2_A_MONTH: 800_000,
  R2_B_MONTH: 8_000_000,
  WORKER_REQUESTS_DAY: 100_000,
  WORKER_CPU_P99_US: 10000,
  DO_REQUESTS_DAY: 100_000,
  DO_ROWS_READ_DAY: 5_000_000,
  DO_ROWS_WRITTEN_DAY: 100_000,
  DO_DURATION_GBS_DAY: 13000,
  DO_STORAGE_BYTES: 1_000_000_000,
  USAGE_WARNING_PERCENT: 70,
  USAGE_LIMIT_PERCENT: 85,
  USAGE_EMERGENCY_PERCENT: 95,
}

export function limits(env) {
  const result = {}
  for (const [name, defaultValue] of Object.entries(defaults)) {
    const value = Number(env[name] ?? defaultValue)
    if (!Number.isSafeInteger(value) || value < 1) throw new Error('Invalid sharing limit: ' + name)
    result[name] = value
  }
  const { USAGE_WARNING_PERCENT: warn, USAGE_LIMIT_PERCENT: limit, USAGE_EMERGENCY_PERCENT: emergency } = result
  if (!(warn < limit && limit < emergency && emergency <= 100)) throw new Error('Invalid usage thresholds')
  // A configuration typo must never raise these guards above the free budget.
  for (const key of ['R2_A_MONTH', 'R2_B_MONTH', 'EMERGENCY_STORAGE_BYTES'])
    result[key] = Math.min(result[key], defaults[key])
  // Even if the private UI is temporarily disabled its objects persist.
  // Reserve 2 GB for the private library, plus 1 GB of account headroom.
  result.MAX_STORAGE_BYTES = Math.min(result.MAX_STORAGE_BYTES, result.EMERGENCY_STORAGE_BYTES)
  return result
}

const retry = (until, now) => Math.max(1, Math.ceil((until - now) / 1000))
const throttled = (until, now) => ({
  status: 429,
  error: 'Too many requests. Please try again later.',
  retryAfter: retry(until, now),
})
export const unavailable = {
  status: 503,
  error: 'Sharing is temporarily unavailable. Please try again later.',
  retryAfter: 600,
}

// Account Analytics offers CPU quantiles. Date.now() around a Worker request
// measures neither CPU time nor billable duration. Avoid per-request telemetry.
export async function workerSample(env, now) {
  const query = `query ShareUsage($account: string, $name: string, $start: string, $end: string) {
    viewer { accounts(filter: {accountTag: $account}) {
      workersInvocationsAdaptive(limit: 1, filter: {
        scriptName: $name, datetime_geq: $start, datetime_leq: $end
      }) {
        sum { requests errors }
        quantiles { cpuTimeP50 cpuTimeP99 }
      }
    }}
  }`
  const variables = {
    account: env.SHARE_ACCOUNT_ID,
    name: env.SHARE_WORKER_NAME || 'sm-board',
    start: new Date(now - (now % DAY)).toISOString(),
    end: new Date(now).toISOString(),
  }
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
    headers: { Authorization: 'Bearer ' + env.SHARE_ANALYTICS_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  if (!res.ok) throw new Error('Worker analytics unavailable')
  const data = await res.json()
  const row = data.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive?.[0]
  if (data.errors?.length || !row?.sum || !row.quantiles) throw new Error('Worker analytics unavailable')
  return {
    sampledAt: now,
    requests: row.sum.requests,
    errors: row.sum.errors,
    cpuP50Us: row.quantiles.cpuTimeP50,
    cpuP99Us: row.quantiles.cpuTimeP99,
  }
}

export class Budget {
  constructor(sql, env, now = Date.now()) {
    this.sql = sql
    this.limits = limits(env)
    sql.exec('CREATE TABLE IF NOT EXISTS metrics (id INTEGER PRIMARY KEY, data TEXT NOT NULL)')
    sql.exec('CREATE TABLE IF NOT EXISTS windows (key TEXT PRIMARY KEY, hits TEXT NOT NULL, until INTEGER)')
    sql.exec('CREATE INDEX IF NOT EXISTS expired_windows ON windows(until)')
    const saved = sql.exec('SELECT data FROM metrics WHERE id=1').toArray()[0]
    this.counters = saved ? JSON.parse(saved.data) : {}
    this.tick = now
    this.dirty = 0
    this.reset(this.tick)
  }
  reset(now) {
    const c = this.counters
    const day = Math.floor(now / DAY)
    const hour = Math.floor(now / HOUR)
    if (!c.r2Days) {
      // Upgrade legacy, calendar-month totals conservatively: retain all known
      // requests for a fresh window rather than granting another allowance.
      c.r2Days = { [day]: { classA: c.classA ?? 0, classB: c.classB ?? 0 } }
      delete c.month
    }
    if (this.r2Day !== day) {
      c.classA = c.classB = 0
      for (const [date, usage] of Object.entries(c.r2Days)) {
        if (Number(date) <= day - R2_WINDOW_DAYS) {
          delete c.r2Days[date]
          continue
        }
        for (const key of ['classA', 'classB']) {
          if (!Number.isSafeInteger(usage[key]) || usage[key] < 0) throw Error('Invalid R2 usage record')
          c[key] += usage[key]
        }
      }
      c.r2Days[day] ??= { classA: 0, classB: 0 }
      this.r2Day = day
    }
    if (c.hour !== hour) Object.assign(c, { hour, hourly: 0 })
    if (c.day !== day) {
      Object.assign(c, {
        day,
        requests: 0,
        created: 0,
        updated: 0,
        abnormal: 0,
        throttled: 0,
        failures: 0,
        rowsRead: 0,
        rowsWritten: 0,
        rpc: 0,
        durationMs: 0,
        analytics: null,
        alerts: {},
      })
    }
    c.durationMs += Math.max(0, now - Math.max(this.tick, day * DAY))
    this.tick = now
    return c
  }
  query(statement, ...values) {
    const cursor = this.sql.exec(statement, ...values)
    const rows = cursor.toArray()
    this.counters.rowsRead += cursor.rowsRead
    this.counters.rowsWritten += cursor.rowsWritten
    return rows
  }
  // Batch non-critical metrics on the hot read path. Persist R2 usage before
  // issuing the operation. Authoritative capacity and rate records are separate.
  flush(force = false) {
    if (!force && ++this.dirty < 8) return
    this.dirty = 0
    this.counters.rowsWritten++
    this.sql.exec('INSERT OR REPLACE INTO metrics VALUES (1, ?)', JSON.stringify(this.counters))
  }
  // Charge every attempted PUT, GET and LIST in this single coordinator,
  // including cron and failed calls. No await between the check, charge and
  // synchronous SQLite write. Durable Object output gates keep the outbound
  // request behind that write. A failure here never grants a free attempt.
  reserveR2(key, now) {
    const c = this.reset(now)
    if (this.pressure() >= 3) return false
    const cap = this.limits[key === 'classA' ? 'R2_A_MONTH' : 'R2_B_MONTH']
    if (c[key] >= cap) return false
    c.r2Days[this.r2Day][key]++
    c[key]++
    this.flush(true)
    return true
  }
  warn(metric, stage, value) {
    const { alerts } = this.counters
    if ((alerts[metric] || 0) >= stage) return
    alerts[metric] = stage
    const pending = (this.counters.pendingAlerts ??= {})
    pending[metric] = { metric, stage, value, day: this.counters.day }
    this.flush(true)
    console.warn('SM_BOARD_SHARE_ALERT', { metric, stage, value })
  }
  // Optional admin integration. Only numeric usage notices, never a request,
  // user identifier, project, object key or management credential.
  async notify(url, now) {
    const pending = this.counters.pendingAlerts
    if (!url || !pending || !Object.keys(pending).length) return
    const alerts = Object.values(pending)
    try {
      if (new URL(url).protocol !== 'https:') throw Error()
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ service: 'SM Board', alerts }),
      })
      if (!response.ok) throw Error()
      // Don't discard an escalation that arrived while waiting for the admin endpoint.
      for (const alert of alerts) if (pending[alert.metric] === alert) delete pending[alert.metric]
      delete this.counters.alertDeliveryFailedAt
    } catch {
      this.counters.alertDeliveryFailedAt = now
    }
  }
  pressure() {
    const c = this.counters
    const l = this.limits
    const samples = {
      WORKER_REQUESTS_DAY: Math.max(c.requests, c.analytics?.requests ?? 0),
      DO_REQUESTS_DAY: c.rpc,
      DO_ROWS_READ_DAY: c.rowsRead,
      DO_ROWS_WRITTEN_DAY: c.rowsWritten,
      DO_DURATION_GBS_DAY: c.durationMs / 8000,
      DO_STORAGE_BYTES: this.sql.databaseSize,
      R2_A_MONTH: c.classA,
      R2_B_MONTH: c.classB,
      MAX_NEW_SHARES_PER_DAY: c.created,
      // An isolated slow invocation at the beginning of the day is not a trend.
      WORKER_CPU_P99_US: c.analytics?.requests >= 100 ? c.analytics.cpuP99Us : 0,
    }
    let overall = 0
    for (const [metric, value] of Object.entries(samples)) {
      const percent = (100 * value) / l[metric]
      const level =
        percent >= l.USAGE_EMERGENCY_PERCENT
          ? 3
          : percent >= l.USAGE_LIMIT_PERCENT
            ? 2
            : percent >= l.USAGE_WARNING_PERCENT
              ? 1
              : 0
      if (level) this.warn(metric, level, value)
      if (metric !== 'MAX_NEW_SHARES_PER_DAY') overall = Math.max(overall, level)
    }
    return overall
  }
  storage(used, size = 0, replaced = 0) {
    const l = this.limits
    const stage =
      used >= l.EMERGENCY_STORAGE_BYTES
        ? 3
        : used >= l.MAX_STORAGE_BYTES
          ? 2
          : used >= l.WARN_STORAGE_BYTES
            ? 1
            : 0
    if (stage) this.warn('storageBytes', stage, used)
    // Replacing a snapshot temporarily needs room for both copies. Paused
    // storage permits same-size and shrinking updates within that hard ceiling.
    if (
      stage === 3 ||
      used + size > l.EMERGENCY_STORAGE_BYTES ||
      (size > replaced && used + size - replaced > l.MAX_STORAGE_BYTES)
    )
      return { status: 507, error: 'Shared storage is full. You can still save the project locally.' }
  }
  window(key, now, duration, count, charge = true) {
    const row = this.query('SELECT * FROM windows WHERE key=?', key)[0]
    const hits = row ? JSON.parse(row.hits).filter((t) => t + duration > now) : []
    if (hits.length >= count) return throttled(hits[0] + duration, now)
    if (charge) {
      hits.push(now)
      // Change the indexed expiry at most once per window.
      if (row?.until > now + duration)
        this.query('UPDATE windows SET hits=? WHERE key=?', JSON.stringify(hits), key)
      else
        this.query(
          'INSERT INTO windows VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET hits=excluded.hits, until=excluded.until',
          key,
          JSON.stringify(hits),
          now + 2 * duration,
        )
    }
  }
  invalid(ip, now, error) {
    this.counters.abnormal++
    return this.window('bad:' + ip, now, MINUTE, this.limits.INVALID_PER_IP_MINUTE) || error
  }
  gate({ op, id, ip }, now, authorize) {
    const c = this.counters
    const l = this.limits
    if (op === 'invalid') return this.invalid(ip, now)
    c.requests++
    c.hourly++
    const stage = this.pressure()
    if (op !== 'revoke') {
      if (c.hourly > l.MAX_SHARE_REQUESTS_PER_HOUR) return throttled((c.hour + 1) * HOUR, now)
      if (stage >= 3 || (stage >= 2 && op === 'create')) return unavailable
    }
    const bad = this.window('bad:' + ip, now, MINUTE, l.INVALID_PER_IP_MINUTE, false)
    if (bad) return bad
    if (op === 'create') {
      if (c.created >= l.MAX_NEW_SHARES_PER_DAY) return throttled((c.day + 1) * DAY, now)
      return this.window('new:' + ip, now, HOUR, l.CREATE_PER_IP_HOUR)
    }
    if (op === 'view' || op === 'config' || op === 'status') {
      const denied = this.window('read:' + ip, now, MINUTE, l.VIEW_PER_IP_MINUTE)
      if (denied || op !== 'status') return denied
    }
    const error = authorize()
    if (error) return error.status === 409 ? error : this.invalid(ip, now, error)
    if (op === 'update' || op === 'renew')
      return this.window(
        'write:' + id,
        now,
        MINUTE,
        stage >= 2 ? Math.ceil(l.UPDATE_PER_SHARE_MINUTE / 2) : l.UPDATE_PER_SHARE_MINUTE,
      )
  }
  cleanup(now) {
    this.query('DELETE FROM windows WHERE rowid IN (SELECT rowid FROM windows WHERE until<=? LIMIT 500)', now)
  }
}
