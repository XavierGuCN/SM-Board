import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1720, height: 920 } })
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
const dots = (page) => page.locator('circle.junction-dot')
const card = (page, id) => page.locator(`[data-state=${id}] .node-base`)

async function openChain(page, count = 4) {
  const doc = {
    ...blank(),
    verticalGap: 70,
    initial: 's1',
    states: Array.from({ length: count }, (_, i) => ({
      id: 's' + (i + 1),
      code: 'S' + (i + 1),
      name: 'STATE_' + (i + 1),
      x: i ? 346 * (i - 1) : 0,
      y: i ? 120 : 0,
      shape: 'rect',
      note: '',
      values: {},
    })),
    transitions: [2, 3, 4].map((i) => ({
      id: 'e' + i,
      from: 's1',
      fromPort: 'bottom',
      to: 's' + i,
      toPort: 'top',
      label: 'to_S' + i,
    })),
  }
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await expect(page.locator('svg.drawing [data-state]')).toHaveCount(count)
}

// Measure the painted paths, not their hit areas. The chain should cover each
// horizontal interval once, with a separate, labelled drop for each target.
async function checkChain(page, order = [2, 3, 4], shift = 0) {
  await expect(dots(page)).toHaveCount(order.length - 1)
  const { cards, points, stems, edges } = await page.evaluate(() => {
    const all = (selector) => [...document.querySelectorAll(selector)]
    const path = (line) => {
      const length = line.getTotalLength()
      const point = (distance) => {
        const { x, y } = line.getPointAtLength(distance)
        return [x, y]
      }
      return { start: point(0), end: point(length), length }
    }
    const cards = all('[data-state]').map((g) => {
      const { e, f } = g.transform.baseVal.getItem(0).matrix
      const { width, height } = g.querySelector('.node-base').getBBox()
      return { x: e + width / 2, top: f, bottom: f + height }
    })
    const points = all('.junction-dot')
      .map((c) => [c.cx.baseVal.value, c.cy.baseVal.value])
      .sort((a, b) => a[0] - b[0])
    const stems = all('.junction-stem')
      .map(path)
      .sort((a, b) => a.end[0] - b.end[0])
    const edges = all('[data-edge]')
      .map((e) => {
        const label = e.querySelector('.edge-bg')
        const { e: x, f: y } = label.parentNode.transform.baseVal.getItem(0).matrix
        return {
          ...path(e.querySelector('.edge-line')),
          priority: e.querySelector('.edge-priority').textContent,
          condition: e.querySelector('.edge-condition')?.textContent,
          x,
          top: y + label.getBBox().y,
        }
      })
      .sort((a, b) => a.end[0] - b.end[0])
    return { cards, points, stems, edges }
  })
  const y = cards[0].bottom + 35 + shift
  const ids = [...order].sort((a, b) => a - b)
  expect(points).toEqual(ids.slice(0, -1).map((id) => [cards[id - 1].x, y]))
  expect(stems).toHaveLength(points.length)
  for (const [i, end] of points.entries()) {
    const start = i ? points[i - 1] : [cards[0].x, cards[0].bottom]
    expect(stems[i]).toEqual({ start, end, length: i ? end[0] - start[0] : 35 + shift })
  }
  expect(edges).toHaveLength(ids.length)
  for (const [index, id] of ids.entries()) {
    const edge = edges[index]
    const { x, top } = cards[id - 1]
    expect(top - y).toBe(70 - shift)
    const start = points[Math.min(index, points.length - 1)]
    expect(edge.start).toEqual(start)
    expect(edge.end[0]).toBe(x)
    expect(edge.end[1]).toBeCloseTo(top - 3)
    expect(edge.length).toBeCloseTo(x - start[0] + top - y - 3)
    expect(edge.priority).toBe('P' + (order.indexOf(id) + 1))
    expect(edge.condition).toBe('to_S' + id)
    expect(edge.x).toBe(x)
    expect(edge.top).toBeGreaterThan(y)
    expect(edge.top).toBeLessThan(top)
  }
  return points
}

