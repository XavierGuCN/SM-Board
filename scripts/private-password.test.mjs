import assert from 'node:assert/strict'
import { pbkdf2Sync } from 'node:crypto'
import { test } from 'node:test'
import { derive, validPassword, freshSalt } from '../cloudflare/privatePassword.mjs'

const restricted = {
  importKey: (...args) => crypto.subtle.importKey(...args),
  deriveBits: async () => {
    throw new DOMException('PBKDF2 iteration limit', 'NotSupportedError')
  },
}
const expected = (password, salt) => pbkdf2Sync(password, salt, 600000, 32, 'sha256').toString('hex')

test('hosted WebCrypto limit falls back to an identical verifier without changing legacy passwords', async () => {
  const legacy = 'a'.repeat(48)
  const oldPassword = 'LegacyVerifier'
  assert.equal(await derive(oldPassword, legacy, restricted), expected(oldPassword, legacy))
  assert.notEqual(await derive(oldPassword.toLowerCase(), legacy), expected(oldPassword, legacy))
  const salt = freshSalt()
  const password = 'aBc012'
  assert.equal(await derive(password, salt, restricted), expected(password.toLowerCase(), salt))
  assert.equal(await derive(password.toUpperCase(), salt), expected(password.toLowerCase(), salt))
})
test('new passwords use a six-character minimum with no required character classes', () => {
  for (const v of ['123456', 'abcdef', 'ABCDEF', 'a'.repeat(128), '编写工程规则']) assert.ok(validPassword(v))
  for (const v of ['12345', '😊😊😊', ' '.repeat(6), 'a'.repeat(129), null, {}]) assert.ok(!validPassword(v))
})
