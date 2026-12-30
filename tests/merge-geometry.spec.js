import { test, expect } from '@playwright/test'
import { reserveJunctionSpace, routeJunctions, setJunction, sharedPorts } from '../src/junctions.js'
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
function wire(a, b, startPort, endPort, options = {}) {
  return {
    id: a.id + '-' + b.id,
    from: a.id,
    to: b.id,
    fromPort: startPort,
    toPort: endPort,
    startPort,
    endPort,
    start: anchor(a, startPort, options.fromRatio),
    end: anchor(b, endPort, options.toRatio, 3),
    labelWidth: 78,
    labelHeight: 24,
    ...options,
  }
}
function draw(nodes, edges) {
  const groups = sharedPorts({ transitions: edges }, nodes, (edge) => edge)
  return routeJunctions(groups, new Map(nodes.map((n) => [n.id, n])), edges, nodes, 70)
}

test('A side merge follows the actual entry port and keeps each label on its source run', () => {
  for (const sign of [-1, 1]) {
    const side = sign === 1 ? 'right' : 'left'
    const exit = sign === 1 ? 'left' : 'right'
    const target = box('t', 0, 0)
    const x = sign * 440
    const a = box('a', x, -10)
    const b = box('b', x, 140)
    const c = box('c', x, 290)
    const near = wire(a, target, exit, side, { toRatio: 0.3 })
    const middle = wire(b, target, exit, side, { toRatio: 0.3, style: 'polyline' })
    const far = wire(c, target, exit, side, { toPort: 'auto', end: near.end })
    const dots = draw([target, a, b, c], [far, near, middle])
    expect(dots).toHaveLength(2)
    const root = dots.find((j) => !j.rootKey)
    const tap = dots.find((j) => j.rootKey === root.key)
    expect(root).toMatchObject({ incoming: true, to: target.id, side, ratio: 0.3, y: -10 })
    expect(root.points).toEqual([point(root.x, root.y), near.end])
    expect(tap.points).toEqual([point(root.x, b.y), point(root.x, root.y)])
    expect(new Set(tap.edgeIds)).toEqual(new Set([middle.id, far.id]))
    for (const edge of [near, middle, far]) {
      expect(edge.mergeKey).toBe(root.key)
      expect(edge.points[0]).toEqual(edge.start)
      expect(edge.mid.y).toBe(edge.start.y)
      expect(sign * edge.mid.x).toBeGreaterThan(sign * root.x)
      expect(sign * edge.mid.x).toBeLessThan(sign * edge.start.x)
    }
    expect(far.points).toEqual([far.start, point(root.x, c.y), point(tap.x, tap.y)])
  }
})

test('Only distinct connectable sources with compatible paths to the same port merge', () => {
  const target = box('t', 0, 0)
  const options = [
    {},
    { style: 'polyline' },
    { toRatio: 0.75 },
    { toPort: 'left' },
    { style: 'straight' },
    { style: 'curve' },
    { style: 'polyline', bends: [point(12, 20)] },
  ]
  const sources = options.map((_, i) => box('s' + i, i * 320, 155))
  const note = { ...box('g', -320, 155), kind: 'text', role: 'note' }
  const edges = sources.map((n, i) => wire(n, target, 'top', options[i].toPort ?? 'bottom', options[i]))
  edges.push(wire(target, target, 'top', 'bottom'), wire(note, target, 'top', 'bottom'))
  const nodes = [target, ...sources, note]
  const dots = draw(nodes, edges)
  expect(dots).toHaveLength(1)
  expect(dots[0].edgeIds).toEqual(['s0-t', 's1-t'])
  for (const edge of edges.slice(2)) expect(edge.mergeKey).toBeUndefined()
  const first = wire(sources[0], target, 'top', 'bottom')
  expect(draw(nodes, [first, { ...first, id: 'parallel' }, ...edges.slice(2)])).toEqual([])
})

test('Global arrivals share a dashed tap and one final arrow with a state at the same explicit port', () => {
  const t = box('t', 0, 0)
  const s = box('s', 0, 155)
  const boxes = [320, 640].map((x) => ({ ...box('g' + x, x, 155), kind: 'text', role: 'global' }))
  const edges = [
    wire(s, t, 'top', 'bottom'),
    ...boxes.map((b) => wire(b, t, 'top', 'bottom', { global: true })),
  ]
  const [merge, tap] = draw([s, t, ...boxes], edges)
  expect(merge).toMatchObject({ incoming: true, global: false, edgeIds: ['s-t', 'g320-t', 'g640-t'] })
  expect(tap).toMatchObject({ rootKey: merge.key, global: true, edgeIds: ['g320-t', 'g640-t'] })
  for (const e of edges) expect(e.mergeKey).toBe(merge.key)
})

