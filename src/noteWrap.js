// Keep empty rows, including the one after a trailing Enter. Expand tabs
// consistently before both measuring and drawing canvas text.
export function explicitLines(value = '') {
  return value.replace(/\t/g, '    ').split(/\r\n?|\n/)
}

export function plainNoteLines(box) {
  return explicitLines(box.text || 'Double-click to edit')
}
