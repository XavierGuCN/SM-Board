import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'
import { anchor } from '../src/outline.js'
import { segmentPatch } from '../src/segments.js'
import { routeJunctions, sharedPorts } from '../src/junctions.js'

function draw(side, incoming, options = {}) {
  const vertical = side === 'bottom' || side === 'top'
  const sign = side === 'top' || side === 'left' ? -1 : 1
  const point = (d, across = 0) => (vertical ? { x: across, y: sign * d } : { x: sign * d, y: across })
  function box(id, { x, y }) {
    return { id, x, y, w: 200, h: 50, left: x - 100, right: x + 100, top: y - 25, bottom: y + 25 }
  }
  const owner = box('s11', point(0))
  const ports = incoming ? 'incomingJunctions' : 'junctions'
  if (options.pin) owner[ports] = [{ side, ratio: 0.5, ...options.pin }]
  const peers = [750, 250, 500].map((d) => box('n' + d, point(d, 450)))
  if (options.direct) peers[0] = box('direct', point(750))
  const nodes = [owner, ...peers]
  const edges = peers.map((peer, i) => {
    let landing = vertical ? 'left' : 'top'
    if (peer.id === 'direct') landing = 'top'
    const [a, b, fromPort, toPort] = incoming ? [peer, owner, landing, side] : [owner, peer, side, landing]
    return {
      id: peer.id,
      from: a.id,
      to: b.id,
      fromPort,
      toPort,
      startPort: fromPort,
      endPort: toPort,
      start: anchor(a, fromPort),
      end: anchor(b, toPort, 0.5, 3),
      ...(i === 1 && options.edit),
    }
  })
  const dots = routeJunctions(
    sharedPorts({ transitions: edges }, nodes),
    new Map(nodes.map((n) => [n.id, n])),
    edges,
    nodes,
  )
  return { edges, dots, point }
}

test('The nearest real turn owns the stem on all four sides for forks and merges', () => {
  for (const incoming of [true, false]) {
    for (const side of ['bottom', 'top', 'left', 'right']) {
      const { edges, dots, point } = draw(side, incoming)
      const [far, near, middle] = edges
      const ordered = (...points) => (incoming ? points.reverse() : points)
      const outer = (edge) => (incoming ? edge.start : edge.end)
      expect(dots).toHaveLength(2)
      expect(dots[0]).toMatchObject({ ...point(250), manual: false })
      expect(dots[0].points).toEqual(ordered(incoming ? near.end : near.start, point(250)))
      expect(dots[1]).toMatchObject({
        ...point(500),
        axial: true,
        rootKey: dots[0].key,
        edgeIds: [far.id, middle.id],
      })
      expect(dots[1].points).toEqual(ordered(point(250), point(500)))
      expect(near.points).toEqual(ordered(point(250), outer(near)))
      expect(middle.points).toEqual(ordered(point(500), outer(middle)))
      expect(far.points).toEqual(ordered(point(500), point(750), outer(far)))
    }
  }
})

test('A direct continuation ends at its state, and a dragged side leg moves only its own T', () => {
  const { edges, dots, point } = draw('bottom', true, { direct: true })
  expect(dots).toHaveLength(2)
  expect(dots[0]).toMatchObject({ dy: 225, dx: 0 })
  expect(edges[0].points).toEqual([edges[0].start, point(500)])
  const edit = segmentPatch(edges[1], 0, 0, -36, 1)
  const moved = draw('bottom', true, { direct: true, edit })
  expect(moved.dots.map((j) => j.y)).toEqual([214, 500])
  expect(moved.edges[1].points.at(-1)).toEqual(point(214))
  expect(moved.dots[0].rebase.has(edges[1].id)).toBe(true)
  const manual = draw('bottom', true, { pin: { dx: 40, dy: 135 } })
  expect(manual.dots[0]).toMatchObject({ x: 40, y: 160, manual: true })
  expect(manual.dots[1]).toMatchObject({ x: 40, y: 250, axial: true })
})

test('S12 and S13 share the vertical return only up to the S12 elbow in flow and SVG', async ({ page }) => {
  const states = [11, 12, 13].map((i) => ({
    id: 's' + i,
    code: 'S' + i,
    name: 'STATE_' + i,
    x: i === 11 ? 0 : 460,
    y: (i - 11) * 180,
    shape: 'rect',
    values: {},
    note: '',
  }))
  const transitions = states.slice(1).map(({ id }) => ({
    id: 'from_' + id,
    from: id,
    fromPort: 'left',
    to: 's11',
    toPort: 'bottom',
    label: '',
  }))
  await page.addInitScript((doc) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc)), {
    ...blank(),
    initial: 's11',
    states,
    transitions,
  })
  await page.goto('/')
  const near = '[data-edge=from_s12] .edge-line'
  const far = '[data-edge=from_s13] .edge-line'
  const check = async () => {
    const dot = page.locator('.junction-dot')
    await expect(dot).toHaveCount(1)
    await expect(dot).toHaveAttribute('cy', '180')
    await expect(page.locator('.junction-stem[marker-end]')).toHaveAttribute('d', 'M0,180 L0,28')
    await expect(page.locator(near)).toHaveAttribute('d', /^M[\d.]+,180 L0,180$/)
    await expect(page.locator(far)).toHaveAttribute('d', /^M[\d.]+,360 L0,360 L0,180$/)
    await expect(page.locator('.edge-line[marker-end]')).toHaveCount(0)
  }
  await check()
  const paths = (selector) =>
    page.locator(selector).evaluateAll((els) => els.map((e) => e.getAttribute('d')).sort())
  await page.locator('[data-state=s12] .node-base').click()
  expect(await paths('.edge-flow')).toEqual(await paths(near + ', .junction-stem'))
  await page.locator('[data-state=s13] .node-base').click()
  expect(await paths('.edge-flow')).toEqual(await paths(far + ', .junction-stem'))
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await pending).path(), 'utf8'))
  await check()
})
