import assert from 'node:assert/strict'
import test from 'node:test'
import { fitFramesToWires, groupFrames, reserveConditionSpace } from '../src/groupLayout.js'

const states = [
  { id: 'a', left: 0, right: 200, top: 0, bottom: 50 },
  { id: 'b', left: 0, right: 200, top: 130, bottom: 180 },
]
const wire = (...points) => ({
  from: 'a',
  to: 'out',
  handles: [],
  points: points.map(([x, y]) => ({ x, y })),
})
const above = (y) => wire([100, 0], [100, y], [400, y])

test('Side returns keep the frame gutter without charging it for the outside label', () => {
  const groups = states.map(({ id }) => ({ ids: [id] }))
  function gutter(route) {
    const nodes = states.map((s) => ({ ...s, x: 100, y: s.top + 25 }))
    const transitions = [{ id: 'back', from: 'b', to: 'a', ...route }]
    reserveConditionSpace({ groups, transitions }, nodes, [], () => ({
      lines: ['a', 'b', 'c'],
      labelHeight: 60,
      labelWidth: 120,
    }))
    const [upper, lower] = groupFrames(groups, new Map(nodes.map((n) => [n.id, n])))
    return lower.top - upper.bottom
  }
  assert.equal(gutter({ fromPort: 'left', toPort: 'left' }), 24)
  assert.equal(gutter({ route: 'right', fromPort: 'auto' }), 24)
  assert.equal(gutter({ route: 'right', fromPort: 'top', toPort: 'bottom' }), 100)
  assert.equal(gutter({ route: 'left', style: 'straight' }), 100)
})

function frame(edges, junctions = [], others = []) {
  const nodes = states.concat(others)
  const frames = groupFrames([{ ids: ['a', 'b'] }], new Map(nodes.map((n) => [n.id, n])))
  fitFramesToWires(frames, nodes, edges, junctions)
  return frames[0]
}

test('Clearing a return also clears a second parallel wire at the new border, in either order', () => {
  const edges = [above(-40), above(-82), above(-180)]
  const result = frame(edges)
  assert.equal(result.top, -82 - 42)
  assert.equal(result.bottom, 198)
  assert.equal(result.y - result.h / 2, result.top)
  assert.deepEqual(frame(edges.reverse()), result)
})

test('A shared run trimmed from the individual legs still clears the group title', () => {
  const dot = { to: 'out', peers: new Set(['a', 'other']), points: above(-42).points.slice(1) }
  assert.equal(frame([wire([100, 0], [100, -42])], [dot]).top, -84)
})

test('Only the edges alongside a wire grow, respecting an adjacent state', () => {
  const outside = { id: 'out', left: 251, right: 451, top: 0, bottom: 50 }
  const path = wire([200, 25], [218, 25], [218, 198], [-18, 198], [-18, 155], [0, 155])
  const result = frame([path], [], [outside])
  assert.equal(result.right, outside.left - 24)
  assert.equal(result.left, -36)
  assert.equal(result.bottom, 216)
  assert.equal(result.top, -42)
  assert.equal(result.x + result.w / 2, result.right)
})

test('Clear outside runs, unrelated wires, curves and perpendicular arrivals leave the frame alone', () => {
  const edges = [
    above(-60),
    { ...above(-42), from: 'external' },
    {
      ...above(-42),
      handles: [
        { x: 100, y: -42 },
        { x: 400, y: -42 },
      ],
    },
    wire([100, 0], [100, -100]),
    wire([250, -42], [400, -42]),
  ]
  assert.deepEqual(frame(edges), frame([]))
})
