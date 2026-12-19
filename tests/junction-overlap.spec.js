import { test, expect } from '@playwright/test'
import { resolveJunction } from '../src/junctions.js'
import { describeStem } from '../src/branchPaths.js'

const point = (x, y) => ({ x, y })

// Specify every path from the common port outwards. The same geometry
// must work for incoming and outgoing transitions on any side.
function draw(incoming, side, paths) {
  const d = ['top', 'left'].includes(side) ? 1 : -1
  const transform = ({ x, y }) => (['top', 'bottom'].includes(side) ? point(y, d * x) : point(d * x, y))
  const ordered = (list) => (incoming ? list.slice().reverse() : list).map(transform)
  const origin = point(0, 0)
  const offset = transform(point(-300, 0))
  const edges = paths.map((path, i) => ({ id: i, points: ordered([origin, ...path]) }))
  const root = {
    side,
    incoming,
    key: 'root',
    x: 0,
    y: 0,
    dx: offset.x,
    dy: offset.y,
    edgeIds: edges.map((e) => e.id),
    ...describeStem(ordered([point(300, 0), origin])),
  }
  const dots = resolveJunction(root, edges)
  return { edges, dots, ordered }
}

test('A moved leg joins at the true turn on all four sides, for both forks and merges', () => {
  for (const incoming of [false, true]) {
    for (const side of ['left', 'right', 'top', 'bottom']) {
      const corner = point(0, 0),
        turn = point(210, 0)
      const { edges, dots, ordered } = draw(incoming, side, [
        [turn, point(210, 130), point(70, 130)],
        [point(0, -90), point(80, -90)],
      ])
      expect(dots).toHaveLength(1)
      expect(dots[0].points).toEqual(ordered([point(300, 0), turn]))
      expect(edges[0].points).toEqual(ordered([turn, point(210, 130), point(70, 130)]))
      expect(edges[1].points).toEqual(ordered([turn, corner, point(0, -90), point(80, -90)]))
    }
  }
})

test('When two legs remain, keep the earlier T and put each wire on only its own shared segments', () => {
  const { dots, edges, ordered } = draw(true, 'left', [
    [point(110, 0), point(110, -40)],
    [point(0, -95), point(-60, -95)],
    [point(200, 0), point(200, 80)],
    [point(-80, 0), point(-80, 120)],
  ])
  expect(dots.map((d) => d.x)).toEqual([200, 110, 0])
  expect(dots.map((d) => d.edgeIds)).toEqual([
    [0, 1, 2, 3],
    [0, 1, 3],
    [1, 3],
  ])
  expect(dots.map((d) => d.points)).toEqual([
    [point(200, 0), point(300, 0)],
    [point(110, 0), point(200, 0)],
    [point(0, 0), point(110, 0)],
  ])
  expect(edges[0].points).toEqual(ordered([point(110, 0), point(110, -40)]))
  expect(edges[3].points).toEqual(ordered([point(0, 0), point(-80, 0), point(-80, 120)]))
})

test('A later crossing never moves the junction when the adjacent segment does not retrace the stem', () => {
  const { dots, edges, ordered } = draw(true, 'left', [
    [point(0, 80), point(195, 80), point(195, -80)],
    [point(-60, 0), point(-60, 100)],
  ])
  expect(dots).toHaveLength(1)
  expect(dots[0].x).toBe(0)
  expect(edges[0].points).toEqual(ordered([point(0, 0), point(0, 80), point(195, 80), point(195, -80)]))
})

test('A return along a bent stem shares only its last straight run, keeping the original elbow', () => {
  const end = point(0, 0)
  const elbow = point(18, 0)
  const root = {
    side: 'left',
    incoming: true,
    key: 'merge',
    x: 0,
    y: 0,
    dx: -303,
    dy: -70,
    edgeIds: [1, 2],
    ...describeStem([end, elbow, point(18, 70), point(300, 70)]),
  }
  const edges = [
    { id: 1, points: [point(90, 130), point(90, 0), end] },
    { id: 2, points: [point(0, -120), end] },
  ]
  const [dot] = resolveJunction(root, edges)
  expect(dot.points).toEqual([elbow, point(18, 70), point(300, 70)])
  expect(edges[0].points).toEqual([point(90, 130), point(90, 0), elbow])
  expect(edges[1].points).toEqual([point(0, -120), end, elbow])
})
