// The plain fields remain the source for names, CSV and transition logic.
// Rich fields are a parallel, limited document tree, never raw HTML.
const blocks = ['paragraph', 'heading', 'codeBlock', 'blockquote', 'orderedList', 'bulletList']
const inline = ['text', 'hardBreak']
const marks = ['bold', 'italic', 'underline', 'strike', 'superscript', 'subscript', 'code', 'textStyle']
const fonts = ['Arial', 'Georgia', 'Verdana', 'Courier New', 'monospace', 'sans-serif', 'serif']
const isRecord = (value) => value && typeof value === 'object' && !Array.isArray(value)
const textBlock = (type) => type === 'paragraph' || type === 'heading' || type === 'codeBlock'
const plainValue = (item, key) => (key.startsWith('value:') ? item.values?.[key.slice(6)] : item[key])

export function richText(doc) {
  const lines = []
  function visit({ type, content = [] }) {
    if (textBlock(type)) {
      lines.push(content.map((part) => (part.type === 'hardBreak' ? '\n' : part.text)).join(''))
    } else content.forEach(visit)
  }
  visit(doc)
  return lines.join('\n')
}

function color(value) {
  if (typeof value !== 'string') return false
  if (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value)) return true
  const rgb = /^rgb\( *(\d{1,3}) *, *(\d{1,3}) *, *(\d{1,3}) *\)$/i.exec(value)
  return rgb && rgb.slice(1).every((n) => Number(n) <= 255)
}

