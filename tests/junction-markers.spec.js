import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'
import { junctionMarkers } from '../src/junctionMarkers.js'

test.use({ viewport: { width: 1460, height: 920 } })

const project = () => ({
  ...blank(),
  initial: 's12',
  states: [12, 17, 19, 21].map((id, i) => ({
    id: 's' + id,
    code: 'S' + id,
    name: 'STATE_' + id,
    note: '',
    values: {},
    x: 0,
    y: i * 140,
  })),
  transitions: [17, 19, 21].map((id) => ({
    id: 'e' + id,
    from: 's' + id,
    fromPort: 'left',
    to: 's12',
    toPort: 'left',
    label: 'reset_' + id,
  })),
})
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const markers = (page) => page.getByRole('group', { name: 'Junction markers' })

test('Junction markers use the unpaired arm and follow actual flow at a fork or merge', () => {
  const p = { x: 0, y: 0 }
  const root = { ...p, key: 'a', points: [{ x: 0, y: -40 }, p] }
  const edges = [
    { junctionKey: 'a', points: [p, { x: 0, y: 30 }] },
    { junctionKey: 'a', points: [p, { x: -50, y: 0 }] },
    // A coincident line in a different group must not contribute a fourth arm.
    { junctionKey: 'b', points: [p, { x: 50, y: 0 }] },
  ]
  expect(junctionMarkers(edges, [root])).toEqual([{ angle: 180, outward: true }])
  const incoming = { ...root, incoming: true, points: root.points.slice().reverse() }
  const back = edges.map((e) => ({ mergeKey: e.junctionKey, points: e.points.slice().reverse() }))
  expect(junctionMarkers(back, [incoming])).toEqual([{ angle: 0, outward: false }])
  const trunk = { ...incoming, branchSide: 'bottom', trunkAtOwner: true }
  expect(junctionMarkers([], [trunk, { ...trunk, key: 'tap', rootKey: 'a' }])).toEqual([
    { angle: 90, outward: true },
    { angle: 270, outward: false },
  ])
})

test('Dot is the default. Arrows keep the same routes, drag targets and export without editing the project', async ({
  page,
}) => {
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, project())
  await page.goto('/')
  const dot = button(markers(page), 'Dot')
  const arrow = button(markers(page), 'Arrow')
  await expect(dot).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('circle.junction-dot')).toHaveCount(2)
  const paths = () =>
    page.locator('.junction-stem, .edge-line').evaluateAll((els) => els.map((el) => el.getAttribute('d')))
  const draft = () => page.evaluate(() => localStorage.getItem('stateflow.editor.project.v1'))
  const original = await draft()
  const before = await paths()
  await arrow.click()
  await expect(arrow).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.junction-dot')).toHaveCount(0)
  const heads = page.locator('.junction-arrow')
  await expect(heads).toHaveCount(2)
  for (const head of await heads.all()) await expect(head).toHaveAttribute('transform', /rotate\(180\)/)
  await heads.first().hover()
  await expect(page.locator('.junction-halo').first()).toHaveCSS('opacity', '0.85')
  expect(await paths()).toEqual(before)
  expect(await draft()).toBe(original)
  await expect(button(page, 'Undo')).toBeDisabled()
  await page.reload()
  await expect(arrow).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Export').click()
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  const svg = await readFile(await (await pending).path(), 'utf8')
  expect(svg.match(/class="junction-arrow"/g)).toHaveLength(2)
  expect(svg).not.toContain('junction-dot')
  expect(svg).not.toContain('junction-halo')
  await dot.click()
  await expect(page.locator('circle.junction-dot')).toHaveCount(2)
  expect(await paths()).toEqual(before)
  await arrow.click()
  const { x, y, width, height } = await heads.first().boundingBox()
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x - 45, y + 8, { steps: 5 })
  await page.mouse.up()
  const moved = await paths()
  expect(moved).not.toEqual(before)
  await button(page, 'Undo').click()
  expect(await paths()).toEqual(before)
  await button(page, 'Redo').click()
  expect(await paths()).toEqual(moved)
  await page.reload()
  await expect(heads).toHaveCount(2)
  expect(await paths()).toEqual(moved)
  await heads.last().dblclick()
  expect(await paths()).toEqual(before)
})

test('Shared views can change markers for the current view only', async ({ page }) => {
  const id = 'a'.repeat(22)
  // A plain static test server has no Worker fallback for /s/:id.
  await page.route('**/s/' + id, (route) => route.continue({ url: new URL('/', route.request().url()).href }))
  await page.route('**/api/shares/' + id, (route) =>
    route.fulfill({ json: project(), headers: { 'X-Share-Expires': String(Date.now() + 60000) } }),
  )
  await page.goto('/s/' + id)
  await button(page, 'Display options').click()
  await button(markers(page), 'Arrow').click()
  await expect(page.locator('.junction-arrow')).toHaveCount(2)
  expect(await page.evaluate(() => localStorage.getItem('stateflow.junctionArrows'))).toBeNull()
  await page.reload()
  await expect(page.locator('circle.junction-dot')).toHaveCount(2)
})
