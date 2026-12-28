import { derive, dummySalt, freshSalt, validPassword } from './privatePassword.mjs'

// Sessions are per browser. Project ownership uses immutable IDs, never names.
const lifetime = 30 * 86_400_000
const grantLifetime = 60_000
const digest = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
const denied = { status: 401 }
const utf8 = new TextEncoder()
const nameOf = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '')
const validName = (s) => /^[a-z0-9_.-]{3,48}$/.test(s)
function setup(storage) {
  storage.sql.exec(`
    CREATE TABLE IF NOT EXISTS private_users (
      id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, disabled INTEGER NOT NULL DEFAULT 0,
      createdAt INTEGER NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS private_sessions (
      token TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES private_users(id), expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS private_user_sessions ON private_sessions(userId,expires);
    CREATE INDEX IF NOT EXISTS private_expiry ON private_sessions(expires);
    CREATE TABLE IF NOT EXISTS access_owners (
      subject TEXT PRIMARY KEY, userId TEXT UNIQUE NOT NULL
    );
    CREATE TABLE IF NOT EXISTS access_grants (
      ticket TEXT PRIMARY KEY, subject TEXT NOT NULL, accessSession TEXT NOT NULL,
      expires INTEGER NOT NULL, sessionExpires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS access_grant_expiry ON access_grants(expires);
    CREATE TABLE IF NOT EXISTS access_sessions (
      token TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES access_owners(userId),
      accessSession TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS access_session_expiry ON access_sessions(expires);
    CREATE INDEX IF NOT EXISTS access_user_sessions ON access_sessions(userId,accessSession);
  `)
}

// No password row is created. A stable digest of the verified Access subject
// maps to an opaque library ID even after all sessions and grants have expired.
const accessUser = (userId, expiresAt) => ({
  status: 200,
  userId,
  username: 'Administrator',
  admin: true,
  expiresAt,
})

function dropPrevious(store, token) {
  if (!token) return
  store.sql('DELETE FROM private_sessions WHERE token=?', token)
  store.sql('DELETE FROM access_sessions WHERE token=?', token)
}

function expire(store, now) {
  store.sql('DELETE FROM access_grants WHERE expires<=?', now)
  store.sql('DELETE FROM access_sessions WHERE expires<=?', now)
  store.sql('DELETE FROM private_sessions WHERE expires<=?', now)
}

export function expirePrivateSessions(storage, store) {
  setup(storage)
  expire(store, store.now())
}

// The Worker verifies Access and supplies only digests, never a JWT or a
// clear-text grant. Consumption and session creation must commit together.
export function privateAccess(storage, store, action) {
  setup(storage)
  store.start()
  const now = store.now()
  const { op, subject, accessSession, grant, token, previous } = action
  const query = (...args) => store.sql(...args)
  try {
    if (op === 'redeem') {
      if (!digest(grant) || !digest(token)) return denied
      return storage.transactionSync(() => {
        const row = query(
          'DELETE FROM access_grants WHERE ticket=? RETURNING subject,accessSession,expires,sessionExpires',
          grant,
        )[0]
        if (!row || row.expires <= now || row.sessionExpires <= now) return denied
        query('INSERT OR IGNORE INTO access_owners VALUES (?,?)', row.subject, crypto.randomUUID())
        const { userId } = query('SELECT userId FROM access_owners WHERE subject=?', row.subject)[0]
        dropPrevious(store, previous)
        query(
          'INSERT INTO access_sessions VALUES (?,?,?,?)',
          token,
          userId,
          row.accessSession,
          row.sessionExpires,
        )
        query(
          'DELETE FROM access_sessions WHERE token IN (SELECT token FROM access_sessions WHERE userId=? ORDER BY rowid DESC LIMIT -1 OFFSET 32)',
          userId,
        )
        return accessUser(userId, row.sessionExpires)
      })
    }
    if (!digest(subject) || !digest(accessSession)) return denied
    if (op === 'issue') {
      if (!digest(grant) || !Number.isSafeInteger(action.expiresAt) || action.expiresAt <= now) return denied
      // The editor session must not outlive the original Access assertion.
      const until = Math.min(action.expiresAt, now + lifetime)
      expire(store, now)
      const created = query(
        'INSERT OR IGNORE INTO access_grants VALUES (?,?,?,?,?) RETURNING ticket',
        grant,
        subject,
        accessSession,
        Math.min(until, now + grantLifetime),
        until,
      )
      return created.length ? { status: 200 } : denied
    }
    if (op === 'revoke') {
      return storage.transactionSync(() => {
        query('DELETE FROM access_grants WHERE subject=? AND accessSession=?', subject, accessSession)
        query(
          'DELETE FROM access_sessions WHERE userId=(SELECT userId FROM access_owners WHERE subject=?) AND accessSession=?',
          subject,
          accessSession,
        )
        return { status: 200 }
      })
    }
    return denied
  } finally {
    store.budget.flush()
  }
}

