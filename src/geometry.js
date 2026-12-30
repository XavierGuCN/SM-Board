import { plainNoteLines } from './noteWrap.js'
import { outputAction } from './outputAction.js'
import { initialOutput } from './outputBehavior.js'
import {
  sharedPorts,
  reserveJunctionSpace,
  routeBranch,
  resolveJunction,
  routeJunctions,
  junctionPosition,
} from './junctions.js'
import { displayLabel, isUnconfirmedClock, oneClockLabel } from './conditionText.js'
import { sourceLabel } from './conditionSources.js'
import { measureGlobal } from './globalBox.js'
import { anchor, routeAnchor } from './outline.js'
import { edgePath } from './paths.js'
import { positioned, recordPositions, dividersOf, stateBlocks } from './reflow.js'
import { pinAt, pinnedPoint, nearestState } from './anchors.js'
import { clamp, defaultShape, defaultVerticalGap } from './model.js'
import { canvasPriorities } from './priorities.js'
import { fitFramesToWires, groupFrames, markFramePorts, reserveConditionSpace } from './groupLayout.js'
import { placeLabels, globalBadges } from './labels.js'
import { mono, sans, layoutRichBox, widestLine } from './richLayout.js'
export { mono, sans }
const ctx = document.createElement('canvas').getContext('2d')
const measure = (s, size, font = mono) => {
  ctx.font = size + 'px ' + font
  return ctx.measureText(s).width
}
export function fitText(s, width, size, font = mono) {
  if (measure(s, size, font) <= width) return s
  const arr = Array.from(s)
  let low = 0,
    high = arr.length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (measure(arr.slice(0, mid).join('') + '…', size, font) > width) high = mid - 1
    else low = mid
  }
  return arr.slice(0, low).join('') + '…'
}

// Preserve explicit blank lines and indentation. Wrap long expressions at
// whitespace if possible and split unbroken identifiers only when necessary.
function wrap(value, width, size, font = mono) {
  ctx.font = size + 'px ' + font
  const lines = []
  for (const line of value.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
    if (ctx.measureText(line).width <= width) {
      lines.push(line)
      continue
    }
    let current = ''
    for (const ch of line) {
      if (current && ctx.measureText(current + ch).width > width) {
        const space = current.lastIndexOf(' ') + 1
        const cut = space > current.length * 0.55 && current.slice(0, space).trim() ? space : current.length
        lines.push(current.slice(0, cut))
        current = current.slice(cut)
      }
      current += ch
    }
    lines.push(current)
  }
  return lines
}
function widest(value, size) {
  return value
    .replace(/\t/g, '    ')
    .split(/\r?\n/)
    .reduce((w, line) => Math.max(w, measure(line, size)), 0)
}
function noteRect(box) {
  const fontSize = box.fontSize ?? 16
  const w = box.width ?? 224
  const lineHeight = Math.ceil(fontSize * 1.45)
  const padding = 12
  const available = w - 2 * padding
  const richLayout = box.text && box.rich?.text ? layoutRichBox(ctx, box, available, fontSize) : null
  const lines = richLayout ? [] : plainNoteLines(ctx, box, available, fontSize, sans)
  const h = (richLayout?.height ?? lines.length * lineHeight) + padding * 2
  return {
    ...box,
    kind: 'text',
    w,
    h,
    fontSize,
    padding,
    lines,
    richLayout,
    lineHeight,
    left: box.x - w / 2,
    right: box.x + w / 2,
    top: box.y - h / 2,
    bottom: box.y + h / 2,
  }
}

export const outputMarker = { size: 11, gap: 6 }

