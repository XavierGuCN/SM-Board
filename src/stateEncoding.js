// Keep numeric state IDs exact and bound work before any shifts or padding.
// 1,024 bits also keeps the largest decimal value within the cloud text limits.
export const maxStateBits = 1024
export const encodingModes = { binary: 'Binary', 'one-hot': 'One-hot', gray: 'Gray', custom: 'Custom' }
const validWidth = (n) => Number.isInteger(n) && n >= 1 && n <= maxStateBits
const decimalLimit = Math.ceil(maxStateBits * Math.LOG10E * Math.LN2)
const bitLength = (n) => n.toString(2).length
const record = (o) => o !== null && typeof o === 'object' && !Array.isArray(o)
const canonical = (s) => typeof s === 'string' && s.length <= decimalLimit && /^(0|[1-9]\d*)$/.test(s)

// The inactive Custom configuration can survive switching to any automatic
// mode. A missing mapping after a state is added is an editable error, not zero.
export function validateEncoding(config, stateIds) {
  const check = (ok) => {
    if (!ok) throw Error('Invalid state encoding configuration.')
  }
  check(record(config) && Object.keys(config).every((k) => ['mode', 'width', 'customByStateId'].includes(k)))
  const { mode, width, customByStateId } = config
  check(typeof mode === 'string' && Object.hasOwn(encodingModes, mode))
  if (mode !== 'custom' && width === undefined && customByStateId === undefined) return { mode }
  check(validWidth(width) && record(customByStateId))
  const entries = Object.entries(customByStateId)
  check(entries.length <= stateIds.size)
  for (const [id, value] of entries) {
    check(stateIds.has(id) && !(id in Object.prototype) && id !== 'prototype')
    check(canonical(value) && bitLength(BigInt(value)) <= width)
  }
  return { mode, width, customByStateId: Object.fromEntries(entries) }
}

// Input notation is independent of the table display base. Convert once to
// decimal text at the form boundary. Never clip a Verilog literal to its size.
export function parseCustomValue(raw) {
  if (typeof raw !== 'string' || raw.length > maxStateBits * 2 + 8) return
  const match = /^(?:(?:(\d{1,4})?'([bhd]))|0([bx]))?([0-9a-f](?:_?[0-9a-f])*)$/i.exec(raw.trim())
  if (!match) return
  const [, declared, verilogBase, prefix, token] = match
  const base = (verilogBase || prefix || 'd').toLowerCase()
  const digits = token.replaceAll('_', '')
  if (base === 'b' ? /[^01]/.test(digits) : base === 'd' && /\D/.test(digits)) return
  const n = BigInt((base === 'b' ? '0b' : base === 'd' ? '' : '0x') + digits)
  const width = declared === undefined ? maxStateBits : Number(declared)
  if (!validWidth(width) || bitLength(n) > width) return
  return n.toString()
}

export function formatCode(value, width, radix = 'hex') {
  if (typeof value !== 'bigint' || !validWidth(width)) return '—'
  if (radix === 'dec') return width + "'d" + value.toString()
  if (radix === 'bin') return width + "'b" + value.toString(2).padStart(width, '0')
  return (
    width +
    "'h" +
    value
      .toString(16)
      .toUpperCase()
      .padStart(Math.ceil(width / 4), '0')
  )
}

// One authoritative map for Lint, version comparison, the editor and RTL.
// BigInts stay in memory. Document values are canonical decimal strings.
export function resolveEncoding({ states, encoding = { mode: 'binary' } }) {
  const mode = encoding?.mode
  const custom = mode === 'custom'
  const issues = []
  const values = new Map()
  const seen = new Map()
  const report = (rule, message, ids) => issues.push({ rule, message, ids })
  let width = custom ? encoding.width : 1
  if (typeof mode !== 'string' || !Object.hasOwn(encodingModes, mode)) {
    report('EN01', 'Select a supported state encoding.', [])
  } else {
    if (custom && !validWidth(width)) {
      report('EN03', 'Custom width must be 1–' + maxStateBits + ' bits.', [])
      width = 0
    }
    for (const [index, { id, code }] of states.entries()) {
      let value
      if (mode === 'gray') {
        // Consecutive ranks in the full list differ by a single bit, even
        // when the diagram has sparse or manually assigned State IDs.
        const rank = BigInt(index)
        value = rank ^ (rank >> 1n)
      } else if (custom) {
        const entries = encoding.customByStateId
        const raw = record(entries) && Object.hasOwn(entries, id) ? entries[id] : undefined
        if (!canonical(raw)) {
          report(
            'EN03',
            raw == null || raw === ''
              ? 'Missing Custom code.'
              : 'Use an unsigned code with a valid base and no X or Z.',
            [id],
          )
          continue
        }
        value = BigInt(raw)
        if (width && bitLength(value) > width) {
          report('EN03', 'Code exceeds the ' + width + '-bit register width.', [id])
          continue
        }
      } else {
        if (typeof code !== 'string' || code.length > 64 || !/^S?\d+$/.test(code)) {
          report('EN01', 'Use a numeric State ID such as S12, or choose Custom.', [id])
          continue
        }
        const n = BigInt(code.replace(/^S/, ''))
        if (mode === 'one-hot' && n >= BigInt(maxStateBits)) {
          report(
            'EN01',
            'One-hot is limited to ' +
              maxStateBits +
              ' bits to bound generated code size. Use Binary or Custom.',
            [id],
          )
          continue
        }
        value = mode === 'one-hot' ? 1n << n : n
      }
      if (!custom) width = Math.max(width, bitLength(value))
      values.set(id, value)
      if (!seen.has(value)) seen.set(value, [])
      seen.get(value).push(id)
    }
    for (const [value, ids] of seen) {
      if (ids.length > 1)
        report(
          'EN02',
          'Duplicate ' +
            encodingModes[mode] +
            ' code ' +
            (width ? formatCode(value, width) : value.toString()) +
            '.',
          ids,
        )
    }
  }
  return { mode, width, values, issues, valid: !issues.length }
}

export function legacyEncoding(doc, current = resolveEncoding(doc)) {
  if (doc.encoding !== undefined) return null
  const width = Math.max(1, Math.ceil(Math.log2(doc.states.length || 1)))
  const values = new Map(doc.states.map(({ id }, i) => [id, BigInt(i)]))
  const changed = doc.states.filter(
    ({ id }) => width !== current.width || values.get(id) !== current.values.get(id),
  )
  return changed.length ? { width, values, changed } : null
}