test('S3 and S4 share one horizontal run and split above S3 on the canvas and in SVG', async ({ page }) => {
  await openChain(page)
  await checkChain(page)
  await click(page, 'Vertical layout')
  await checkChain(page)
  await click(page, 'Export')
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await pending).path(), 'utf8'))
  await checkChain(page)
})

test('The split follows S3, ignores priority changes and disappears when its outgoing wire is removed', async ({
  page,
}) => {
  await openChain(page)
  const before = await checkChain(page)
  const box = await card(page, 's3').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 6 })
  await page.mouse.up()
  const after = await checkChain(page)
  expect(after[1][0]).toBeGreaterThan(before[1][0])
  await page.locator('[data-edge=e3] .edge-condition').click()
  await page.getByLabel('Transition priority', { exact: true }).selectOption('3')
  expect(await checkChain(page, [2, 4, 3])).toEqual(after)
  await click(page, 'Delete transition')
  await checkChain(page, [2, 4])
  await click(page, 'Undo')
  expect(await checkChain(page, [2, 4, 3])).toEqual(after)
})

async function startFromSplit(page) {
  const [, split] = await checkChain(page)
  const handle = page.locator(`circle.junction-dot[cx="${split[0]}"]`)
  const point = await handle.boundingBox()
  await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2)
  await page.mouse.down()
  return handle
}

test('Moving the second dot in open space shifts the shared line while staying above S3, then double-click resets it', async ({
  page,
}) => {
  await openChain(page)
  const handle = await startFromSplit(page)
  const zoom = await handle.evaluate((el) => el.getScreenCTM().d)
  const point = await handle.boundingBox()
  await page.mouse.move(point.x + point.width / 2 + 18 * zoom, point.y + point.height / 2 + 12 * zoom, {
    steps: 6,
  })
  await page.mouse.up()
  await checkChain(page, [2, 3, 4], 12)
  await handle.dblclick()
  await checkChain(page)
})

test('Drawing from the second dot to S5 extends the chain through S4 and preserves the real source', async ({
  page,
}) => {
  await openChain(page, 5)
  await startFromSplit(page)
  const dest = await card(page, 's5').boundingBox()
  await page.mouse.move(dest.x + dest.width / 2, dest.y + dest.height / 2, { steps: 8 })
  await expect(page.locator('.mode-tip')).toContainText('S1 → S5 · P4')
  const preview = await page.locator('.branch-preview').getAttribute('d')
  const tapX = await page.locator('.split-preview').getAttribute('cx')
  await page.mouse.up()
  await expect(page.locator('.split-preview')).toHaveCount(0)
  await expect(page.locator('.edge-line').last()).toHaveAttribute('d', preview)
  await expect(page.locator(`circle.junction-dot[cx="${tapX}"]`)).toHaveCount(1)
  await expect(dots(page)).toHaveCount(3)
  await expect(page.getByLabel('Source state', { exact: true })).toHaveValue('s1')
  await expect(page.getByLabel('Target state', { exact: true })).toHaveValue('s5')
  await click(page, 'Undo')
  await checkChain(page)
  await click(page, 'Redo')
  await expect(dots(page)).toHaveCount(3)
  await page.reload()
  await expect(dots(page)).toHaveCount(3)
  await page.locator('[data-edge]').filter({ hasText: 'P4' }).locator('.edge-priority').click()
  await page.getByLabel('Transition condition', { exact: true }).fill('to_S5')
  await checkChain(page, [2, 3, 4, 5])
  await click(page, 'Transition coverage')
  await expect(page.locator('tr[data-from=s1] td')).toHaveText(['—', '✓', '✓', '✓', '✓'])
  await expect(page.locator('td[data-to=s5]')).toHaveText(['✓', '', '', '', '—'])
})
