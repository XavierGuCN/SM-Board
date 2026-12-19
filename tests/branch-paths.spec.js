import { test, expect } from '@playwright/test'
import { branchPath, stemPath } from '../src/branchPaths.js'
import { segmentPatch, trackPath } from '../src/segments.js'

const point = (x, y) => ({ x, y })
const joint = { x: 0, y: 35, side: 'bottom', start: point(0, 0) }
const edge = (x, y, endPort = 'top') => ({
  from: 'source',
  to: 'target',
  end: point(x, y),
  endPort,
  labelWidth: 78,
  labelHeight: 24,
})

test('A centered and a lateral branch split at the dot with a separate label above each target', () => {
  const stem = stemPath(joint.start, joint, joint.side)
  expect(stem.path).toBe('M0,0 L0,35')
  for (const x of [0, -320, 320]) {
    const line = branchPath(joint, edge(x, 102))
    expect(line.points).toEqual([point(0, 35), ...(x ? [point(x, 35)] : []), point(x, 102)])
    expect(line.mid).toEqual(point(x, 68.5))
    expect(line.segments.length).toBe(line.points.length - 1)
  }
})

test('The trunk and branches rotate with the chosen side and preserve a lead into a dragged dot', () => {
  const stem = stemPath(joint.start, point(19, 48), 'bottom')
  expect(stem.points).toEqual([point(0, 0), point(0, 30), point(19, 30), point(19, 48)])
  for (const sign of [-1, 1]) {
    const side = sign === 1 ? 'right' : 'left'
    const dot = { x: 40 * sign, y: 0, side }
    const line = branchPath(dot, edge(200 * sign, -150, sign === 1 ? 'left' : 'right'))
    expect(line.points).toEqual([point(40 * sign, 0), point(40 * sign, -150), point(200 * sign, -150)])
    expect(line.mid).toEqual(point(120 * sign, -150))
  }
  const up = branchPath({ x: 0, y: -35, side: 'top' }, edge(300, -102, 'bottom'))
  expect(up.path).toBe('M0,-35 L300,-35 L300,-102')
})

test('Side entry avoids the center line and a blocked vertical run takes a clear lane', () => {
  const blocker = { id: 'other', left: -100, right: 100, top: 105, bottom: 155 }
  const lateral = branchPath(joint, edge(240, 130, 'left'), [blocker])
  expect(lateral.points).toEqual([point(0, 35), point(218, 35), point(218, 130), point(240, 130)])
  expect(lateral.mid).toEqual(point(218, 82.5))
  const detour = branchPath(joint, edge(0, 235), [blocker])
  expect(Math.abs(detour.points[1].x)).toBeGreaterThan(100)
  expect(detour.points[1].y).toBe(joint.y)
  expect(detour.points.at(-2).x).toBe(0)
  expect(detour.points.at(-2).y).toBeGreaterThan(155)
})

test('Dragging a segment preserves its tracks relative to the dot and target after reflow', () => {
  const dest = edge(250, 102)
  const initial = branchPath(joint, dest)
  const patch = segmentPatch({ ...dest, ...initial }, 0, 0, 14, 1)
  const moved = branchPath(joint, { ...dest, ...patch })
  expect(moved.points.some((p) => p.y === 49)).toBe(true)
  const newTarget = edge(280, 162)
  const lower = { ...joint, y: 60 }
  const translated = branchPath(lower, { ...newTarget, ...patch })
  expect(translated.points).toEqual(trackPath(point(0, 60), newTarget.end, patch.tracks))
})