const paragraphAttrs = {
  indent: (n) => Number.isInteger(n) && n >= 0 && n <= 6,
  textAlign: (s) => ['left', 'center', 'right', 'justify'].includes(s),
}
const attrRules = {
  paragraph: paragraphAttrs,
  heading: { ...paragraphAttrs, level: (n) => [1, 2, 3].includes(n) },
  orderedList: {
    start: (n) => Number.isInteger(n) && n >= 0 && n < 1e9,
    type: (s) => ['1', 'a', 'A', 'i', 'I'].includes(s),
  },
  codeBlock: { language: (s) => typeof s === 'string' && /^[\w.+#-]{0,64}$/.test(s) },
  textStyle: {
    color,
    backgroundColor: color,
    fontFamily: (s) => fonts.includes(s),
    fontSize: (s) => typeof s === 'string' && /^(?:[1-5]\d|6[0-4])px$/.test(s),
  },
}

function check(ok, field) {
  if (!ok) throw new Error(field + ' has invalid rich text.')
}

// Rebuild the tree before it reaches either the editor or the SVG renderer.
// Accept the editor's null defaults, discarding all unrecognized attributes.
export function validateRich(doc, field = 'Text') {
  function clean({ type, attrs }) {
    const result = { type }
    if (attrs !== undefined) {
      check(isRecord(attrs), field)
      const allowed = attrRules[type]
      if (allowed) {
        const safe = {}
        for (const [key, rule] of Object.entries(allowed)) {
          if (!Object.hasOwn(attrs, key)) continue
          const value = attrs[key]
          check(value === null || rule(value), field)
          safe[key] = value
        }
        if (Object.keys(safe).length) result.attrs = safe
      }
    }
    return result
  }

  function visit(node, allowed, depth) {
    check(depth <= 48 && isRecord(node) && allowed.includes(node.type), field)
    const { type, content = [] } = node
    const result = clean(node)
    if (type === 'heading') check(result.attrs?.level, field)
    check(Array.isArray(content), field)
    if (inline.includes(type)) {
      check(!content.length, field)
      if (node.marks !== undefined) {
        const used = new Set()
        check(Array.isArray(node.marks) && node.marks.length <= marks.length, field)
        result.marks = node.marks.map((mark) => {
          check(isRecord(mark) && marks.includes(mark.type) && !used.has(mark.type), field)
          used.add(mark.type)
          return clean(mark)
        })
        check(!used.has('code') || used.size === 1, field)
        check(!(used.has('subscript') && used.has('superscript')), field)
      }
      if (type === 'text') {
        check(
          typeof node.text === 'string' &&
            node.text.length &&
            !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(node.text),
          field,
        )
        result.text = node.text
      }
      return result
    }
    check(node.marks === undefined && node.text === undefined, field)
    if (!textBlock(type)) check(content.length, field)
    if (type === 'listItem') check(content[0]?.type === 'paragraph', field)
    let children = blocks
    if (type === 'orderedList' || type === 'bulletList') children = ['listItem']
    else if (type === 'codeBlock') {
      check(
        content.every((part) => !part?.marks?.length),
        field,
      )
      children = ['text']
    } else if (textBlock(type)) children = inline
    if (content.length) result.content = content.map((part) => visit(part, children, depth + 1))
    return result
  }
  return visit(doc, ['doc'], 0)
}

// Labels and names use a smaller editor schema and fixed line metrics.
function basicParagraph(block) {
  if (block.type !== 'paragraph' || block.attrs?.indent || block.attrs?.textAlign) return false
  return (block.content || []).every((part) =>
    (part.marks || []).every(
      ({ type, attrs }) =>
        type !== 'code' && !attrs?.fontFamily && !attrs?.fontSize && !attrs?.backgroundColor,
    ),
  )
}

export function readRich(rawItem, parsedItem, keys, field) {
  if (rawItem.rich === undefined) return parsedItem
  check(isRecord(rawItem.rich), field)
  const rich = {}
  const allowed = new Set(keys)
  for (const [key, doc] of Object.entries(rawItem.rich)) {
    check(allowed.has(key), field)
    const tree = validateRich(doc, field)
    const advanced = key === 'note' || (key === 'text' && parsedItem.role === 'note')
    if (!advanced) check(tree.content.every(basicParagraph), field)
    check(richText(tree) === plainValue(parsedItem, key), field)
    rich[key] = tree
  }
  if (Object.keys(rich).length) parsedItem.rich = rich
  return parsedItem
}

// Sidebar and table edits only report the new string. Keep all untouched
// runs, giving the replacement the formatting where the edit started.
function replaceRuns(content, start, end, inserted, code) {
  const left = [],
    right = []
  let cursor = 0,
    source
  for (const part of content) {
    const next = cursor + (part.text?.length ?? 1)
    if (next <= start) left.push(part)
    else if (cursor >= end) right.push(part)
    else {
      source ??= part
      if (cursor < start) left.push({ ...part, text: part.text.slice(0, start - cursor) })
      if (end < next) right.push({ ...part, text: part.text.slice(end - cursor) })
    }
    cursor = next
  }
  source ??= left.at(-1) || right[0]
  const middle = []
  const lines = code ? [inserted] : inserted.split('\n')
  lines.forEach((text, i) => {
    if (i) middle.push({ type: 'hardBreak' })
    if (text) middle.push(source?.type === 'text' ? { ...source, text } : { type: 'text', text })
  })
  // ProseMirror stores adjacent text with identical marks in the same run.
  const merged = []
  for (const part of [...left, ...middle, ...right]) {
    const last = merged.at(-1)
    if (
      part.type === 'text' &&
      last?.type === 'text' &&
      JSON.stringify(part.marks) === JSON.stringify(last.marks)
    )
      merged[merged.length - 1] = { ...last, text: last.text + part.text }
    else merged.push(part)
  }
  return merged
}

// A plain edit crossing a structural block boundary has no unambiguous
// list/heading mapping. In that case drop the stale document.
function editPlain(tree, before, after) {
  if (!after) return
  let start = 0
  let end = before.length
  let tail = after.length
  while (start < end && before[start] === after[start]) start++
  while (end > start && tail > start && before[end - 1] === after[tail - 1]) {
    end--
    tail--
  }
  let offset = 0
  let matched = false
  function update(node) {
    if (matched) return node
    if (!textBlock(node.type)) return { ...node, content: node.content.map(update) }
    const parts = node.content || []
    const base = offset
    for (const part of parts) offset += part.text?.length ?? 1
    if (base <= start && end <= offset) {
      matched = true
      const content = replaceRuns(
        parts,
        start - base,
        end - base,
        after.slice(start, tail),
        node.type === 'codeBlock',
      )
      return { ...node, content }
    }
    offset++
    return node
  }
  const next = update(tree)
  return matched ? next : undefined
}

function reconcileItem(item, previous) {
  if (previous === item || !item.rich) return item
  let rich = item.rich
  for (const [key, tree] of Object.entries(item.rich)) {
    const value = plainValue(item, key)
    if (previous?.rich?.[key] === tree && plainValue(previous, key) === value) continue
    const before = richText(tree)
    if (before === value) continue
    if (rich === item.rich) rich = { ...rich }
    const next = editPlain(tree, before, value)
    if (next) rich[key] = next
    else delete rich[key]
  }
  if (rich === item.rich) return item
  const result = { ...item, rich }
  if (!Object.keys(rich).length) delete result.rich
  return result
}

export function reconcileRich(previousDoc, nextDoc) {
  let result = nextDoc
  for (const key of ['states', 'signals', 'groups', 'texts', 'transitions']) {
    const previous = previousDoc[key]
    const items = nextDoc[key]
    if (!items || items === previous) continue
    items.forEach((item, index) => {
      const updated = reconcileItem(item, previous?.[index])
      if (updated === item) return
      if (result === nextDoc) result = { ...nextDoc }
      if (result[key] === items) result[key] = items.slice()
      result[key][index] = updated
    })
  }
  return result
}
