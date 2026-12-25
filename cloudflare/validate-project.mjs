import { parseProject } from '../src/files.js'

// Online snapshots have a separate work budget. A small JSON file can describe
// a huge matrix of default values, long routed paths or many global arrivals.
const limits = { states: 512, signals: 512, transitions: 1024, texts: 512, groups: 256 }
const routes = new Set(['auto', 'horizontal', 'vertical', 'above', 'below', 'left', 'right'])

function requireValid(ok) {
  if (!ok) throw new Error('Invalid or unsupported SM Board project.')
}

function checkSize(input) {
  for (const [key, max] of Object.entries(limits)) {
    if ((key === 'texts' || key === 'groups') && input[key] === undefined) continue
    requireValid(Array.isArray(input[key]) && input[key].length <= max)
  }
  requireValid(input.states.length * input.signals.length <= 32768)
  let segments = 0
  for (const edge of input.transitions) {
    const offsets = edge?.tracks?.offsets?.length ?? 0
    const bends = edge?.bends?.length ?? 0
    requireValid(Number.isInteger(offsets) && offsets <= 256 && Number.isInteger(bends) && bends <= 256)
    segments += offsets + bends
    requireValid(segments <= 8192)
    if (edge?.route !== undefined) requireValid(routes.has(edge.route))
  }
  for (const state of input.states) {
    for (const list of [state?.junctions, state?.incomingJunctions]) {
      if (list !== undefined) requireValid(Array.isArray(list) && list.length <= 256)
    }
  }
}

// Screen for known active content and file signatures before accepting a project. Plain fields
// remain text (including HDL operators such as <, > and &&), and only the
// editor's validated rich-text tree is ever passed to a rich-text renderer.
const markup =
  /<\/?(?:!doctype\s+html|html|head|body|script|iframe|style|link|meta|base|svg|img|object|embed|applet|form|video|audio|math|input|button|div|span|h[1-6]|table)(?:[\s/]*>|[\s/]+[a-z_:])/i
const active =
  /(?:javascript|vbscript)\s*:|<a\s+href\s*=|\bdata\s*:\s*(?:[\w.+-]+\/[\w.+-]+\s*)?[,;]|;\s*base64\s*,|^\s*#!\s*\//i
