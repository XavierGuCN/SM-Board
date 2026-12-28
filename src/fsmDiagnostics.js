import { highlightVerilog } from './verilogHighlight.js'

const pairs = { '(': ')', '[': ']', '{': '}' }
const bases = {
  b: ['binary', /[^01_xz?]/i],
  o: ['octal', /[^0-7_xz?]/i],
  d: ['decimal', /[^0-9_xz?]/i],
  h: ['hexadecimal', /[^0-9a-f_xz?]/i],
}
const binaryOnly = /^(?:[<>]=?|[!=]=[=?]?|&&|\|\||[*/%]|\*\*|\?)$/

// The preview lexer can split an invalid literal, e.g. 4'hFG, between tokens.
// Read from the apostrophe so even a bad first digit gets an exact range.
function checkLiteral(text, quote, report) {
  const pattern = /'s?([bodh])\s*([\w?]*)/iy
  pattern.lastIndex = quote
  const match = pattern.exec(text)
  if (!match) {
    // A size cast (8'(x)), assignment pattern ('{...}) and unbased
    // unsized literal ('0) do not have a radix.
    const radix = text[quote + 1]
    if (radix && /[a-z]/i.test(radix) && !/[xz]/i.test(radix))
      report(quote + 1, radix, 'Invalid literal base. Use b, o, d or h.')
    return
  }
  const [, base, digits] = match
  const end = pattern.lastIndex
  if (!digits) {
    if (text[end] !== '`') report(quote, text.slice(quote, end).trimEnd(), 'Expected digits after the base.')
    return
  }
  const [name, invalid] = bases[base.toLowerCase()]
  const bad = digits.search(invalid)
  if (bad >= 0) report(end - digits.length + bad, digits[bad], 'Invalid digit in ' + name + ' literal.')
}

// Accept either an original multiline condition or the single line inserted
// inside if (...). Offsets are half-open JS
// string ranges. No preprocessor expansion, name resolution or width inference.
export function checkCondition(text) {
  const issues = []
  const stack = []
  const report = (start, token, message, severity = 'error', rule = 'RT01') =>
    issues.push({ rule, severity, start, end: start + token.length, message })

  let offset = 0
  let previous, suspectedDescription
  let ternary = 0
  function missingOperand() {
    if (previous?.operator && previous.start > (issues.at(-1)?.start ?? -1))
      report(previous.start, previous.value, 'Expected an operand after this operator.')
  }
  // Catch a few forms of diagram prose without interpreting user HDL.
  // Colons in selects, casts, assignment patterns, package names and nested
  // ternaries are valid. A function call may follow a name but not a number.
  function visit(value, start, kind = 'plain') {
    let operator = kind === 'operator'
    const name = kind === 'constant' || (kind === 'plain' && /^[A-Za-z_][\w$]*$/.test(value))
    if (value === '?') ternary++
    else if (value === ':' && ternary) ternary--
    else if (
      (!stack.length && value === ':') ||
      (value === '(' && previous?.kind === 'number') ||
      (previous?.name && (name || kind === 'number')) ||
      (kind === 'plain' && !value.startsWith('\\') && /[^\x00-\x7F]/.test(value))
    ) {
      suspectedDescription ??= { start, value }
    }
    if (Object.hasOwn(pairs, value)) {
      stack.push({
        value,
        start,
        ternary,
        group: value === '(' && (!previous || previous.operator || previous.value === '('),
      })
      ternary = 0
    } else if (/^[)\]}]$/.test(value)) {
      const open = stack.pop()
      ternary = open?.ternary ?? 0
      if (!open) report(start, value, 'Unexpected closing "' + value + '".')
      else if (pairs[open.value] !== value) report(start, value, 'Expected "' + pairs[open.value] + '" here.')
      else if (open.group && previous.start === open.start)
        report(open.start, text.slice(open.start, start + 1), 'Empty condition.')
      else missingOperand()
    } else if (operator) {
      if (value === '=' && !/[-+*/%:|^&]/.test(text[start - 1] || '')) {
        report(start, value, 'Found a single "=". Use "==" for equality.', 'warning', 'RT02')
      } else if (
        binaryOnly.test(value) &&
        (!previous || previous.operator || Object.hasOwn(pairs, previous.value))
      ) {
        report(start, value, 'Expected an operand before this operator.')
      }
      // A cast or an assignment pattern starts with an apostrophe. An
      // increment/decrement may itself end an expression.
      if (value === "'" || ((value === '+' || value === '-') && text[start - 1] === value)) operator = false
    }
    previous = { start, value, operator, name, kind }
  }

  let blockStart
  let stringStart
  const lines = highlightVerilog(text.replace(/\r(?!\n)|[\u2028\u2029]/g, '\n'))
  for (const line of lines) {
    for (const token of line) {
      const { kind, text: value } = token
      const start = offset
      offset += value.length
      if (kind === 'comment') {
        if (!token.lineComment) {
          const closed = value.indexOf('*/', blockStart === undefined ? 2 : 0) >= 0
          blockStart = closed ? undefined : (blockStart ?? start)
        }
        continue
      }
      if (kind === 'plain') {
        // Plain text can contain several delimiters. Escaped identifiers extend
        // to the next whitespace, even when they contain parentheses or "=".
        for (const part of value.matchAll(/\\\S+|::|[()[\]{}:]|[^\s\\()[\]{}:]+/gu))
          visit(part[0], start + part.index)
        continue
      }
      if (kind === 'string') {
        const part = stringStart === undefined ? value : '"' + value
        if (/^"(?:[^"\\]|\\.)*\\\r?$/.test(part)) {
          stringStart ??= start
          continue
        }
        if (!/^"(?:[^"\\]|\\.)*"$/.test(part)) report(stringStart ?? start, '"', 'Unclosed string.')
        stringStart = undefined
      }
      if (kind === 'number' || value === "'") {
        const quote = value.indexOf("'")
        if (quote !== -1) checkLiteral(text, start + quote, report)
      }
      visit(value, start, kind)
    }
    offset++
  }
  if (blockStart !== undefined) report(blockStart, '/*', 'Unclosed block comment.')
  if (stringStart !== undefined) report(stringStart, '"', 'Unclosed string.')
  if (stack.length) {
    const open = stack.at(-1)
    report(open.start, open.value, 'Missing closing "' + pairs[open.value] + '".')
  } else if (!previous && !issues.length && text.trim()) {
    report(text.search(/\S/), text.trim(), 'A comment alone is not a condition.')
  } else missingOperand()
  if (suspectedDescription && !issues.length) {
    report(
      suspectedDescription.start,
      suspectedDescription.value,
      'This looks like diagram text. Enter an RTL condition in the inspector.',
      'warning',
      'RT03',
    )
  }
  return issues
}
