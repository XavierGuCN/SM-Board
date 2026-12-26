// Sessions are per browser. Project ownership uses immutable IDs, never names.
const lifetime = 30 * 86_400_000
const denied = { status: 401 }
const utf8 = new TextEncoder()
const iterations = 600000
const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
const nameOf = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '')
const validName = (s) => /^[a-z0-9_.-]{3,48}$/.test(s)
const validPassword = (s) =>
  typeof s === 'string' && s.length >= 12 && s.length <= 128 && !!s.trim() && !/[\uD800-\uDFFF]/u.test(s)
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
  `)
}

// Work runs inside the SQLite Durable Object, including a dummy derivation
// for unknown usernames. Only the salted verifier is persisted.
async function derive(password, salt) {
  const key = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveBits'])
  return hex(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: utf8.encode(salt), hash: 'SHA-256', iterations },
      key,
      256,
    ),
  )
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
      if (!validPassword(password)) return { status: 400, error: 'Use a password of 12–128 characters.' }
      const salt = hex(crypto.getRandomValues(new Uint8Array(24)))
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
  const actual = await derive(password, user?.salt || '0'.repeat(48))
  if (!user || !crypto.subtle.timingSafeEqual(utf8.encode(actual), utf8.encode(user.hash))) return denied
  // Account may have been disabled or had its password reset while awaiting PBKDF2.
  const now = store.now()
  const expiresAt = now + lifetime
  return storage.transactionSync(() => {
    if (
      !query('SELECT id FROM private_users WHERE id=? AND salt=? AND disabled=0', user.id, user.salt).length
    )
      return denied
    query('DELETE FROM private_sessions WHERE expires<=?', now)
    if (previous) query('DELETE FROM private_sessions WHERE token=?', previous)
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
    return { status: 200 }
  }
  if (op !== 'check') return denied
  const row = store.sql(
    'SELECT s.userId,u.username,s.expires AS expiresAt FROM private_sessions s JOIN private_users u ON u.id=s.userId WHERE s.token=? AND s.expires>? AND u.disabled=0',
    token,
    store.now(),
  )[0]
  return row ? { status: 200, ...row } : denied
}
