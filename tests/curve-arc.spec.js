import { test, expect } from '@playwright/test'
import { edgePath, encodeControls } from '../src/paths.js'
import { vertices } from '../src/labelPosition.js'

function curve(fromPort, toPort, x, y, options = {}) {
  const box = (x, y) => ({ x, y, w: 240, h: 60, left: x - 120, right: x + 120, top: y - 30, bottom: y + 30 })
  return edgePath({ style: 'curve', fromPort, toPort, ...options }, box(0, 0), box(x, y), {
    startPort: fromPort,
    endPort: toPort,
  })
}

for (const [from, to, x, y] of [
  ['bottom', 'top', 310, 140],
  ['right', 'left', 410, -330],
  ['left', 'bottom', -610, -220],
  ['right', 'top', 420, 210],
  ['bottom', 'left', 0, 130],
  ['right', 'top', 0, 130],
  ['top', 'bottom', 0, -130],
  ['left', 'left', 0, 130],
]) {
  test(`Default curve from ${from} to ${to} at (${x}, ${y}) bends in one direction`, () => {
    const edge = curve(from, to, x, y)
    const points = vertices(edge)
    const turns = new Set()
    // A single arc turns consistently along the whole path. An S changes sign.
    for (let i = 2; i < points.length; i++) {
      const [a, b, c] = points.slice(i - 2, i + 1)
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
      if (Math.abs(cross) > 1e-8) turns.add(Math.sign(cross))
    }
    expect(turns.size).toBe(1)
    for (const [cx, cy] of [
      [0, 0],
      [x, y],
    ]) {
      expect(points.some((p) => Math.abs(p.x - cx) < 120 && Math.abs(p.y - cy) < 30)).toBe(false)
    }
  })
}

test('Curvature adjusts the arc and explicit controls still take precedence', () => {
  const route = (options) => curve('bottom', 'top', 120, 280, options)
  const shallow = route({ curvature: 20 })
  const deep = route({ curvature: 90 })
  expect(deep.mid).not.toEqual(shallow.mid)
  const controls = [
    { x: 66, y: 40 },
    { x: -50, y: -25 },
  ]
  const manual = route({ curvature: 90, controls })
  expect(encodeControls(manual.start, manual.end, manual.handles)).toEqual(controls)
})
