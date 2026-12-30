import { explicitLines } from './noteWrap.js'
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
  const lines = explicitLines(box.text || 'Enter a condition')
  const width = widestLine(ctx, lines, box.text && box.rich?.text, globalBox.font, mono)

  const gutter = icon + 8
  const sourceLines = explicitLines(sourceText)
  const sourceWidth = widestLine(ctx, sourceLines, null, sourceFont, sans)
  const w = Math.ceil(Math.max(width, gutter + sourceWidth)) + padding * 2
  const h = top + lines.length * leading + 4 + sourceLines.length * sourceLeading + top
  return { w, h, lines, sourceText, sourceLines }
}