export function nodeRects(doc) {
  const signals = doc.signals.filter((s) => doc.visible.includes(s.id))
  const nameWidths = signals.map((s) => measure(s.name, 13.5))
  // The same amount of space for both labels keeps ports fixed as incoming paths change.
  const markerWidth = Math.ceil(measure('(keep)', outputMarker.size)) + outputMarker.gap
  const states = doc.states.map((s) => {
    const initial = doc.initial === s.id
    const outputs = signals.map((sig) => {
      const value = s.values[sig.id] ?? initialOutput(sig)
      const action = outputAction(doc, s, sig)
      const chipWidth = Math.max(28, Math.min(196, Math.ceil(widest(value, 13)) + 18))
      return { ...sig, value, action, chipWidth }
    })
    const valueWidth = Math.max(28, ...outputs.map((o) => o.chipWidth))
    let w = Math.min(340, Math.max(206, Math.ceil(measure(s.code, 16) + measure(s.name, 16) + 67)))
    for (const [i, output] of outputs.entries()) {
      // Keep literal chips compact even alongside wide expressions. Let a long
      // signal grow into the extra label space before wrapping its name.
      if (!output.action && output.value !== '1' && output.value !== '0') output.chipWidth = valueWidth
      const rowWidth = Math.min(340, Math.ceil(nameWidths[i] + output.chipWidth + 52))
      w = Math.max(w, rowWidth + (output.action ? markerWidth : 0))
    }
    const codeWidth = Math.min(Math.ceil(measure(s.code, 16)) + 3, Math.floor((w - 48) * 0.48))
    // Split the spare space evenly above and below the signal rows.
    const padding = outputs.length ? 7 : 0
    let outputHeight = 0
    for (const output of outputs) {
      output.lines = wrap(output.value, output.chipWidth - 14, 13)
      output.names = wrap(output.name, w - output.chipWidth - 44 - (output.action ? markerWidth : 0), 13.5)
      const rowHeight = 28 + (Math.max(output.lines.length, output.names.length) - 1) * 18
      output.y = 50 + padding + outputHeight + rowHeight / 2
      output.chipHeight = 21 + (output.lines.length - 1) * 18
      outputHeight += rowHeight
    }
    const h = 50 + outputHeight + padding * 2
    return {
      ...s,
      shape: s.shape ?? defaultShape,
      w,
      h,
      initial,
      outputs,
      codeWidth,
      left: s.x - w / 2,
      right: s.x + w / 2,
      top: s.y - h / 2,
      bottom: s.y + h / 2,
    }
  })
  const texts = (doc.texts || []).map((box) => {
    if (box.role === 'note') {
      const rect = noteRect(box)
      if (box.noteFor) rect.hidden = !doc.showNotes || doc.hiddenNotes.includes(box.noteFor)
      return rect
    }
    const sourceText = sourceLabel(doc.states, box, doc.transitions)
    // Older projects predate the role field. Only notes are plain text boxes.
    const content =
      !box.text?.trim() && box.rtlCondition?.trim()
        ? { ...box, text: box.rtlCondition, rich: undefined }
        : box
    return { ...content, kind: 'text', role: 'global', ...measureGlobal(ctx, content, sourceText) }
  })
  return [...states, ...texts]
}
const P = (x, y) => ({ x, y })
function routeEdge(edge, a, b, nodes, index, total, lanes, labelWidth) {
  // Decide the side before projecting onto a non-rectangular outline.
  // The closest bounding-box side may differ near a curved or sloped corner.
  function ends(axis, source, target, m, n) {
    const side = (d) => (axis === 'x' ? (d < 0 ? 'left' : 'right') : d < 0 ? 'top' : 'bottom')
    const startPort = side(source),
      endPort = side(target)
    const start = routeAnchor(a, startPort, m)
    const end = routeAnchor(b, endPort, n, 3)
    return { start, end, startPort, endPort }
  }
  const dx = b.x - a.x,
    dy = b.y - a.y
  const sx = dx < 0 ? -1 : 1,
    sy = dy < 0 ? -1 : 1
  const offset = index - (total - 1) / 2
  const route = edge.route || 'auto'
  if (a.id === b.id) {
    const down = route === 'below'
    const bulge = (down ? 1 : -1) * (65 + index * 44),
      y = down ? a.bottom : a.top
    const direction = down ? 1 : -1
    const endpoints = ends('y', direction, direction, a.x + 41, a.x - 41)
    const { start, end } = endpoints
    return { ...endpoints, via: [P(start.x, y + bulge), P(end.x, y + bulge)], mid: P(a.x, y + bulge) }
  }
  const ygap = Math.abs(dy) - (a.h + b.h) / 2
  const xgap = Math.abs(dx) - (a.w + b.w) / 2
  const vertical =
    route === 'vertical' ||
    (route !== 'horizontal' && (ygap > 40 ? Math.abs(dy) > Math.abs(dx) * 0.65 : xgap < 0 && ygap > xgap))
  let outer = ['below', 'above', 'left', 'right'].includes(route) ? route : null
  if (!outer && route === 'auto') {
    const between = nodes.filter(
      (n) => n !== a && n !== b && Math.min(a.x, b.x) < n.x && n.x < Math.max(a.x, b.x),
    )
    if (Math.abs(dy) < 12 && between.some((n) => a.y > n.top - 12 && a.y < n.bottom + 12)) {
      outer = a.y <= nodes.reduce((m, n) => m + n.y, 0) / nodes.length ? 'above' : 'below'
    }
    if (
      Math.abs(dx) < 12 &&
      nodes.some(
        (n) =>
          n !== a &&
          n !== b &&
          Math.min(a.y, b.y) < n.y &&
          n.y < Math.max(a.y, b.y) &&
          a.x > n.left &&
          a.x < n.right,
      )
    ) {
      const avg = nodes.reduce((m, n) => m + n.x, 0) / nodes.length
      // Avoid routing a bypass through a global condition next to either endpoint.
      const available = (side) => {
        const behindText = nodes.some(
          (n) =>
            n.kind === 'text' &&
            (side === 'right' ? n.left > a.right : n.right < a.left) &&
            [a, b].some((endpoint) => n.top < endpoint.bottom && n.bottom > endpoint.top),
        )
        if (behindText) return Infinity
        return lanes[side].filter((l) => l.bottom >= Math.min(a.y, b.y) && l.top <= Math.max(a.y, b.y)).length
      }
      outer = nodes.every((n) => n.kind === 'text' || Math.abs(n.x - a.x) < 12)
        ? available('right') < available('left')
          ? 'right'
          : 'left'
        : a.x <= avg
          ? 'left'
          : 'right'
    }
  }
  // A diagonal spanning several rows can run through a card in either
  // column. Use the open gutter and put the label between the target row
  // and its neighbour, clear of the horizontal transition across that row.
  if (!outer && route === 'auto' && xgap > 56 && ygap > 40) {
    const endpoints = ends('x', sx, -sx, a.y + 21 * sy, b.y - 21 * sy)
    const { start, end } = endpoints
    const x = (start.x + end.x) / 2 + offset * 22
    const middle = nodes.filter(
      (n) => n !== a && n !== b && n.y > Math.min(a.y, b.y) && n.y < Math.max(a.y, b.y),
    )
    const blocked = middle.some((n) => Math.abs(n.x - a.x) < 12 || Math.abs(n.x - b.x) < 12)
    if (blocked && middle.every((n) => x < n.left - 10 || x > n.right + 10)) {
      const gap = Math.min(...middle.map((n) => sy * (b.y - n.y) - (b.h + n.h) / 2))
      const y = gap >= 30 ? b.y - (sy * (b.h + gap)) / 2 : (start.y + end.y) / 2
      return { ...endpoints, via: [P(x, start.y), P(x, end.y)], mid: P(x, y) }
    }
  }
  if (outer === 'above' || outer === 'below') {
    const s = outer === 'above' ? -1 : 1
    const x1 = a.x,
      x2 = b.x + clamp(sx * (Math.abs(dy) > 50 ? 56 : 0), -70, 70)
    const endpoints = ends('y', s, s, x1, x2)
    const other = nodes.filter((n) => n.right >= Math.min(x1, x2) && n.left <= Math.max(x1, x2))
    const y = s * (Math.max(...other.map((n) => s * n.y + n.h / 2)) + 66 + index * 35)
    return { ...endpoints, via: [P(endpoints.start.x, y), P(endpoints.end.x, y)], mid: P((x1 + x2) / 2, y) }
  }
  if (outer) {
    const s = outer === 'left' ? -1 : 1
    const top = Math.min(a.y, b.y),
      bottom = Math.max(a.y, b.y)
    const occupied = lanes[outer].filter((l) => l.bottom >= top && l.top <= bottom)
    const base = Math.max(
      ...nodes.filter((n) => n.bottom >= top && n.top <= bottom).map((n) => s * n.x + n.w / 2),
    )
    const spacing = Math.max(76, labelWidth / 2 + 24)
    let distance = base + spacing
    for (const lane of occupied)
      distance = Math.max(distance, lane.distance + Math.max(46, (lane.width + labelWidth) / 2 + 14))
    const x = s * distance
    const offset = clamp(occupied.length * 13, 0, 32)
    const endpoints = ends(
      'x',
      s,
      s,
      a.y + Math.min(a.h / 2 - 12, 12 + offset),
      b.y - Math.min(b.h / 2 - 12, 12 + offset),
    )
    lanes[outer].push({ top, bottom, distance, width: labelWidth })
    return { ...endpoints, via: [P(x, endpoints.start.y), P(x, endpoints.end.y)] }
  }
  if (vertical) {
    // Keep diagonal branches clear of the central transition label.
    const limit = total === 1 ? 62 : 48
    const shift = clamp(dx * 0.22, -limit, limit),
      gap = Math.min(112, (Math.min(a.w, b.w) - 68) / Math.max(total - 1, 1))
    return ends('y', sy, -sy, a.x + shift + offset * gap, b.x - shift + offset * gap)
  }
  const gap = Math.min(56, (Math.min(a.h, b.h) - 26) / Math.max(total - 1, 1))
  const shift = clamp(dy * 0.2, -20, 20)
  return ends('x', sx, -sx, a.y + shift + offset * gap, b.y - shift + offset * gap)
}

