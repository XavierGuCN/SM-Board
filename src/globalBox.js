import { mono, sans, widestLine } from './richLayout.js'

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

export function measureGlobal(ctx, box, sourceText) {
  const { padding, top, leading, icon, sourceFont, sourceLeading } = globalBox
  const lines = (box.text || 'Enter a condition').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')
  const width = widestLine(ctx, lines, box.text && box.rich?.text, globalBox.font, mono)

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