const fileRuns = /(?:^|[^\w+/=-])([\w+/=-]{64,})/g
const script = /^\s*(?:(?:window|globalThis)\.)?(?:alert|eval|document\.write|console\.log)\s*\(/
const filePrefix =
  /^(?:iVBORw0KGgo|\/9j\/|R0lGOD[lh]|JVBERi0|UEsDB|TVqQA|f0VMRg|AGFzbQ|H4sIA|PHNjcmlwdD|PCFET0NUWVB)/

// Avoid allocating massive arrays/objects in JSON.parse, even if an
// administrator raises the HTTP byte limit. Syntax is still checked by JSON.parse.
function checkStructure(text) {
  let depth = 0,
    entries = 0
  // Each allowed rich-text block can add an object and its content array.
  const tokens = /[{}[\],"]|\\./g
  let quoted = false,
    match
  while ((match = tokens.exec(text))) {
    const token = match[0]
    if (token === '"') quoted = !quoted
    if (quoted) continue
    if (token === '{' || token === '[') requireValid(++depth <= 104)
    if (token === '}' || token === ']') depth--
    if (token === '[' || token === '{' || token === ',') requireValid(++entries <= 100000)
  }
}

// Bound the source tree before the import parser allocates defaults or
// deserializes a rich document. No open-ended traversal of unknown fields.
function inspectInput(raw) {
  let encoded = 0
  let lineBreaks = 0
  const multiline = new Map()
  function visit(value) {
    if (typeof value === 'string') {
      requireValid(value.length <= 32768 && !/[\uD800-\uDFFF]/u.test(value))
      if (/[\n\r]/.test(value)) {
        const lines = value.match(/\r\n?|\n/g).length
        lineBreaks += lines
        requireValid(lines < 1024 && lineBreaks <= 32768)
        multiline.set(value, lines)
      }
      if (value.length < 4) return
      requireValid(!markup.test(value) && !active.test(value) && !script.test(value))
      if (value.length >= 12) requireValid(!filePrefix.test(value.trimStart()))
      if (value.length >= 64) {
        const joined = value.replace(/[\r\n]/g, '')
        // Catch long attachments and payloads broken into smaller fields,
        // but allow full-width 0/1/X/Z bit vectors.
        for (const [, run] of joined.matchAll(fileRuns)) {
          if (/^[01xXzZ_]+$/.test(run)) continue
          requireValid(run.length < 512)
          if (/[a-z]/.test(run) && /[A-Z]/.test(run) && /[0-9+/]/.test(run)) encoded += run.length
          requireValid(encoded <= 8192)
        }
      }
    } else if (Array.isArray(value)) {
      requireValid(value.length <= 8192)
      for (const child of value) visit(child)
    } else if (value !== null && typeof value === 'object') {
      const keys = Object.keys(value)
      requireValid(keys.length <= 520)
      for (const key of keys) visit(value[key])
    }
  }
  visit(raw)
  return multiline
}

// Use the app's reconstructed object as the allowlist. Unknown keys dropped
// during a local import must be rejected here, even in frames or rich attrs.
function checkFields(value, target, depth = 0, rich = false) {
  requireValid(typeof value === typeof target && (value === null) === (target === null))
  if (value === null || typeof value !== 'object') return
  if (Array.isArray(value)) {
    requireValid(Array.isArray(target) && value.length === target.length)
    for (let i = 0; i < value.length; i++) checkFields(value[i], target[i], depth + 1, rich)
    return
  }
  requireValid(!Array.isArray(target))
  for (const key of Object.keys(value)) {
    const child = value[key]
    const richField = depth === 2 && key === 'rich'
    // ProseMirror can emit empty defaults which the local parser drops.
    if (!Object.hasOwn(target, key)) {
      if (rich && key === 'content' && Array.isArray(child) && !child.length) continue
      const optional = richField || (rich && key === 'attrs')
      requireValid(
        optional && child && typeof child === 'object' && !Array.isArray(child) && !Object.keys(child).length,
      )
      continue
    }
    checkFields(child, target[key], depth + 1, rich || richField)
  }
}

export function validateProject(rawString) {
  requireValid(typeof rawString === 'string' && rawString.length <= 16 * 1024 * 1024)
  checkStructure(rawString)
  const raw = JSON.parse(rawString.replace(/^\uFEFF/, ''))
  requireValid(raw && typeof raw === 'object' && !Array.isArray(raw))
  // Native project exports are unversioned v1 documents. A history backup or
  // an unknown future document must never silently become a partial snapshot.
  requireValid(raw.version === undefined || raw.version === 1)
  delete raw.version
  checkSize(raw)
  const multiline = inspectInput(raw)

  // The same parser as local import validates IDs and references, field sizes,
  // finite geometry, values, display options, and marks against their text.
  const clean = parseProject(rawString)
  delete raw.showPriorities // legacy alias validated and upgraded to priorityMode
  const signals = new Set(clean.signals.map((s) => s.id))
  let expanded = 0,
    outputBreaks = 0
  for (const [index, state] of raw.states.entries()) {
    const hidden = state.hiddenSignals
    if (hidden !== undefined) {
      requireValid(
        Array.isArray(hidden) && hidden.length <= signals.size && new Set(hidden).size === hidden.length,
      )
      requireValid(hidden.every((id) => signals.has(id)))
      delete state.hiddenSignals // retired per-state filter
    }
    if (state.manualCode === false) delete state.manualCode
    if (state.autoName === true && clean.states[index].autoName === undefined) delete state.autoName
    if (state.tint === null) delete state.tint
    for (const value of Object.values(clean.states[index].values)) {
      expanded += value.length
      if (multiline.size) outputBreaks += multiline.get(value) || 0
    }
  }
  requireValid(outputBreaks <= 32768)
  requireValid(expanded <= Math.max(1024 * 1024, rawString.length * 2))
  const sources = new Map(clean.texts.map((box) => [box.id, box.sourceIds?.length ?? clean.states.length]))
  let arrivals = 0
  for (const edge of clean.transitions) arrivals += sources.get(edge.from) ?? 0
  requireValid(arrivals <= 32768)
  checkFields(raw, clean)
  delete clean.projectId // local draft/history identity is never portable
  return JSON.stringify(clean)
}