// An absent anchor belongs to a legacy or newly placed box. Explicit null
// means the user chose free mode and must survive future loads and edits.
export function prepareFrames(doc) {
  const texts = doc.texts || []
  const missingFrame = doc.states.some((s) => !s.frame)
  if (!missingFrame && texts.every((t) => t.frame && (t.anchor !== undefined || !doc.states.length))) return doc
  const nodes = positioned(nodeRects(doc), doc.verticalGap)
  const states = nodes.slice(0, doc.states.length)
  const reference = doc.states.map((s, i) => ({ ...s, ...(s.frame ?? states[i]) }))
  const targets = new Map()
  const multiple = new Set()
  for (const { from, to } of doc.transitions) {
    if (!targets.has(from)) targets.set(from, to)
    else if (targets.get(from) !== to) multiple.add(from)
  }
  const boxes = texts.map((t, i) => {
    const n = nodes[states.length + i]
    const item = t.frame ? t : { ...t, frame: { w: n.w, h: n.h } }
    if (item.anchor !== undefined || !states.length) return item
    // Do not turn the first destination into a shared boundary when opening
    // an older following rule with separate destinations and no saved anchor.
    if (item.sourceMode === 'following' && multiple.has(item.id)) return { ...item, anchor: null }
    const candidates = t.frame ? reference : states
    const preferred = t.noteFor || targets.get(t.id)
    const target = candidates.find((s) => s.id === preferred) || nearestState(candidates, n)
    return { ...item, anchor: pinAt({ ...n, ...item.frame }, target) }
  })
  const next = { ...doc, texts: boxes }
  return missingFrame
    ? recordPositions(
        next,
        nodes.filter((n) => n.kind !== 'text'),
      )
    : next
}

