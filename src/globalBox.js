import { mono, sans, styledLines } from './richLayout.js'

// Keep a single expression and footer level with a 50px state so the
// center and both edges share the same snap position.
export const globalBox = {
  padding: 10,
  top: 5,
  font: 14,
  leading: 20,
  icon: 14,
  sourceFont: 12,
  sourceLeading: 16,
}

function expressionWidth(ctx, lines, rich) {
  const { font } = globalBox
  if (!rich) {
    ctx.font = font + 'px ' + mono
    return lines.reduce((max, line) => Math.max(max, ctx.measureText(line).width), 0)
  }
  const { rows } = styledLines(rich, lines)
  return rows.reduce((max, runs) => {
    let width = 0
    for (const { text, style } of runs) {
      const size = style.shift ? font * 0.75 : font
      ctx.font = (style.italic ? 'italic ' : '') + (style.bold ? '700 ' : '') + size + 'px ' + mono
      width += ctx.measureText(text).width
    }
    return Math.max(max, width)
  }, 0)
}

export function measureGlobal(ctx, box, sourceText) {
  const { padding, top, leading, icon, sourceFont, sourceLeading } = globalBox
  const lines = (box.text || 'Enter a condition').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')
  const width = expressionWidth(ctx, lines, box.text && box.rich?.text)

  // Only the generated source list may wrap, at a separator between
  // ranges. Use the available width of a longer expression when possible.
  const gutter = icon + 8
  const limit = Math.max(184, width - gutter)
  ctx.font = sourceFont + 'px ' + sans
  const sourceLines = []
  let row = ''
  let sourceWidth = 0
  for (const part of sourceText.split(/(?<=、)/)) {
    if (row && ctx.measureText(row + part).width > limit) {
      sourceLines.push(row)
      row = ''
    }
    row += part
    sourceWidth = Math.max(sourceWidth, ctx.measureText(row).width)
  }
  sourceLines.push(row)
  const w = Math.ceil(Math.max(width, gutter + sourceWidth)) + padding * 2
  const h = top + lines.length * leading + 4 + sourceLines.length * sourceLeading + top
  return { w, h, lines, sourceText, sourceLines }
}
