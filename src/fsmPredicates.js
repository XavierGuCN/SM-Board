// A bounded proof for conjunctions of Boolean tests and unsigned intervals.
// No expression is evaluated. Each axis is an inclusive integer interval.
// A missing axis spans the whole domain. An unsupported expression is unknown,
// never an empty set. Unknown terms cannot prove reachability or exclusion.
import { identifier, normalizeCondition } from './fsmSemantics.js'

// An intentionally wider envelope for undeclared inputs. Equality to a
// nonnegative literal or testing for zero does not require knowing the width.
// No inference is made about order or a particular upper bound in that case.
const unknownMax = 1n << 256n
function limit(widths, name) {
  const width = widths.get(name)
  return width ? (1n << BigInt(width)) - 1n : unknownMax
}

export function unsignedLiteral(source) {
  // _0 and _1 are perfectly valid identifiers, not numbers.
  if (!source || source.length > 256 || !/^[0-9']/.test(source)) return
  if (source === "'0") return { value: 0n }
  const text = source.replaceAll('_', '')
  if (/^\d+$/.test(text)) {
    const value = BigInt(text)
    return { value, large: value > 2147483647n }
  }
  const match = /^(\d{1,5})'([bodh])([a-f0-9]+)$/i.exec(text)
  if (!match) return
  const width = Number(match[1])
  const base = match[2].toLowerCase()
  const digits = match[3]
  const invalid = { b: /[^01]/, o: /[^0-7]/, d: /\D/, h: /[^0-9a-f]/i }
  if (!width || invalid[base].test(digits)) return
  const value = BigInt({ b: '0b', o: '0o', d: '', h: '0x' }[base] + digits)
  return { value, width, overflow: value.toString(2).length > width }
}

const min = (a, b) => (a < b ? a : b)
const max = (a, b) => (a > b ? a : b)
const reversed = { '<': '>', '<=': '>=', '>': '<', '>=': '<=', '==': '==', '!=': '!=' }

// An identical pure test can be recognized even where the interval
// model cannot prove anything about its range (e.g. a disjunction).
// Calls, macros, assignment, X/Z, signed literals and large inputs are
// deliberately excluded from this shortcut.
const pureOperators = new Set(['(', ')', '!', '&&', '||', ...Object.keys(reversed)])
export function sameTestSafe(terms) {
  return terms.every((term) => {
    const tokens = normalizeCondition(term).split(' ')
    return (
      tokens.length <= 128 &&
      tokens.every((token, i) => {
        if (pureOperators.has(token)) return true
        if (identifier(token)) return tokens[i + 1] !== '('
        const literal = unsignedLiteral(token)
        return literal && !literal.large && !literal.overflow
      })
    )
  })
}

// Parse only complete terms. Parentheses may enclose conjunctions. Reject
// disjunctions, arithmetic, macros, calls, casts, signed numbers and X/Z.
export function predicate(terms, widths) {
  const axes = new Map()
  let impossible = false
  function restrict(name, op, value) {
    if (typeof name !== 'string' || !identifier(name)) return false
    const top = limit(widths, name)
    let [lo, hi] = axes.get(name) ?? [0n, top]
    if (op === '==') {
      lo = max(lo, value)
      hi = min(hi, value)
    } else if (op === '!=' && value === 0n) lo = max(lo, 1n)
    else if (op === '!=' && value === 1n && top === 1n) hi = 0n
    else if (!widths.has(name)) return false
    else if (op === '<') hi = min(hi, value - 1n)
    else if (op === '<=') hi = min(hi, value)
    else if (op === '>') lo = max(lo, value + 1n)
    else if (op === '>=') lo = max(lo, value)
    else return false
    if (lo > hi) impossible = true
    if (lo > 0n || hi < top) axes.set(name, [lo, hi])
    return true
  }

  for (const term of terms) {
    const tokens = normalizeCondition(term).split(' ')
    if (tokens.length > 128) return null
    let i = 0
    function atom() {
      const token = tokens[i++]
      if (token === '(') return and() && tokens[i++] === ')'
      if (token === '!') {
        if (tokens[i] === '(' && tokens[i + 2] === ')') {
          i += 3
          return restrict(tokens[i - 2], '==', 0n)
        }
        return restrict(tokens[i++], '==', 0n)
      }
      if (Object.hasOwn(reversed, tokens[i])) {
        const op = tokens[i++]
        const other = tokens[i++]
        const reverse = !identifier(token)
        const n = unsignedLiteral(reverse ? token : other)
        return (
          !!n &&
          !n.overflow &&
          !n.large &&
          n.value < unknownMax &&
          restrict(reverse ? other : token, reverse ? reversed[op] : op, n.value)
        )
      }
      if (token === "'1") return true
      const n = unsignedLiteral(token)
      if (!n) return restrict(token, '!=', 0n)
      if (n.overflow || n.large) return false
      if (!n.value) impossible = true
      return true
    }
    function and() {
      if (!atom()) return false
      while (tokens[i] === '&&') {
        i++
        if (!atom()) return false
      }
      return true
    }
    if (!and() || i !== tokens.length) return null
  }
  // null = unsupported, false = proven impossible, empty Map = universal.
  return impossible ? false : axes
}

export function intersects(a, b) {
  if (a === false || b === false) return false
  if (!a || !b) return true
  for (const [name, [lo, hi]] of b) {
    const interval = a.get(name)
    if (interval && (interval[0] > hi || interval[1] < lo)) return false
  }
  return true
}

// Subtract one higher-priority box. At every axis, the outside slices can
// never hit that rule. Only the remaining intersection needs further cuts.
function subtract(box, earlier, widths, remaining) {
  if (!intersects(box, earlier)) {
    remaining.push(box)
    return null
  }
  const overlap = new Map(box)
  for (const [name, [lo, hi]] of earlier) {
    const [a, b] = overlap.get(name) ?? [0n, limit(widths, name)]
    if (a < lo) remaining.push(new Map(overlap).set(name, [a, lo - 1n]))
    if (hi < b) remaining.push(new Map(overlap).set(name, [hi + 1n, b]))
    overlap.set(name, [max(lo, a), min(hi, b)])
  }
  return overlap
}

function example(box, widths) {
  const text = []
  for (const [name, [lo, hi]] of box) {
    // A satisfiable trial in the wider envelope is not proof of an actual
    // input value. Only zero and Boolean truth are width-independent here.
    if (!widths.has(name) && lo > 1n) return null
    if (text.length < 5) {
      const range = lo === hi ? lo : hi === unknownMax ? 'nonzero' : lo + '–' + hi
      text.push(name + '=' + range)
    }
  }
  return text.join(', ')
}

// Exact C_i minus the union of every previous C_j. A proof budget is a
// ceiling on work, never a reason to claim an edge is impossible.
export function comparePriorities(current, earlier, widths, budget, peerStart = 0) {
  if (!current) return { limited: true }
  // A single earlier superset is sufficient evidence. Prefer that short
  // explanation over listing incidental overlaps with unrelated rules.
  for (const rule of earlier) {
    if ((budget.work -= 1 + (rule.predicate?.size ?? 0)) < 0) return { limited: true }
    if (!rule.predicate || rule.predicate.size > current.size) continue
    let contained = true
    for (const [name, [lo, hi]] of rule.predicate) {
      const bounds = current.get(name)
      if (!bounds || lo > bounds[0] || hi < bounds[1]) {
        contained = false
        break
      }
    }
    if (contained) return { shadowed: [rule] }
  }
  let rest = [current]
  let hit,
    limited = false
  const covered = []
  const peers = []
  for (let i = 0; i < earlier.length; i++) {
    const rule = earlier[i]
    if (!rule.predicate) {
      limited = true
      continue
    }
    const remaining = []
    let overlap = null
    for (const box of rest) {
      budget.work -= 1 + box.size + rule.predicate.size
      if (budget.work < 0) return { limited: true }
      const cut = subtract(box, rule.predicate, widths, remaining)
      overlap ??= cut
      if (remaining.length > 64) return { limited: true }
    }
    if (overlap) {
      covered.push(rule)
      // Subtract every blocker before choosing a witness for a peer overlap.
      if (i >= peerStart) {
        peers.push(rule)
        hit ??= overlap
      }
    }
    if (!remaining.length) return { shadowed: covered }
    rest = remaining
  }
  if (!hit || limited || !current.size) return { limited }
  const common = example(hit, widths)
  const separate = example(rest[0], widths)
  if (!common || !separate) return { limited: true }
  return { overlap: peers, common, separate }
}