// Preview only the new wire. Reflowing the diagram while hovering could
// move the destination away from the pointer before the user releases it.
export function previewBranch(graph, dot, target, { port, ratio }) {
  const { nodes, edges, junctions } = graph
  const visible = dot.rootKey ? junctions.find((j) => j.key === dot.rootKey) : dot
  const joint = visible.routingRoot ?? visible
  const obstacles = nodes.filter((n) => n.role !== 'note')
  const { incoming } = joint
  const owner = nodes.find((n) => n.id === (incoming ? joint.to : joint.from))
  const [a, b] = incoming ? [target, owner] : [owner, target]
  const edge = { from: a.id, to: b.id, [incoming ? 'fromPort' : 'toPort']: port }
  if (port === 'auto') {
    Object.assign(edge, routeEdge(edge, a, b, obstacles, 0, 1, { left: [], right: [] }, 0))
  } else if (incoming) {
    edge.startPort = port
    edge.start = anchor(target, port, ratio)
  } else {
    edge.endPort = port
    edge.end = anchor(target, port, ratio, 3)
  }
  Object.assign(edge, routeBranch(joint, edge, target, nodes))
  const siblings = edges
    .filter((e) => (incoming ? e.mergeKey : e.junctionKey) === joint.key)
    .map((e) => ({ ...e, points: e.fullBranch ?? e.points }))
  const splits = resolveJunction(joint, [...siblings, edge])
  const existing = junctions.filter((j) => j.key === joint.key || j.rootKey === joint.key)
  const split = splits.find((p) => !existing.some((j) => p.x === j.x && p.y === j.y))
  return { path: edge.path, split }
}

