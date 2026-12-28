import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

const encoder = new TextEncoder()
export function fingerprint(value) {
  const json = JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
  return bytesToHex(sha256(encoder.encode(json)).subarray(0, 16))
}
