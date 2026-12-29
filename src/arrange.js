import { placedNodes, portGroups } from './geometry'
import { junctionGaps, setJunction } from './junctions.js'
import { defaultVerticalGap, uid } from './model'
import { recordPositions } from './reflow'

export function selectedGroup(groups, selected) {
  return groups.find((g) => g.ids.length === selected.size && g.ids.every((id) => selected.has(id)))
}

export function groupSelection(doc, ids, ungroup = false) {
  const requested = new Set(ids)
  const selected = new Set(doc.states.filter((s) => requested.has(s.id)).map((s) => s.id))
  const groups = doc.groups || []
  if (!selected.size || (!ungroup && (selected.size < 2 || selectedGroup(groups, selected)))) return doc

  // If only part of a group is transferred, keep the other members together.
  const remaining = []
  let changed = false
  for (const group of groups) {
    const members = group.ids.filter((id) => !selected.has(id))
    if (members.length === group.ids.length) remaining.push(group)
    else {
      changed = true
      if (members.length > 1) remaining.push({ ...group, ids: members })
    }
  }
  if (ungroup) {
    if (!changed) return doc
    // Keep the painted positions. Only subtract temporary label clearance
    // that the remaining diagram will actually put back after ungrouping.
    const next = { ...doc, groups: remaining }
    const visible = placedNodes(doc)
    if (visible.some((n) => n.conditionShift)) {
      const after = placedNodes(next)
      for (const [i, n] of visible.entries()) {
        n.conditionShift = after[i].conditionShift
        n.displayY = n.y
      }
    }
    return recordPositions(next, visible)
  }
  const names = new Set(groups.map((g) => g.name))
  let i = 1
  while (names.has('Group ' + i)) i++
  return { ...doc, groups: [...remaining, { id: uid(), name: 'Group ' + i, ids: [...selected] }] }
}

const x = { at: 'x', size: 'w', gap: 120 }
const y = { at: 'y', size: 'h' }
const actions = {
  left: [x, 'start'],
  center: [x, 'center'],
  right: [x, 'end'],
  top: [y, 'start'],
  middle: [y, 'center'],
  bottom: [y, 'end'],
  horizontal: [x, 'space'],
  vertical: [y, 'space'],
}

// Resolve intersections created when a row becomes a column or vice versa.
// With a reference, sweep outwards from it on either side. Otherwise average
// the sweeps to expand a tight stack around its original centre.
function separate(nodes, { at, size, gap }, reference) {
  const pivot = nodes.indexOf(reference)
  const forward = [nodes[0][at]]
  const backward = []
  const steps = []
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1],
      b = nodes[i]
    const extent = (a[size] + b[size]) / 2
    const space = b[at] - a[at] - extent
    steps[i] = extent + (space < 0 ? gap : Math.min(space, gap))
    forward[i] = i === pivot ? b[at] : Math.max(b[at], forward[i - 1] + steps[i])
  }
  const last = nodes.length - 1
  backward[last] = nodes[last][at]
  for (let i = last - 1; i >= 0; i--) {
    backward[i] = i === pivot ? nodes[i][at] : Math.min(nodes[i][at], backward[i + 1] - steps[i + 1])
  }
  nodes.forEach((n, i) => {
    if (pivot < 0) n[at] = (forward[i] + backward[i]) / 2
    else n[at] = i < pivot ? backward[i] : forward[i]
  })
}

// Slide only along the free axis, leaving the chosen alignment or spacing exact.
function avoidObstacles(node, fixed, axis, cross) {
  const point = node[cross.at]
  const blocked = []
  let collision = false
  for (const other of fixed) {
    if (Math.abs(node[axis.at] - other[axis.at]) >= (node[axis.size] + other[axis.size]) / 2) continue
    const radius = (node[cross.size] + other[cross.size]) / 2
    const center = other[cross.at]
    if (Math.abs(point - center) < radius) collision = true
    blocked.push([center - radius - 32, center + radius + 32])
  }
  if (!collision) return
  blocked.sort((a, b) => a[0] - b[0])
  let start = -Infinity,
    end = -Infinity
  for (const [left, right] of blocked) {
    if (left > end) {
      if (left > point) break
      start = left
    }
    end = Math.max(end, right)
  }
  node[cross.at] = point - start < end - point ? start : end
}