// Only wires using the same pair of ports compete for lanes. Resolve
// automatic sides before staggering, without reserving any exterior lanes.
function parallelGroups(doc, nodes) {
  const pairs = new Map()
  for (const e of doc.transitions) {
    const key = JSON.stringify([e.from, e.to].sort())
    if (!pairs.has(key)) pairs.set(key, [])
    pairs.get(key).push(e)
  }
  const plan = new Map()
  const lookup = new Map(nodes.map((n) => [n.id, n]))
  const fixed = (side) => side && side !== 'auto'
  for (const pair of pairs.values()) {
    if (pair.length === 1) continue
    const groups = new Map()
    for (const e of pair) {
      const a = lookup.get(e.from),
        b = lookup.get(e.to)
      if (!a || !b) continue
      let route
      const port = (key, side) => {
        if (fixed(e[key + 'Port'])) return [e[key + 'Port'], e[key + 'Ratio'] ?? 0.5]
        route ??= routeEdge(e, a, b, nodes, 0, 1, { left: [], right: [] }, 0)
        return [route[side], 0.5]
      }
      const ends = [port('from', 'startPort'), port('to', 'endPort')]
      const key = JSON.stringify(e.from > e.to ? ends.reverse() : ends)
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(e)
    }
    for (const group of groups.values()) {
      // A second, fully automatic return can take the spare lane by
      // itself. A fixed return on the same ports needs the center free.
      const [first, back] = group
      const keepFirst =
        group.length === 2 && first.from !== back.from && !fixed(back.fromPort) && !fixed(back.toPort)
      group.forEach((edge, i) => {
        if (i || !keepFirst) plan.set(edge.id, [i, group.length])
      })
    }
  }
  return (edge) => plan.get(edge.id) ?? [0, 1]
}

export function portGroups(doc, nodes) {
  // This pass plans state rows before pinned conditions have positions.
  // Include global arrivals only in the final routing pass in graphOf.
  const states = nodes.filter((n) => n.kind !== 'text')
  const obstacles = nodes.filter((n) => n.role !== 'note')
  const lanes = { left: [], right: [] }
  let parallel
  const ports = sharedPorts(doc, states, (edge, a, b) => {
    parallel ??= parallelGroups(doc, obstacles)
    return routeEdge(edge, a, b, obstacles, ...parallel(edge), lanes, 0)
  })
  if (ports.length && doc.groups?.length) {
    const lookup = new Map(states.map((n) => [n.id, n]))
    markFramePorts(ports, groupFrames(doc.groups, lookup), lookup)
  }
  return ports
}

export function edgeDetails(doc, edgeId) {
  // The inspector and the canvas must agree after a leg slides past a
  // routing anchor. Keep disabled ports available for re-enabling too.
  const { nodes, edges, junctions, disabledJunctions } = graphOf(doc)
  return {
    nodes,
    canStraighten: edges.find((e) => e.id === edgeId)?.canStraighten,
    junctions: [...junctions, ...disabledJunctions].filter((j) => !j.rootKey && j.edgeIds.includes(edgeId)),
  }
}

