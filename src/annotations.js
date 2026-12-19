import { uid } from './model.js'
import { nearestState, pinAt } from './anchors.js'
import { placedNodes } from './geometry.js'

// Set both the absolute fallback and relative position in the same edit.
// No state positions or frames change when editing a text box.
function updatePosition(doc, box, target) {
  const texts = doc.texts.map((t) =>
    t.id === box.id
      ? {
          ...t,
          x: box.x,
          y: box.y,
          frame: { w: box.w, h: box.h },
          anchor: target ? pinAt(box, target) : null,
        }
      : t,
  )
  return { ...doc, texts }
}

export function setTextAnchor(doc, id, targetId) {
  const nodes = placedNodes(doc)
  const box = nodes.find((n) => n.id === id)
  const target = targetId === undefined ? nearestState(nodes, box) : nodes.find((n) => n.id === targetId)
  return updatePosition(doc, box, target)
}

export function moveText(doc, id, point, nodes) {
  const box = nodes.find((n) => n.id === id)
  return updatePosition(
    doc,
    { ...box, ...point },
    nodes.find((n) => n.id === box.anchor?.id),
  )
}

// Preserve visible coordinates if an anchor is removed. External remarks
// become ordinary text when the state that owns their content disappears.
export function releaseDeleted(doc, deleting) {
  const nodes = new Map(placedNodes(doc).map((n) => [n.id, n]))
  return doc.texts.map((t) => {
    const result = { ...t }
    if (t.sourceIds !== undefined) result.sourceIds = t.sourceIds.filter((id) => !deleting.has(id))
    if (deleting.has(t.noteFor)) delete result.noteFor
    if (deleting.has(t.anchor?.id)) {
      const { x, y } = nodes.get(t.id)
      Object.assign(result, { x, y, anchor: null })
    }
    return result
  })
}

// A state remark is one piece of text edited from either inspector.
export function editRemark(doc, id, text) {
  return {
    ...doc,
    states: doc.states.map((s) => (s.id === id ? { ...s, note: text } : s)),
    texts: doc.texts.map((t) => (t.noteFor === id ? { ...t, text } : t)),
  }
}

function remarkPosition(box, state, nodes) {
  const dx = (state.w + box.w) / 2 + 22
  const dy = (state.h + box.h) / 2 + 18
  const candidates = [
    [dx, 0],
    [-dx, 0],
    [dx, -dy],
    [-dx, -dy],
    [dx, dy],
    [-dx, dy],
    [0, dy],
    [0, -dy],
  ]
  for (const [x, y] of candidates) {
    const pos = { x: state.x + x, y: state.y + y }
    if (
      !nodes.some(
        (n) =>
          n !== box &&
          !n.hidden &&
          Math.abs(n.x - pos.x) < (n.w + box.w) / 2 + 8 &&
          Math.abs(n.y - pos.y) < (n.h + box.h) / 2 + 8,
      )
    )
      return pos
  }
  return { x: Math.max(...nodes.map((n) => n.right)) + 22 + box.w / 2, y: state.y }
}

export function setRemarkMode(doc, id, mode) {
  const previous = doc.texts.find((t) => t.noteFor === id)
  if (mode === 'hover') return { ...doc, texts: doc.texts.filter((t) => t !== previous) }
  if (previous) return setTextAnchor(doc, previous.id, mode === 'free' ? null : id)
  const owner = doc.states.find((s) => s.id === id)
  const text = {
    id: uid(),
    role: 'note',
    noteFor: id,
    text: owner.note,
    ...(owner.rich?.note && { rich: { text: owner.rich.note } }),
    x: owner.x,
    y: owner.y,
    width: 174,
    fontSize: 14,
    border: 'solid',
  }
  const next = { ...doc, texts: [...doc.texts, text] }
  const nodes = placedNodes(next)
  const box = nodes.find((n) => n.id === text.id)
  const state = nodes.find((n) => n.id === id)
  const pos = remarkPosition(box, state, nodes)
  return updatePosition(next, { ...box, ...pos }, mode === 'anchored' ? state : null)
}