// Pack selected cards with their shared stems already accounted for. Otherwise
// the row pass would push unselected neighbours down to make room a second time.
function layoutColumn(doc, selected, referenceId) {
  const gap = doc.verticalGap ?? defaultVerticalGap
  const nodes = placedNodes({ ...doc, showLabels: false })
  const moving = nodes
    .filter((n) => n.kind !== 'text' && selected.has(n.id))
    .sort((a, b) => a.y - b.y || a.x - b.x)
  if (moving.length < 2) return doc
  const ids = new Set(moving.map((n) => n.id))
  const attached = nodes.filter((n) => ids.has(n.anchor?.id))
  const fixed = nodes.filter((n) => !n.hidden && !ids.has(n.id) && !ids.has(n.anchor?.id))
  const pivot = Math.max(
    0,
    moving.findIndex((n) => n.id === referenceId),
  )
  const reference = moving[pivot]
  const original = placedNodes(doc).find((n) => n.id === reference.id)
  const rows = new Map(moving.map((n, i) => [n.id, i]))
  const column = nodes.map((n) =>
    ids.has(n.id) ? { ...n, x: reference.x, left: reference.x - n.w / 2, right: reference.x + n.w / 2 } : n,
  )
  let layout = doc
  const gaps = junctionGaps(portGroups(doc, column), rows, gap, (port) => {
    // An explicit Auto layout can shorten a hand-stretched straight stem.
    // Leave pinned dots and deliberate side offsets alone.
    if (port.preference && !port.preference.anchor && !port.preference.dx) layout = setJunction(layout, port)
  })

  for (const sign of [-1, 1]) {
    // Sweep away from the pivot. If an unselected card blocks a slot,
    // skip it without reversing neighbours or moving the obstacle.
    fixed.sort((a, b) => sign * (a.y - b.y))
    let edge = reference.y + (sign * reference.h) / 2
    for (let i = pivot + sign; moving[i]; i += sign) {
      const n = moving[i]
      n.x = reference.x
      const space = gaps.get(sign === 1 ? i : i + 1) ?? gap
      n.y = edge + sign * (space + n.h / 2)
      for (const other of fixed) {
        if (Math.abs(other.x - n.x) >= (n.w + other.w) / 2) continue
        const extent = (n.h + other.h) / 2
        if (Math.abs(other.y - n.y) < extent) n.y = other.y + sign * (extent + gap)
      }
      edge = n.y + (sign * n.h) / 2
    }
  }
  // Match the stored coordinate system of fixed neighbours. Some diagrams
  // already have part of this gap supplied by the automatic row pass.
  const fixedRows = new Map()
  for (const n of fixed) {
    if (!n.junctionShift || n.kind === 'text') continue
    if (!fixedRows.has(n.block)) fixedRows.set(n.block, new Set())
    fixedRows.get(n.block).add(n.y - n.junctionShift)
  }
  const save = () => {
    let absorbed = 0
    const stored = moving.map((n) => {
      const shift = n.junctionShift ?? 0
      // A prior compact layout can be the sole cause of a row shift.
      // If this slot meets the original row, consume that shift here.
      if (shift && fixedRows.get(n.block)?.has(n.y)) absorbed = shift
      return { ...n, y: n.y - (shift - absorbed) }
    })
    return recordPositions(layout, [...stored, ...attached], ids)
  }
  let next = save()
  // A newly aligned multiline transition above the pivot can expand the
  // column. Compensate in the stored coordinates without freezing the gap.
  const placed = placedNodes(next).find((n) => n.id === reference.id)
  const dy = original.y - placed.y
  if (Math.abs(dy) > 1e-7) {
    for (const n of moving) n.y += dy
    next = save()
  }
  const changed = next.states.some((s, i) => {
    const old = doc.states[i]
    return (
      ids.has(s.id) &&
      (s.x !== old.x || s.y !== old.y || s.frame.w !== old.frame?.w || s.frame.h !== old.frame?.h)
    )
  })
  return changed ? next : layout
}

export function arrangeSelection(doc, ids, action, referenceId) {
  const selected = new Set(ids)
  if (action === 'auto') return layoutColumn(doc, selected, referenceId)
  const [axis, mode] = actions[action]
  const verticalGap = doc.verticalGap ?? defaultVerticalGap
  const cross = axis === x ? { ...y, gap: verticalGap } : x
  const { at, size, gap = verticalGap } = axis
  const nodes = placedNodes(doc).filter((n) => !n.hidden)
  const moving = [],
    fixed = []
  for (const n of nodes) {
    if (n.role === 'note') continue
    if (selected.has(n.id)) moving.push(n)
    else if (!selected.has(n.anchor?.id)) fixed.push(n)
  }
  if (moving.length < (mode === 'space' ? 3 : 2)) return doc
  const reference = mode === 'space' ? undefined : moving.find((n) => n.id === referenceId)
  const bounds = reference ? [reference] : moving
  const low = Math.min(...bounds.map((n) => n[at] - n[size] / 2))
  const high = Math.max(...bounds.map((n) => n[at] + n[size] / 2))
  const originals = moving.map((node) => ({ node, x: node.x, y: node.y }))
  if (mode === 'space') {
    moving.sort((a, b) => a[at] - b[at] || a[cross.at] - b[cross.at])
    const distance = (high - low - moving.reduce((sum, n) => sum + n[size], 0)) / (moving.length - 1)
    // Keep the outer edges fixed when the cards already fit on this axis.
    const spacing = distance > 0 ? distance : gap
    let cursor = low - ((spacing - distance) * (moving.length - 1)) / 2
    for (const n of moving) {
      n[at] = cursor + n[size] / 2
      cursor += n[size] + spacing
    }
  } else {
    moving.sort((a, b) => a[cross.at] - b[cross.at] || a[at] - b[at])
    for (const n of moving) {
      if (n === reference) continue
      n[at] = mode === 'start' ? low + n[size] / 2 : mode === 'end' ? high - n[size] / 2 : (low + high) / 2
    }
    separate(moving, cross, reference)
    if (reference) fixed.push(reference)
  }
  for (const n of moving) {
    if (n === reference) continue
    avoidObstacles(n, fixed, axis, cross)
    fixed.push(n)
  }
  const changed = originals.some(({ node, x, y }) => Math.abs(node.x - x) > 1e-7 || Math.abs(node.y - y) > 1e-7)
  if (!changed) return doc
  const next = recordPositions(doc, nodes, selected)
  if (!reference || doc.transitions.length < 2) return next
  // A new row can create a shared port. Let the automatic junction reserve
  // its space, expanding rows above the reference upwards instead of moving it.
  const placed = placedNodes(next).filter((n) => !n.hidden)
  const shift = placed.find((n) => n.id === reference.id).y - reference.y
  if (Math.abs(shift) < 1e-7) return next
  for (const n of placed) if (n.kind !== 'text') n.y -= shift
  return recordPositions(next, placed)
}
