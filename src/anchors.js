// Pick the state whose rectangle is closest to the placement point. The
// target stays stable after that, even if the user drags the text elsewhere.
export function nearestState(nodes, point) {
  let best,
    distance = Infinity
  for (const n of nodes) {
    if (n.kind === 'text') continue
    const dx = Math.max(0, Math.abs(point.x - n.x) - n.w / 2)
    const dy = Math.max(0, Math.abs(point.y - n.y) - n.h / 2)
    const d = dx * dx + dy * dy
    if (d < distance) {
      distance = d
      best = n
    }
  }
  return best
}

// Outside the state, measure the gap between facing edges. Otherwise use
// the centre line. Thus a caption beneath a card follows its bottom as it
// grows, while one alongside it stays level with the middle of the card.
export function pinAt(box, state) {
  const side = (delta, size) => (Math.abs(delta) > size / 2 ? Math.sign(delta) : 0)
  const ax = side(box.x - state.x, state.w)
  const ay = side(box.y - state.y, state.h)
  return {
    id: state.id,
    ax,
    ay,
    dx: box.x - state.x - (ax * (state.w + box.w)) / 2,
    dy: box.y - state.y - (ay * (state.h + box.h)) / 2,
  }
}

export function pinnedPoint(box, state) {
  const { ax, ay, dx, dy } = box.anchor
  return {
    x: state.x + (ax * (state.w + box.w)) / 2 + dx,
    y: state.y + (ay * (state.h + box.h)) / 2 + dy,
  }
}