test('A global merge fits a narrow gap without moving the anchored condition', () => {
  const t = box('t', 0, 0)
  const boxes = [0, 320].map((x) => ({ ...box('g' + x, x, -78), kind: 'text', role: 'global' }))
  const edges = boxes.map((b) => wire(b, t, 'bottom', 'top', { global: true }))
  const [merge] = draw([t, ...boxes], edges)
  expect(merge.y).toBe(-39)
  expect(merge.global).toBe(true)
  expect(edges[0].points).toEqual([point(0, -53), point(0, -39)])
  expect(boxes[0].y).toBe(-78)
})

test('A wire keeps room for its own label between a fork and a merge on either axis', () => {
  for (const axis of ['x', 'y']) {
    const horizontal = axis === 'x'
    const [exit, entry] = horizontal ? ['right', 'left'] : ['bottom', 'top']
    const a = box('a', 0, 0)
    const b = horizontal ? box('b', 0, 155) : box('b', 340, 0)
    // A 140px gap would leave coincident dots if both stems took half.
    const c = horizontal ? box('c', 340, 0) : box('c', 0, 190)
    const d = horizontal ? box('d', 340, -155) : box('d', -340, 190)
    const ac = wire(a, c, exit, entry, { labelWidth: 48 })
    const ad = wire(a, d, exit, entry)
    const bc = wire(b, c, exit, entry)
    const dots = draw([a, b, c, d], [bc, ac, ad])
    expect(dots).toHaveLength(2)
    const fork = dots.find((j) => !j.incoming)
    const merge = dots.find((j) => j.incoming)
    expect(ac.junctionKey).toBe(fork.key)
    expect(ac.mergeKey).toBe(merge.key)
    expect(ac.points[0]).toEqual(fork.points.at(-1))
    expect(ac.points.at(-1)).toEqual(merge.points[0])
    const half = (horizontal ? ac.labelWidth : ac.labelHeight) / 2
    expect(ac.mid[axis] - half).toBeGreaterThan(fork[axis])
    expect(ac.mid[axis] + half).toBeLessThan(merge[axis])
    expect(ad.points.at(-1)).toEqual(ad.end)
    expect(bc.points[0]).toEqual(bc.start)
  }
})

test('Disabling and resetting an incoming junction preserves a fork on the same port', () => {
  const t = box('t', 0, 0)
  const a = box('a', 0, 155)
  const b = box('b', 320, 155)
  const doc = {
    states: [t, a, b],
    transitions: [a, b].flatMap((s) => [wire(s, t, 'top', 'bottom'), wire(t, s, 'bottom', 'top')]),
  }
  const groups = sharedPorts(doc, doc.states)
  const merge = groups.find((j) => j.incoming)
  const fork = groups.find((j) => !j.incoming)
  expect(merge.key).not.toBe(fork.key)
  // The layout pass reserves two lanes before measuring attachment points.
  t.block = 0
  a.block = b.block = 1
  reserveJunctionSpace(doc.states, groups, 70)
  expect(a.top - t.bottom).toBe(140)
  const routed = [a, b].flatMap((s) => [wire(s, t, 'top', 'bottom'), wire(t, s, 'bottom', 'top')])
  const dots = draw(doc.states, routed)
  const incoming = dots.find((dot) => dot.incoming)
  const outgoing = dots.find((dot) => !dot.incoming)
  expect(incoming.x).not.toBe(outgoing.x)
  expect(incoming.y).not.toBe(outgoing.y)
  for (const [forward, reverse] of [
    [0, 1],
    [2, 3],
  ]) {
    expect(routed[forward].mid.x).not.toBe(routed[reverse].mid.x)
  }
  const moved = setJunction(doc, fork, { dx: 12, dy: 44 })
  const disabled = setJunction(moved, merge, { disabled: true })
  const next = sharedPorts(disabled, disabled.states)
  expect(next.find((j) => j.incoming).disabled).toBe(true)
  expect(next.find((j) => !j.incoming).preference).toMatchObject({ dx: 12, dy: 44 })
  expect(setJunction(disabled, merge, null)).toEqual(moved)
})

test('Dragging a shortened incoming leg keeps its original source and moves only that leg', () => {
  const target = box('t', 0, 0)
  const sources = [0, 320, 640].map((x) => box('s' + x, x, 155))
  function route(patch) {
    const edges = sources.map((s, i) => wire(s, target, 'top', 'bottom', i === 1 ? patch : {}))
    draw([target, ...sources], edges)
    return edges
  }
  const before = route()
  const after = route(segmentPatch(before[1], 0, 20, 0, 1))
  expect(after[1].points[0]).toEqual(before[1].start)
  expect(after[1].segments.some((s) => s.axis === 'v' && Math.abs(s.x - 340) < 1e-6)).toBe(true)
  expect(after[0].points).toEqual(before[0].points)
  expect(after[2].points[0]).toEqual(before[2].start)
})