// Use the same rendered dimensions for frame clearance, routing and export.
// A label between frames wraps at a stable width so its own gap cannot
// change its line breaks on the next layout pass.
function measureCondition(doc, e, a, b, priority = '', crossing = false) {
  const oneClock = isUnconfirmedClock(e, a)
  const text = doc.showLabels === false ? '' : oneClock ? oneClockLabel : displayLabel(e)
  const pw = priority ? Math.ceil(measure(priority, 12)) + 16 : 0
  const room = Math.abs(a.x - b.x) - (a.w + b.w) / 2
  const horizontal = room > 0 && Math.abs(a.y - b.y) < (a.h + b.h) / 2
  const gapY = Math.abs(a.y - b.y) - (a.h + b.h) / 2
  const available = horizontal && !crossing ? clamp(room - pw - 35, 88, 340) : 314
  let lines = text ? wrap(text, available, 13) : []
  // Prefer a slightly wider label over pushing a long expression away
  // from a short vertical connection. Keep room for the arrow tip.
  if (!crossing && !horizontal && gapY > 0 && lines.length > 2) {
    for (const width of [388, 464]) {
      if (lines.length * 18 + 6 <= gapY - 18) break
      const wider = wrap(text, width, 13)
      if (wider.length < lines.length) lines = wider
    }
  } else if (lines.length > 8 && available < 300) lines = wrap(text, 320, 13)
  // Reserve the confirmation mark inside the label's hit area and cutout.
  const clockWidth = oneClock && text ? 18 : 0
  const tw = text ? Math.ceil(Math.max(...lines.map((line) => measure(line, 13)))) + 17 + clockWidth : 0
  const labelHeight = 24 + Math.max(0, lines.length - 1) * 18
  const labelWidth = pw + tw
  return { text, oneClock, clockWidth, lines, priority, pw, tw, labelWidth, labelHeight }
}

// Place annotations only after resolving the state rows and any in-progress
// drag. This keeps previews, committed moves and exports on the same geometry.
export function placedNodes(doc, drag = null, labels, measured) {
  const nodes = positioned(nodeRects(doc), doc.verticalGap)
  const ports = portGroups(doc, nodes)
  const lookup = new Map(nodes.map((n) => [n.id, n]))
  reserveJunctionSpace(nodes, ports, doc.verticalGap)
  if (doc.groups?.length || doc.showLabels !== false) {
    labels ??= canvasPriorities(doc).labels
    reserveConditionSpace(doc, nodes, ports, (edge, a, b, crossing) => {
      const condition = measureCondition(doc, edge, a, b, labels.get(edge.id), crossing)
      if (crossing || !drag) measured?.set(edge.id, condition)
      return condition
    })
  }
  for (const n of nodes) {
    const move = drag?.positions?.get(n.id) ?? (n.id === drag?.id ? drag : null)
    const state = lookup.get(n.anchor?.id)
    const point = move ?? (state ? pinnedPoint(n, state) : n)
    if (point === n && n.kind !== 'text') continue
    n.x = point.x
    n.y = point.y
    n.left = n.x - n.w / 2
    n.right = n.x + n.w / 2
    n.top = n.y - n.h / 2
    n.bottom = n.y + n.h / 2
  }
  return nodes
}