export async function privateAdmin(storage, store, action) {
  setup(storage)
  store.start()
  const { op, id, password } = action
  const query = (...args) => store.sql(...args)
  try {
    if (!['list', 'create', 'reset', 'disable', 'enable'].includes(op))
      return { status: 400, error: 'Unknown operation.' }
    if (op === 'create' || op === 'reset') {
      const username = nameOf(action.username)
      if (op === 'create' && !validName(username))
        return { status: 400, error: 'Use 3–48 letters, numbers, periods, underscores or hyphens.' }
      if (!validPassword(password)) return { status: 400, error: 'Use a password of 6–128 characters.' }
      const salt = freshSalt()
      const hash = await derive(password, salt)
      if (op === 'create') {
        if (
          !query(
            'INSERT OR IGNORE INTO private_users (id,username,createdAt,salt,hash) VALUES (?,?,?,?,?) RETURNING id',
            crypto.randomUUID(),
            username,
            store.now(),
            salt,
            hash,
          ).length
        )
          return { status: 409, error: 'Username already exists.' }
      } else if (
        !storage.transactionSync(() => {
          const updated = query(
            'UPDATE private_users SET salt=?,hash=? WHERE id=? RETURNING id',
            salt,
            hash,
            id,
          )
          query('DELETE FROM private_sessions WHERE userId=?', id)
          return updated.length
        })
      )
        return { status: 404, error: 'Account not found.' }
    } else if (op === 'disable' || op === 'enable') {
      if (
        !storage.transactionSync(() => {
          const updated = query(
            'UPDATE private_users SET disabled=? WHERE id=? RETURNING id',
            op === 'disable' ? 1 : 0,
            id,
          )
          if (op === 'disable') query('DELETE FROM private_sessions WHERE userId=?', id)
          return updated.length
        })
      )
        return { status: 404, error: 'Account not found.' }
    }
    const users = query('SELECT id,username,createdAt,disabled FROM private_users ORDER BY username').map(
      (u) => ({ ...u, disabled: !!u.disabled }),
    )
    return { status: 200, users }
  } finally {
    store.budget.flush()
  }
}

async function login(storage, store, action) {
  const { token, previous, password, rateKey } = action
  const username = nameOf(action.username)
  const query = (...args) => store.sql(...args)
  const limited =
    store.budget.window('login:' + rateKey, store.now(), 15 * 60_000, 10) ||
    store.budget.window('all-logins', store.now(), 60_000, 60)
  if (limited) return limited
  if (!token || !validName(username) || !validPassword(password)) return denied
  const user = query('SELECT id,salt,hash FROM private_users WHERE username=?', username)[0]
  const salt = user?.salt || dummySalt
  const actual = await derive(password, salt)
  if (!user || !crypto.subtle.timingSafeEqual(utf8.encode(actual), utf8.encode(user.hash))) return denied
  // Account may have been disabled or had its password reset while awaiting PBKDF2.
  const now = store.now()
  const expiresAt = now + lifetime
  return storage.transactionSync(() => {
    if (
      !query('SELECT id FROM private_users WHERE id=? AND salt=? AND disabled=0', user.id, user.salt).length
    )
      return denied
    expire(store, now)
    dropPrevious(store, previous)
    query('INSERT INTO private_sessions VALUES (?,?,?)', token, user.id, expiresAt)
    query(
      'DELETE FROM private_sessions WHERE token IN (SELECT token FROM private_sessions WHERE userId=? ORDER BY expires DESC,rowid DESC LIMIT -1 OFFSET 32)',
      user.id,
    )
    return { status: 200, userId: user.id, username, expiresAt }
  })
}

export function privateSession(storage, store, action) {
  setup(storage)
  const { op, token } = action
  if (op === 'login') {
    store.start()
    return login(storage, store, action).finally(() => store.budget.flush())
  }
  if (!token) return denied
  if (op === 'logout') {
    store.sql('DELETE FROM private_sessions WHERE token=? AND userId=?', token, action.userId)
    store.sql('DELETE FROM access_sessions WHERE token=? AND userId=?', token, action.userId)
    return { status: 200 }
  }
  if (op !== 'check') return denied
  const row = store.sql(
    'SELECT s.userId,u.username,s.expires AS expiresAt FROM private_sessions s JOIN private_users u ON u.id=s.userId WHERE s.token=? AND s.expires>? AND u.disabled=0',
    token,
    store.now(),
  )[0]
  if (row) return { status: 200, ...row }
  const owner = store.sql(
    'SELECT userId,expires FROM access_sessions WHERE token=? AND expires>?',
    token,
    store.now(),
  )[0]
  return owner ? accessUser(owner.userId, owner.expires) : denied
}
