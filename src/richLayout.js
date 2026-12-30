import { explicitLines } from './noteWrap.js'

// Use the same text metrics on the canvas and in SVG and PNG exports.
export const mono = '"SFMono-Regular", Consolas, "Liberation Mono", monospace'
export const sans =
  'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'

function styleOf({ marks = [] }, advanced = false) {
  const has = (name) => marks.some((m) => m.type === name)
  const style = marks.find((m) => m.type === 'textStyle')?.attrs
  return {
    bold: has('bold'),
    italic: has('italic'),
    code: has('code'),
    decoration: [has('underline') && 'underline', has('strike') && 'line-through'].filter(Boolean).join(' '),
    shift: has('superscript') ? 0.36 : has('subscript') ? -0.2 : 0,
    color: style?.color,
    background: advanced ? style?.backgroundColor : null,
    size: advanced ? parseFloat(style?.fontSize) : undefined,
    family: advanced ? style?.fontFamily : undefined,
  }
}

// Match each authored line to its formatting runs. A style change inside
// a line leaves its text and position intact.
export function styledLines(doc, lines) {
  const runs = doc.content.flatMap((block) =>
    (block.content || [])
      .filter((s) => s.type === 'text')
      .map((s) => ({
        text: s.text.replace(/[\r\n]/g, '').replace(/\t/g, '    '),
        style: styleOf(s),
      })),
  )
  let index = 0,
    offset = 0
  const rows = lines.map((line) => {
    const parts = []
    for (let i = 0; i < line.length;) {
      const run = runs[index]
      if (!run) {
        parts.push({ text: line.slice(i), style: {} })
        break
      }
      const length = Math.min(run.text.length - offset, line.length - i)
      if (length) parts.push({ text: line.slice(i, i + length), style: run.style })
      i += length
      offset += length
      if (offset === run.text.length) {
        offset = 0
        index++
      }
    }
    return parts
  })
  return { rows }
}

export function widestLine(ctx, lines, rich, font, family, weight = 400) {
  if (!rich) {
    ctx.font = weight + ' ' + font + 'px ' + family
    return lines.reduce((max, line) => Math.max(max, ctx.measureText(line).width), 0)
  }
  const { rows } = styledLines(rich, lines)
  return rows.reduce((max, runs) => {
    let width = 0
    for (const { text, style } of runs) {
      const size = style.shift ? font * 0.75 : font
      ctx.font = (style.italic ? 'italic ' : '') + (style.bold ? 700 : weight) + ' ' + size + 'px ' + family
      width += ctx.measureText(text).width
    }
    return Math.max(max, width)
  }, 0)
}

function orderMarker(n, type) {
  let text = ''
  if (n > 0 && (type === 'a' || type === 'A')) {
    while (n) {
      text = String.fromCharCode(65 + ((n - 1) % 26)) + text
      n = Math.floor((n - 1) / 26)
    }
  } else if (n > 0 && n < 4000 && (type === 'i' || type === 'I')) {
    const amounts = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1]
    const letters = ['M', 'CM', 'D', 'CD', 'C', 'XC', 'L', 'XL', 'X', 'IX', 'V', 'IV', 'I']
    amounts.forEach((amount, i) => {
      text += letters[i].repeat(Math.floor(n / amount))
      n %= amount
    })
  } else text = String(n)
  return (type === 'a' || type === 'i' ? text.toLowerCase() : text) + '.'
}

// Unlike signal and condition labels, a text box can mix font families,
// sizes, lists and block styles. Measure the same runs we paint in SVG.
export function layoutRichBox(ctx, box, minimumWidth, baseSize) {
  const rows = []
  let width = minimumWidth
  let height = 0
  function visit({ type, content = [], attrs = {} }, indent = 0, marker = '', quote = false) {
    if (type === 'orderedList' || type === 'bulletList') {
      const markers = content.map((_, i) =>
        type === 'orderedList' ? orderMarker((attrs.start ?? 1) + i, attrs.type) : '•',
      )
      ctx.font = baseSize + 'px ' + sans
      const gap = markers.reduce((w, m) => Math.max(w, ctx.measureText(m).width + 6), baseSize * 1.6)
      content.forEach((item, i) => visit(item, indent + gap, markers[i], quote))
      return
    }
    if (type === 'listItem' || type === 'blockquote') {
      const nested = type === 'blockquote'
      content.forEach((child, i) =>
        visit(child, indent + (nested ? 14 : 0), i ? '' : marker, quote || nested),
      )
      return
    }
    const code = type === 'codeBlock'
    const heading = type === 'heading'
    const size = baseSize * (heading ? [1, 1.6, 1.35, 1.15][attrs.level ?? 1] : 1)
    const align = attrs.textAlign || box.align || 'left'
    const left = indent + (attrs.indent || 0) * 20
    let runs = []
    let x = left
    function flush() {
      const largest = runs.reduce((n, p) => Math.max(n, p.style.size), size)
      const h = Math.ceil(largest * 1.45)
      rows.push({
        runs,
        marker,
        left,
        align,
        quote,
        code,
        size,
        top: height,
        h,
        baseline: height + h / 2 + largest * 0.34,
      })
      width = Math.max(width, Math.ceil(x))
      height += h
      marker = ''
      runs = []
      x = left
    }
    for (const span of content) {
      if (span.type === 'hardBreak') {
        flush()
        continue
      }
      const style = styleOf(span, true)
      style.size ||= size
      style.family = code || style.code ? mono : style.family || sans
      style.weight = heading || style.bold ? 700 : box.bold ? 600 : 400
      const px = style.size * (style.shift ? 0.75 : 1)
      ctx.font = (style.italic ? 'italic ' : '') + style.weight + ' ' + px + 'px ' + style.family
      explicitLines(span.text).forEach((text, i) => {
        if (i) flush()
        if (!text) return
        const w = ctx.measureText(text).width
        runs.push({ text, style, x, width: w })
        x += w
      })
    }
    flush()
  }
  for (const block of box.rich.text.content) visit(block)

  // Center and right alignment must use the final width, even when the
  // widest line appears later in the document.
  for (const { runs, align } of rows) {
    if (!runs.length || (align !== 'center' && align !== 'right')) continue
    const last = runs.at(-1)
    const extra = width - last.x - last.width
    for (const run of runs) run.x += align === 'center' ? extra / 2 : extra
  }
  return { rows, width, height }
}