export function graphOf(doc, drag = null, showGlobalBadges = true) {
  const { labels, globals } = canvasPriorities(doc)
  const measured = new Map()
  const nodes = placedNodes(doc, drag, labels, measured).filter((n) => !n.hidden)
  const movingStates = !!drag && nodes.some((n) => n.kind !== 'text' && drag.positions?.has(n.id))
  const showBlocks = doc.showBlocks === true || (doc.showBlocks === 'auto' && movingStates)
  const dividers = showBlocks ? dividersOf(nodes, movingStates) : []
  const obstacles = nodes.filter((n) => n.role !== 'note')
  const lookup = new Map(nodes.map((n) => [n.id, n]))
  const groups = groupFrames(doc.groups, lookup)
  const parallel = parallelGroups(doc, obstacles)
  const lanes = { left: [], right: [] }
  // Only re-evaluate wires whose endpoints move relative to each other.
  // A rigid group move, a curve or a hand-routed path keeps its own geometry.
  const follow = new Set()
  const edges = doc.transitions.map((edge) => {
    let e = edge
    if (
      movingStates &&
      drag.displaced &&
      drag.positions.has(edge.from) !== drag.positions.has(edge.to) &&
      (edge.style === 'straight' || (edge.style === 'polyline' && !edge.tracks && !edge.bends))
    ) {
      follow.add(edge.id)
      // Evaluate the actual projected ports, including automatic return lanes.
      // Don't resurrect an inactive detour from a previously selected style.
      e = { ...edge, style: 'polyline', tracks: undefined, bends: undefined }
    }
    const a = lookup.get(e.from),
      b = lookup.get(e.to)
    const condition = measured.get(e.id) ?? measureCondition(doc, e, a, b, labels.get(e.id))
    const automatic = routeEdge(e, a, b, obstacles, ...parallel(edge), lanes, condition.labelWidth)
    const result = edgePath(e, a, b, automatic, nodes, follow.has(e.id))
    if (edge.style === 'straight' && result.canStraighten) e = edge
    return {
      ...e,
      ...result,
      ...condition,
      global: a.kind === 'text',
    }
  })
  const ports = sharedPorts({ transitions: edges }, nodes, (edge) => edge)
  markFramePorts(ports, groups, lookup)
  const junctions = routeJunctions(ports, lookup, edges, nodes, doc.verticalGap)
  fitFramesToWires(groups, nodes, edges, junctions)
  for (const g of groups) {
    const x = 17
    const lines = [fitText(g.name, g.w - 2 * x, 14, sans)]
    g.title = { x, lines, w: widestLine(ctx, lines, g.rich?.name, 14, sans, 500) }
  }
  // A shared branch must stay attached to its fork or merge when reset.
  for (const e of edges) {
    if (e.junctionKey || e.mergeKey) e.canStraighten = false
    else if (e.canStraighten && follow.has(e.id)) e.style = 'straight'
  }
  // Reserve the shared runs too, so even a tall condition on a short
  // drop cannot cover the common line or obscure the next turn.
  const occupied = [...nodes]
  for (const j of junctions) {
    occupied.push({ x: j.x, y: j.y, w: 14, h: 14 })
    for (let i = 1; i < j.points.length; i++) {
      const a = j.points[i - 1],
        b = j.points[i]
      occupied.push({
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        w: Math.abs(a.x - b.x),
        h: Math.abs(a.y - b.y),
      })
    }
  }
  placeLabels(edges, occupied, ports, groups)
  const badges = showGlobalBadges ? globalBadges(nodes, globals, edges, groups, occupied) : []
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  const add = ({ x, y }, w = 0, h = 0) => {
    left = Math.min(left, x - w / 2)
    top = Math.min(top, y - h / 2)
    right = Math.max(right, x + w / 2)
    bottom = Math.max(bottom, y + h / 2)
  }
  nodes.forEach((n) => add(n, n.w, n.h))
  junctions.forEach((j) => j.points.forEach((p) => add(p, 12, 12)))
  groups.forEach((g) => add(g, g.w, g.h))
  badges.forEach((b) => add(b, b.w, b.h))
  edges.forEach((e) => {
    e.points.forEach((p) => add(p))
    if (e.labelWidth) add(e.mid, e.labelWidth, e.labelHeight)
  })
  if (!nodes.length) add(P(0, 0), 360, 240)
  return {
    nodes,
    edges,
    badges,
    labelBackground: doc.labelBackground !== false,
    labelBorder: !!doc.labelBorder,
    junctions,
    disabledJunctions: ports.filter((g) => g.disabled).map((g) => junctionPosition(g, lookup, doc.verticalGap)),
    groups,
    dividers,
    bounds: {
      left,
      right,
      top,
      bottom,
      width: right - left,
      height: bottom - top,
      x: (left + right) / 2,
      y: (top + bottom) / 2,
    },
  }
}

// Keep the first row fixed. Translate each subsequent block as a whole,
// measuring the gap from its current top to the preceding block's bottom.
export function applyVerticalGap(doc, verticalGap) {
  // Apply a new baseline even when it happens to equal the current gap
  // with a tall condition visible.
  const nodes = placedNodes({ ...doc, showLabels: false })
  let previousBottom
  let changed = false
  for (const block of stateBlocks(nodes)) {
    const dy = previousBottom === undefined ? 0 : previousBottom + verticalGap - block.top
    if (Math.abs(dy) > 1e-7) {
      changed = true
      for (const n of block.members) n.y += dy
    }
    previousBottom = block.bottom + dy
  }
  const next = verticalGap === doc.verticalGap ? doc : { ...doc, verticalGap }
  return changed ? recordPositions(next, nodes) : next
}

