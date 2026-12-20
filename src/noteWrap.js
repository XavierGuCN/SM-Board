// A formatting change is not a word boundary. Tokenize the entire paragraph,
// then map each token back to its font runs. Keep HDL identifiers and postfix
// operators together, even when a mark changes partway through the name.
const tokens = /\n| +|[^ \n+\-*/%&|^=<>!?:~,;]+(?:\+\+|--)?[,;]?|[+\-*/%&|^=<>!?:~,;]+/gu
const graphemes =
  typeof Intl.Segmenter === 'function' && new Intl.Segmenter(undefined, { granularity: 'grapheme' })

export function wrapNote(ctx, spans, available, flush) {
  const text = spans.map((s) => s.text).join('')
  const parts = []
  let used = 0,
    index = 0,
    offset = 0
  function line(wrapped) {
    flush(parts, used, wrapped)
    parts.length = 0
    used = 0
  }
  function measure(text, style) {
    ctx.font = style.font
    return { text, style, width: ctx.measureText(text).width, space: text.startsWith(' ') }
  }
  function push(part) {
    parts.push(part)
    used += part.width
  }
  for (const [token] of text.matchAll(tokens)) {
    const runs = []
    let width = 0
    for (let i = 0; i < token.length;) {
      const span = spans[index]
      const length = Math.min(token.length - i, span.text.length - offset)
      if (length) {
        const run = measure(token.slice(i, i + length), span.style)
        runs.push(run)
        width += run.width
      }
      i += length
      offset += length
      if (offset === span.text.length) {
        index++
        offset = 0
      }
    }
    if (token === '\n') {
      line(false)
      continue
    }
    if (used && used + width > available && !runs[0].space) line(true)
    if (width <= available) {
      for (const run of runs) push(run)
      continue
    }
    // Only split a token that cannot fit even on an empty line.
    for (const { text, style } of runs) {
      for (const glyph of graphemes ? graphemes.segment(text) : text) {
        const part = measure(glyph.segment ?? glyph, style)
        if (used && used + part.width > available) line(true)
        push(part)
      }
    }
  }
  line(false)
}

export function plainNoteLines(ctx, box, width, size, family) {
  const text = (box.text || 'Double-click to edit').replace(/\r\n?/g, '\n').replace(/\t/g, '    ')
  const style = { font: (box.bold ? '600 ' : '400 ') + size + 'px ' + family }
  const lines = []
  wrapNote(ctx, [{ text, style }], width, (parts, used, wrapped) => {
    const line = parts.map((p) => p.text).join('')
    lines.push(wrapped ? line.trimEnd() : line)
  })
  return lines
}
