import { test, expect } from '@playwright/test'
import { routeJunctions, sharedPorts } from '../src/junctions.js'
import { anchor } from '../src/outline.js'
import { segmentPatch } from '../src/segments.js'

const point = (x, y) => ({ x, y })
const box = (id, x, y) => ({
  id,
  x,
  y,
  w: 200,
  h: 50,
  left: x - 100,
  right: x + 100,
  top: y - 25,
  bottom: y + 25,
})

// Slot zero faces the source. Slot order is transition priority, independent of position.
function draw(slots, { side = 'bottom', ratio = 0.5, preference, edits = {} } = {}) {
  const source = box('source', 0, 0)
  if (preference) source.junctions = [{ side, ratio, ...preference }]
  const horizontal = side === 'left' || side === 'right'
  const toPort = { bottom: 'top', left: 'right', right: 'left' }[side]
  const targets = slots.map((i) =>
    horizontal ? box('s' + i, side === 'right' ? 340 : -340, i * 150) : box('s' + i, i * 320, 155),
  )
  const nodes = [source, ...targets]
  const edges = slots.map((i, index) => {
    const target = targets[index]
    const edge = {
      id: 'e' + i,
      from: source.id,
      to: target.id,
      fromPort: side,
      fromRatio: ratio,
      toPort,
      labelWidth: 78,
      labelHeight: 24,
      ...edits[i],
    }
    return {
      ...edge,
      startPort: side,
      endPort: toPort,
      start: anchor(source, side, edge.fromRatio),
      end: anchor(target, toPort, edge.toRatio, 3),
    }
  })
  const groups = sharedPorts({ transitions: edges }, nodes)
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const junctions = routeJunctions(groups, byId, edges, nodes, 70)
  return { junctions, edges, wire: (i) => edges.find((e) => e.id === 'e' + i) }
}

test('The nearest turns split a shared run in geometric order without reordering priorities', () => {
  for (const sign of [1, -1]) {
    const slots = [2 * sign, 0, 3 * sign, sign]
    const { junctions, edges, wire } = draw(slots)
    const turn = (i) => point(i === 0 ? 0 : i * sign * 320, 60)
    expect(edges.map((e) => e.id)).toEqual(slots.map((i) => 'e' + i))
    expect(junctions).toHaveLength(3)
    expect(new Set(junctions.map((j) => j.key)).size).toBe(3)
    expect(junctions[0].end).toEqual(turn(0))
    for (const i of [1, 2]) {
      const tap = junctions.find((j) => j.x === turn(i).x)
      expect(tap).toMatchObject({
        from: 'source',
        side: 'bottom',
        ratio: 0.5,
        start: turn(i - 1),
        end: turn(i),
      })
      expect(new Set(tap.edgeIds)).toEqual(new Set(slots.filter((s) => sign * s >= i).map((s) => 'e' + s)))
    }
    for (const i of [0, 1, 2, 3]) {
      const line = wire(i * sign)
      const x = turn(i).x
      expect(line.points).toEqual([turn(Math.min(i, 2)), ...(i === 3 ? [turn(i)] : []), point(x, 127)])
      expect(line.mid).toEqual(point(x, 93.5))
    }
  }
})

test('Horizontal ports share runs above and below the source independently', () => {
  for (const side of ['left', 'right']) {
    const { junctions, wire } = draw([-1, 2, 0, -2, 1], { side })
    const x = side === 'right' ? 170 : -170
    expect(junctions).toHaveLength(3)
    for (const sign of [1, -1]) {
      const end = point(x, 150 * sign)
      const tap = junctions.find((j) => j.y === end.y)
      expect(tap).toMatchObject({ side, start: point(x, 0), end })
      expect(new Set(tap.edgeIds)).toEqual(new Set(['e' + sign, 'e' + 2 * sign]))
      expect(wire(sign).points).toEqual([end, wire(sign).end])
      expect(wire(2 * sign).points).toEqual([end, point(x, 300 * sign), wire(2 * sign).end])
    }
  }
})

test('The split follows the actual landing port and manually adjusted stem', () => {
  const { junctions, wire } = draw([0, 1, 2], {
    ratio: 0.35,
    preference: { dx: 30, dy: 40 },
    edits: { 1: { style: 'polyline', toRatio: 0.65 } },
  })
  expect(junctions[1]).toMatchObject({
    from: 'source',
    side: 'bottom',
    ratio: 0.35,
    start: point(0, 65),
    end: point(350, 65),
  })
  expect(wire(1).points).toEqual([point(350, 65), point(350, 127)])
  expect(wire(2).points[0]).toEqual(point(350, 65))
})

test('Distinct ports and disabled junctions never share a run', () => {
  const split = draw([0, 1, 2], { edits: { 2: { fromRatio: 0.75 } } })
  expect(split.junctions).toHaveLength(1)
  expect(split.junctions[0].edgeIds).toEqual(['e0', 'e1'])
  expect(split.wire(2).junctionKey).toBeUndefined()
  expect(draw([0, 1, 2], { preference: { disabled: true } }).junctions).toHaveLength(0)
})

test('Dragging a shortened vertical leg preserves the drag distance after routing again', () => {
  const slots = [0, 1, 2]
  const initial = draw(slots)
  const leg = initial.wire(1)
  expect(leg.segments).toHaveLength(1)
  const patch = segmentPatch(leg, 0, 20, 0, 1)
  const edited = draw(slots, { edits: { 1: patch } })
  const line = edited.wire(1)
  expect(line.segments.some((s) => s.axis === 'v' && Math.abs(s.x - 340) < 1e-6)).toBe(true)
  expect(line.points.at(-1)).toEqual(leg.end)
  expect(edited.wire(0).points).toEqual(initial.wire(0).points)
  expect(edited.wire(2).end).toEqual(initial.wire(2).end)
})

test('A small lateral offset over the first card does not create overlapping dots', () => {
  const { junctions, wire } = draw([0, 1, 2], { preference: { dx: -8, dy: 35 } })
  expect(junctions.map((j) => j.x)).toEqual([-8, 320])
  expect(wire(0).points[1].x).toBe(-8)
  expect(wire(0).points.at(-1)).toEqual(point(0, 127))
  expect(wire(2).points[0]).toEqual(point(320, 60))
})
