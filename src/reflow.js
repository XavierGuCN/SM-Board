import { defaultVerticalGap } from './model.js'
import { pinAt, pinnedPoint } from './anchors.js'

// A horizontal strip of empty space between state rectangles separates two
// blocks. Work from the last manual layout so toggling signals cannot change
// membership or introduce cumulative shifts. Annotations never define a row.
function blocksOf(refs) {
  const blocks = []
  for (const ref of [...refs].sort((a, b) => a.top - b.top)) {
    let block = blocks.at(-1)
    if (!block || ref.top >= block.bottom) {
      block = { top: ref.top, bottom: ref.bottom, members: [] }
      blocks.push(block)
    }
    block.bottom = Math.max(block.bottom, ref.bottom)
    block.members.push(ref)
  }
  return blocks
}

export function positioned(nodes, verticalGap = defaultVerticalGap) {
  const refs = nodes
    .filter((n) => n.kind !== 'text')
    .map((n) => {
      const { w, h } = n.frame ?? n
      return {
        n,
        x: n.x,
        y: n.y,
        w,
        h,
        left: n.x - w / 2,
        right: n.x + w / 2,
        top: n.y - h / 2,
        bottom: n.y + h / 2,
      }
    })

  let shift = 0
  for (const [index, block] of blocksOf(refs).entries()) {
    // Gaps within a column also matter when a very tall card in a different
    // column spans several shorter ones. Resolve only these local stacks.
    const above = []
    let bottom = -Infinity
    for (const a of block.members.sort((a, b) => a.y - b.y)) {
      let top = -Infinity
      const front = []
      for (const b of above) {
        if (b.right <= a.left || a.right <= b.left) continue
        const gap = a.top - b.bottom
        if (gap < 0 && Math.abs(a.x - b.x) * (a.h + b.h) > (a.y - b.y) * (a.w + b.w)) continue
        if (front.some((p) => p.left < b.right && p.right > b.left)) {
          top = Math.max(top, b.n.bottom)
          continue
        }
        front.push(b)
        top = Math.max(top, b.n.bottom + (gap < 0 ? verticalGap : gap))
      }
      if (!Number.isFinite(top)) top = a.top + shift
      a.n.block = index
      a.n.top = top
      a.n.y = top + a.n.h / 2
      a.n.bottom = top + a.n.h
      bottom = Math.max(bottom, a.n.bottom)
      above.unshift(a)
    }
    // The same displacement is applied across the entire next block, even
    // where the column above is empty. Only the lowest edge can push it.
    shift = bottom - block.bottom
  }

  // Now separate any cards sharing a vertical span. For adjacent columns
  // preserve the original horizontal gutter, including when names get wider.
  const leftOf = []
  for (const a of [...refs].sort((a, b) => a.x - b.x)) {
    let left = -Infinity
    const front = []
    for (const b of leftOf) {
      if (b.n.bottom <= a.n.top || a.n.bottom <= b.n.top) continue
      if (front.some((p) => p.n.top < b.n.bottom && p.n.bottom > b.n.top)) {
        left = Math.max(left, b.n.right)
        continue
      }
      front.push(b)
      const gap = a.left - b.right
      left = Math.max(left, b.n.right + (gap < 0 ? 90 : gap))
    }
    if (!Number.isFinite(left)) left = a.x - a.n.w / 2
    a.n.left = left
    a.n.x = left + a.n.w / 2
    a.n.right = left + a.n.w
    leftOf.unshift(a)
  }
  return nodes
}

// Preserve the same block membership when measuring dividers and applying a gap.
export function stateBlocks(nodes) {
  const blocks = []
  for (const n of nodes) {
    if (n.kind === 'text') continue
    const block = (blocks[n.block] ??= { top: n.top, bottom: n.bottom, members: [] })
    block.top = Math.min(block.top, n.top)
    block.bottom = Math.max(block.bottom, n.bottom)
    block.members.push(n)
  }
  return blocks
}

// During a drag preview use the prospective block boundaries. On release
// recordPositions makes that geometry the next manual layout.
export function dividersOf(nodes, moving) {
  const blocks = moving ? blocksOf(nodes.filter((n) => n.kind !== 'text')) : stateBlocks(nodes)
  return blocks.slice(1).map((block, i) => (blocks[i].bottom + block.top) / 2)
}

// Record manual positions without baking extra space for a tall condition
// into future layouts. Keep a particular gap as drawn when its two rows
// were moved apart by hand. Moving both together leaves it automatic.
function conditionGaps(nodes) {
  const gaps = []
  const ordered = nodes
    .filter((n) => n.conditionShift !== undefined)
    .sort((a, b) => a.displayY - a.h / 2 - (b.displayY - b.h / 2))
  let previous
  for (const node of ordered) {
    const extra = node.conditionShift - (previous?.conditionShift ?? 0)
    if (extra > 0 && previous) {
      const delta = node.y - node.displayY - (previous.y - previous.displayY)
      if (Math.abs(delta) < 1e-7) gaps.push({ at: node.y - node.h / 2, extra })
    }
    previous = node
  }
  return gaps
}

// Rebase after an explicit placement so future toggles use the newly drawn
// gaps. Never store temporary edge paths, measured text or signal rows.
export function recordPositions(doc, nodes, moved) {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const save = (s) => {
    const box = byId.get(s.id)
    if (!box) return s
    return { ...s, x: box.x, y: box.y, frame: { w: box.w, h: box.h } }
  }
  const movingStates = !moved || doc.states.some((s) => moved.has(s.id))
  const gaps = movingStates ? conditionGaps(nodes) : []
  const saveState = (s) => {
    const state = save(s)
    if (!gaps.length) return state
    // Newly added states also use visible coordinates, even though they
    // did not exist when we measured the preceding rows.
    const top = state.y - (byId.get(s.id)?.h ?? 0) / 2
    const extra = gaps.reduce((sum, gap) => sum + (top >= gap.at ? gap.extra : 0), 0)
    return extra ? { ...state, y: state.y - extra } : state
  }
  const texts = (doc.texts || []).map((t) => {
    if (!movingStates && !moved.has(t.id)) return t
    const state = byId.get(t.anchor?.id)
    const box = byId.get(t.id)
    if (!state || !box) return save(t)
    // Only an explicitly positioned condition gets a new relative offset.
    // Unselected annotations follow their state with their existing pin.
    if (moved?.has(t.id)) return { ...save(t), anchor: pinAt(box, state) }
    return { ...save(t), ...pinnedPoint(box, state) }
  })
  return { ...doc, states: movingStates ? doc.states.map(saveState) : doc.states, texts }
}