export function layoutStates(doc) {
  if (!doc.states.length) return doc
  const all = nodeRects(doc)
  const nodes = all.filter((n) => n.kind !== 'text')
  const outgoing = new Map(nodes.map((n) => [n.id, []]))
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const order = new Map(nodes.map((n, i) => [n.id, i]))
  for (const e of doc.transitions) outgoing.get(e.from)?.push(e.to)
  // Traverse forward branches in state list order. Changing transition
  // priority must not reorder cards or affect the stored transitions.
  for (const targets of outgoing.values()) targets.sort((a, b) => order.get(a) - order.get(b))
  // A downward fork visits its unplaced destinations as one row. Keep the
  // closest column under the parent, respecting the existing left/right split.
  const forks = new Map()
  for (const group of portGroups(doc, all)) {
    if (group.disabled || group.side !== 'bottom') continue
    const id = group.incoming ? group.to : group.from
    if (!forks.has(id)) forks.set(id, [])
    forks.get(id).push(group.peers)
  }
  const oldX = new Map(nodes.map((n) => [n.id, n.x]))
  const planned = new Map()
  // Leave room for pinned text directly above or below a card.
  const clearance = new Map()
  const column = Math.max(...nodes.map((n) => n.w))
  for (const t of all) {
    if (!t.anchor || t.hidden) continue
    const n = byId.get(t.anchor.id)
    const p = pinnedPoint(t, n)
    if (Math.abs(p.x - n.x) >= (column + t.w) / 2) continue
    const pad = clearance.get(n.id) || { above: 0, below: 0 }
    pad.above = Math.max(pad.above, n.y - p.y + (t.h - n.h) / 2)
    pad.below = Math.max(pad.below, p.y - n.y + (t.h - n.h) / 2)
    clearance.set(n.id, pad)
  }
  const visited = new Set()
  const todo = nodes.map((n) => n.id).reverse()
  if (!doc.useStateOrder) todo.push(doc.initial)
  let y = 0
  while (todo.length) {
    const id = todo.pop()
    if (visited.has(id)) continue
    const parent = planned.get(id)
    const row = parent ? parent.ids.map((key) => byId.get(key)) : [byId.get(id)]
    const top = y + Math.max(...row.map((n) => clearance.get(n.id)?.above ?? 0))
    let left, right
    for (const n of row) {
      visited.add(n.id)
      if (left === undefined) n.x = parent?.x ?? 0
      else if (n.x < parent.oldX || (n.x === parent.oldX && right - parent.x > parent.x - left))
        n.x = left - 140 - n.w / 2
      else n.x = right + 140 + n.w / 2
      left = Math.min(left ?? n.x, n.x - n.w / 2)
      right = Math.max(right ?? n.x, n.x + n.w / 2)
      n.y = top + n.h / 2
    }
    y =
      top +
      Math.max(...row.map((n) => n.h + (clearance.get(n.id)?.below ?? 0))) +
      (doc.verticalGap ?? defaultVerticalGap)
    for (const n of row) {
      for (const targets of forks.get(n.id) ?? []) {
        const ids = [...targets].filter((key) => !visited.has(key) && !planned.has(key))
        if (ids.length < 2) continue
        const delta = (key) => Math.abs(oldX.get(key) - oldX.get(n.id))
        ids.sort((a, b) => delta(a) - delta(b) || order.get(a) - order.get(b))
        const plan = { ids, x: n.x, oldX: oldX.get(n.id) }
        for (const key of ids) planned.set(key, plan)
      }
    }
    if (!doc.useStateOrder)
      for (const n of [...row].reverse())
        for (let i = outgoing.get(n.id).length - 1; i >= 0; i--) todo.push(outgoing.get(n.id)[i])
  }
  return recordPositions({ ...doc, transitions: doc.transitions.map((e) => ({ ...e, route: 'auto' })) }, all)
}
