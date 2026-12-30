import assert from 'node:assert/strict'
import test from 'node:test'
import { describeSegments, segmentAlignment, segmentReferences } from '../src/segments.js'

function wire(id, x, top, bottom) {
  const points = [
    { x, y: top },
    { x, y: bottom },
  ]
  return { id, points, segments: describeSegments(points), handles: [] }
}

const moving = wire('moving', 50, 100, 180)
const align = (graph, x, zoom = 1) => {
  const refs = segmentReferences({ nodes: [], edges: [], junctions: [], ...graph }, moving, 0)
  return segmentAlignment(moving, 0, x - moving.points[0].x, 0, zoom, refs)
}

test('A long gap does not prevent a snap. Equal offsets select the closest run in either direction', () => {
  const edges = [wire('far', 80, 900, 980), wire('near', 80, -260, -200)]
  const { snap } = align({ edges }, 83, 2)
  assert.deepEqual(snap, { reference: 'near', value: 80, from: -200, to: 100 })
  assert.equal(align({ edges }, 85, 2).guides[0].lines[0].active, false)
  assert.equal(align({ edges }, 88, 2).guides, undefined)
  assert.equal(align({ edges }, 58, 1).snap, undefined)
})

test('Ignore the dragged route, curves, diagonals and overlapping wires even with a farther match', () => {
  const diagonal = wire('diagonal', 80, 200, 260)
  diagonal.points[1].x += 10
  const edges = [
    wire('moving', 80, 210, 220),
    { ...wire('curve', 81, 230, 280), handles: [{}, {}] },
    diagonal,
    wire('overlap', 82, 145, 235),
    wire('behind', 82, 300, 380),
  ]
  assert.equal(align({ edges }, 80).guides, undefined)
})

test('A junction, shared stem or box center can supply a reference. A port on this wire still wins', () => {
  const dot = {
    key: 'fork',
    edgeIds: ['a', 'b'],
    x: 90,
    y: 230,
    points: [
      { x: 40, y: 230 },
      { x: 90, y: 230 },
    ],
  }
  assert.equal(align({ junctions: [dot] }, 87).snap.reference, 'fork')
  assert.equal(align({ junctions: [{ ...dot, edgeIds: ['moving'] }] }, 87).snap, undefined)
  const stem = {
    ...dot,
    points: [
      { x: 90, y: 192 },
      { x: 90, y: 230 },
    ],
  }
  assert.equal(align({ junctions: [stem] }, 87).snap.to, 192)
  const nodes = [{ id: 'box', x: 90, top: 240, bottom: 300 }]
  assert.equal(align({ nodes }, 87).snap.reference, 'box')
  const edge = { ...moving, start: moving.points[0], startPort: 'bottom' }
  const refs = segmentReferences({ edges: [wire('other', 54, 200, 240)], nodes: [], junctions: [] }, edge, 0)
  assert.equal(segmentAlignment(edge, 0, 4, 0, 1, refs).snap.port, 'from')
})