test('A vertical stack can return along the same side without wrapping around the column', () => {
  const target = box('t', 0, 0)
  const sources = [120, 240, 360].map((y) => box('s' + y, 0, y))
  const edges = sources.map((s) => wire(s, target, 'top', 'left', { fromPort: 'auto' }))
  const dots = draw([target, ...sources], edges)
  expect(dots).toHaveLength(2)
  expect(dots.map((dot) => dot.y)).toEqual([120, 240])
  for (const [i, edge] of edges.entries()) {
    expect(edge.startPort).toBe('left')
    expect(edge.mid.y).toBe(sources[i].y)
    expect(edge.mid.x + edge.labelWidth / 2).toBeLessThan(sources[i].left)
    expect(edge.mid.x - edge.labelWidth / 2).toBeGreaterThan(dots[0].x)
  }
})

test('Outside forks and merges use the same lane in any creation order on each side', () => {
  for (const side of ['left', 'right', 'top', 'bottom']) {
    const vertical = side === 'left' || side === 'right'
    const axis = vertical ? 'y' : 'x'
    const normal = vertical ? 'x' : 'y'
    const [owner, ...peers] = [0, 340, 680, 1020].map((v) => box('s' + v, vertical ? 0 : v, vertical ? v : 0))
    for (const incoming of [true, false]) {
      function route(order) {
        const edges = order.map((p) =>
          wire(incoming ? p : owner, incoming ? owner : p, side, side, {
            labelWidth: p === peers[1] ? 174 : 80,
            labelHeight: p === peers[1] ? 70 : 25,
          }),
        )
        const dots = draw([owner, ...peers], edges)
        expect(dots.map((d) => d[axis])).toEqual([340, 680])
        const lane = dots[0][normal]
        expect(dots[1][normal]).toBe(lane)
        expect(Math.abs(lane - owner[side])).toBe(vertical ? 214 : 110)
        expect(dots[0].points).toHaveLength(3)
        for (const [i, e] of edges.entries()) {
          expect(e.mid[axis]).toBe(order[i][axis])
          expect(e.points.length).toBe(order[i] === peers.at(-1) ? 3 : 2)
        }
        return [...dots.map((d) => d.path), ...edges.map((e) => e.path).sort()]
      }
      expect(route(peers)).toEqual(route([peers[2], peers[0], peers[1]]))
    }
  }
})

test('A middle owner is a T, with one run clearing the obstacle on both sides', () => {
  const owner = box('owner', 0, 0)
  const peers = [-600, -300, 300, 600].map((y) => box('s' + y, 0, y))
  const obstacle = box('obstacle', -250, -150)
  const edges = peers.map((p) => wire(p, owner, 'left', 'left'))
  const dots = draw([owner, obstacle, ...peers], edges)
  expect(dots.map((d) => d.y)).toEqual([0, -300, 300])
  expect(dots[0].trunkAtOwner).toBe(true)
  for (const d of dots) expect(d.x).toBe(obstacle.left - 20)
})

test('A moved middle segment sets the trunk lane on either axis regardless of edge order', () => {
  for (const side of ['left', 'right', 'top', 'bottom']) {
    const vertical = side === 'left' || side === 'right'
    const sign = side === 'left' || side === 'top' ? -1 : 1
    const normal = vertical ? 'x' : 'y'
    const [owner, near, far] = [0, 340, 680].map((v) => box('s' + v, vertical ? 0 : v, vertical ? v : 0))
    for (const incoming of [true, false]) {
      const connect = (p, options) => wire(incoming ? p : owner, incoming ? owner : p, side, side, options)
      const tracks = { first: vertical ? 'h' : 'v', offsets: [sign * 250] }
      for (const reverse of [false, true]) {
        const moved = connect(near, { style: 'polyline', tracks })
        const other = connect(far)
        const [root] = draw([owner, near, far], reverse ? [other, moved] : [moved, other])
        const expected = owner[side] + sign * 251.5 // Half the 3px arrow inset plus the stored offset.
        expect(root[normal]).toBe(expected)
        expect(root.points).toHaveLength(3)
        expect(moved.points).toHaveLength(2)
        expect(other.points[1][normal]).toBe(expected)
      }
    }
  }
})

test('Extra bends on a private branch remain local to that branch', () => {
  const t = box('t', 0, 0)
  const a = box('a', 0, 200)
  const b = box('b', 0, 400)
  const options = { style: 'polyline', tracks: { first: 'h', offsets: [-75, 10, -100] } }
  const e = wire(a, t, 'left', 'left', options)
  const dots = draw([t, a, b], [e, wire(b, t, 'left', 'left')])
  expect(dots.every((dot) => !dot.trunkAxis)).toBe(true)
  expect(e.points).toHaveLength(6)
})
