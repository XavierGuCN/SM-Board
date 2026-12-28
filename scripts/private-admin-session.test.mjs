import { DatabaseSync } from 'node:sqlite'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ShareStore } from '../cloudflare/shareStore.mjs'
import {
  expirePrivateSessions,
  privateAccess,
  privateAdmin,
  privateSession,
} from '../cloudflare/privateSession.mjs'

const day = 86_400_000
const digest = () => randomBytes(32).toString('hex')
const denied = { status: 401 }
function fixture(t) {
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
      exec(query, ...args) {
        if (/^\s*CREATE/.test(query)) return db.exec(query)
        const rows = db.prepare(query).all(...args)
        return { toArray: () => rows, rowsRead: rows.length, rowsWritten: query.startsWith('SELECT') ? 0 : 1 }
      },
    },
  }
  let now = Date.UTC(2026, 0, 1)
  const restart = () => {
    const store = new ShareStore(storage, {}, () => now)
    const grant = (subject = digest(), accessSession = digest(), expiresAt = now + 30 * day) => {
      const ticket = { subject, accessSession, expiresAt, grant: digest() }
      assert.deepEqual(privateAccess(storage, store, { op: 'issue', ...ticket }), { status: 200 })
      return ticket
    }
    const redeem = (ticket, token = digest(), previous) =>
      privateAccess(storage, store, { op: 'redeem', grant: ticket.grant, token, previous })
    return {
      grant,
      redeem,
      check: (token) => privateSession(storage, store, { op: 'check', token }),
      logout: (userId, token) => privateSession(storage, store, { op: 'logout', userId, token }),
      revoke: ({ subject, accessSession }) =>
        privateAccess(storage, store, { op: 'revoke', subject, accessSession }),
      issue: (action) => privateAccess(storage, store, { ...action, op: 'issue' }),
      admin: (action) => privateAdmin(storage, store, action),
      cleanup: () => expirePrivateSessions(storage, store),
    }
  }
  return {
    ...restart(),
    restart,
    db,
    time: () => now,
    advance: (ms) => {
      now += ms
    },
  }
}

test('Grant consumption survives restart, cannot be replayed, and remains outside password accounts', async (t) => {
  const f = fixture(t)
  const ticket = f.grant(),
    token = digest()
  const cold = f.restart()
  const session = cold.redeem(ticket, token)
  assert.equal(session.status, 200)
  assert.equal(session.admin, true)
  assert.equal(session.username, 'Administrator')
  assert.match(session.userId, /^[a-f0-9-]{36}$/)
  assert.deepEqual(cold.check(token), session)
  assert.deepEqual(cold.redeem(ticket), denied)
  assert.deepEqual((await cold.admin({ op: 'list' })).users, [])
  assert.equal((await cold.admin({ op: 'disable', id: session.userId })).status, 404)
  assert.deepEqual(cold.check(token), session)
  const next = f.restart()
  assert.deepEqual(next.redeem(ticket), denied)
  assert.deepEqual(next.check(token), session)
  const sameOwner = next.redeem(next.grant(ticket.subject))
  assert.equal(sameOwner.userId, session.userId)
  const other = next.redeem(next.grant())
  assert.notEqual(other.userId, session.userId)
  next.logout(other.userId, token)
  assert.deepEqual(next.check(token), session)
  next.logout(session.userId, token)
  assert.deepEqual(next.check(token), denied)
})

test('Grants expire in 60 seconds and a shorter Access assertion limits the session', (t) => {
  const f = fixture(t)
  const ticket = f.grant()
  const near = f.grant(ticket.subject, digest(), f.time() + 2000)
  const token = digest()
  const session = f.redeem(near, token)
  assert.equal(session.expiresAt, f.time() + 2000)
  f.advance(2000)
  assert.deepEqual(f.check(token), denied)
  f.advance(58000)
  assert.deepEqual(f.redeem(ticket), denied)
  assert.deepEqual(f.issue({ ...ticket, expiresAt: f.time() }), denied)
  assert.deepEqual(f.issue({ ...ticket, subject: 'raw' }), denied)
})

test('An administrator stays signed in for up to 30 days from issue, even across restarts', (t) => {
  const f = fixture(t)
  const deadline = f.time() + 30 * day
  const long = f.grant(digest(), digest(), deadline + day)
  const token = digest()
  f.advance(59999)
  const session = f.redeem(long, token)
  assert.equal(session.expiresAt, deadline)
  f.grant()
  f.advance(day)
  f.cleanup()
  assert.deepEqual(f.restart().check(token), session)
  f.advance(deadline - f.time() - 1)
  assert.deepEqual(f.check(token), session)
  f.advance(1)
  assert.deepEqual(f.check(token), denied)
  f.cleanup()
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM access_sessions').get().n, 0)
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM access_grants').get().n, 0)
  assert.equal(f.restart().redeem(f.grant(long.subject)).userId, session.userId)
})

test('Access logout revokes matching sessions and unused grants without touching other devices or owners', (t) => {
  const f = fixture(t)
  const first = f.grant(),
    second = f.grant(first.subject, first.accessSession)
  const otherBrowser = f.grant(first.subject),
    otherOwner = f.grant(digest(), first.accessSession)
  const tokens = [first, second, otherBrowser, otherOwner].map((ticket) => {
    const token = digest()
    assert.equal(f.redeem(ticket, token).status, 200)
    return token
  })
  f.advance(29 * day)
  assert.deepEqual(
    tokens.map((token) => f.check(token).status),
    [200, 200, 200, 200],
  )
  const pending = f.grant(first.subject, first.accessSession, first.expiresAt)
  assert.equal(f.revoke(first).status, 200)
  assert.deepEqual(f.redeem(pending), denied)
  assert.deepEqual(
    tokens.map((token) => f.check(token).status),
    [401, 401, 200, 200],
  )
  assert.equal(f.revoke(first).status, 200)
})

test('Switching the active browser cookie retires just its previous session', (t) => {
  const f = fixture(t)
  const token = digest(),
    next = digest(),
    oldUser = crypto.randomUUID(),
    regular = digest()
  f.redeem(f.grant(), token)
  f.db
    .prepare('INSERT INTO private_users(id,username,createdAt,salt,hash) VALUES (?,?,?,?,?)')
    .run(oldUser, 'administrator', f.time(), digest(), digest())
  f.db
    .prepare('INSERT INTO private_sessions(token,userId,expires) VALUES (?,?,?)')
    .run(regular, oldUser, f.time() + day)
  assert.equal(f.check(regular).admin, undefined)
  const admin = f.redeem(f.grant(), next, regular)
  assert.notEqual(admin.userId, oldUser)
  assert.deepEqual(f.check(regular), denied)
  assert.equal(f.check(token).status, 200)
  f.redeem(f.grant(), digest(), next)
  assert.deepEqual(f.check(next), denied)
  assert.equal(f.check(token).status, 200)
})
