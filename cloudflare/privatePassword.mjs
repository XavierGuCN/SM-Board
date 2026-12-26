import { pbkdf2 } from '@noble/hashes/pbkdf2.js'
import { sha256 } from '@noble/hashes/sha2.js'

const utf8 = new TextEncoder()
const iterations = 600000
const prefix = 'v2:'
const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')

export const freshSalt = () => prefix + hex(crypto.getRandomValues(new Uint8Array(24)))
export const dummySalt = prefix + '0'.repeat(48)

export function validPassword(value) {
  if (typeof value !== 'string' || !value.trim() || /[\uD800-\uDFFF]/u.test(value)) return false
  const length = Array.from(value).length
  return length >= 6 && length <= 128
}

// Unprefixed salts are pre-existing case-sensitive credentials. Only a
// password reset can change their policy without knowing the old password.
export async function derive(password, salt, subtle = crypto.subtle) {
  const bytes = utf8.encode(salt.startsWith(prefix) ? password.toLowerCase() : password)
  const saltBytes = utf8.encode(salt)
  const key = await subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveBits'])
  try {
    return hex(
      await subtle.deriveBits({ name: 'PBKDF2', salt: saltBytes, hash: 'SHA-256', iterations }, key, 256),
    )
  } catch (error) {
    // Hosted workerd can impose a lower WebCrypto iteration limit than
    // local workerd. Keep the same verifier and work factor in either case.
    if (
      error.name !== 'NotSupportedError' &&
      error.name !== 'OperationError' &&
      !/iteration/i.test(error.message)
    )
      throw error
    return hex(pbkdf2(sha256, bytes, saltBytes, { c: iterations, dkLen: 32 }))
  }
}
