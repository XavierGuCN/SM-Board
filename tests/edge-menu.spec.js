import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })
const edge = (page, id) => page.locator(`svg.drawing [data-edge="${id}"]`)
const menu = (page) => page.getByRole('menu', { name: 'Transition', exact: true })
const style = (page, name) => menu(page).getByRole('menuitemradio', { name, exact: true })
const command = (page, name) => menu(page).getByRole('menuitem', { name, exact: true })
const ports = { fromPort: 'bottom', fromRatio: 0.65, toPort: 'top', toRatio: 0.3 }
const stored = (page) =>
  page.evaluate(() =>
    JSON.parse(localStorage.getItem('stateflow.editor.project.v1')).transitions.find((t) => t.id === 'a'),
  )

test.beforeEach(async ({ page }) => {
  const doc = {
    ...blank(),
    priorityMode: 'always',
    initial: 'n0',
    states: [
      [0, 0],
      [385, 280],
      [720, 0],
    ].map(([x, y], i) => ({ id: 'n' + i, code: 'S' + i, name: 'STATE_' + i, x, y, note: '', values: {} })),
    transitions: [
      { id: 'a', from: 'n0', to: 'n1', label: 'ready', ...ports },
      { id: 'b', from: 'n1', to: 'n2', label: 'done' },
    ],
  }
  await page.addInitScript((project) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(project))
  }, doc)
  await page.goto('/')
  await expect(edge(page, 'a')).toBeVisible()
})

async function drag(page, handle) {
  const box = await handle.boundingBox()
  // Grab the long horizontal segment away from its condition, or the center of a curve control.
  const x = box.x + box.width * (box.width > 100 ? 0.25 : 0.5)
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 22, y + 43, { steps: 7 })
  await page.mouse.up()
}

for (const name of ['Polyline', 'Curve']) {
  test(`Re-selecting ${name} in the menu or inspector discards manual routing but keeps the ports`, async ({
    page,
  }) => {
    const transition = edge(page, 'a')
    const line = transition.locator('.edge-line')
    const curve = name === 'Curve'
    await transition.locator('.edge-condition').click({ button: 'right' })
    await style(page, name).click()
    const inspector = page.getByRole('button', { name, exact: true })
    await expect(inspector).toHaveAttribute('aria-pressed', 'true')
    const original = await line.getAttribute('d')
    const handle = curve
      ? page.locator('[data-grip=control]').first()
      : transition.locator('[data-grip=segment][data-index="1"]')
    if (curve) await page.getByRole('slider', { name: 'Curvature' }).press('PageUp')
    await drag(page, handle)
    await expect.poll(async () => !!(await stored(page))[curve ? 'controls' : 'tracks']).toBe(true)
    const manual = await line.getAttribute('d')
    expect(manual).not.toBe(original)
    if (curve) await handle.click({ button: 'right' })
    else await handle.click({ button: 'right', position: { x: 70, y: 6 } })
    await expect(style(page, name)).toHaveAttribute('aria-checked', 'true')
    await style(page, name).click()
    await expect(menu(page)).toBeHidden()
    await expect(line).toHaveAttribute('d', original)
    await expect(inspector).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => stored(page)).toMatchObject({ ...ports, style: name.toLowerCase(), label: 'ready' })
    await page.keyboard.press('Control+z')
    await expect(line).toHaveAttribute('d', manual)
    await inspector.click()
    await expect(line).toHaveAttribute('d', original)
    await page.reload()
    await expect(line).toHaveAttribute('d', original)
  })
}

test('Restore automatic routing clears a dragged route and returns to Auto', async ({ page }) => {
  const transition = edge(page, 'a')
  const line = transition.locator('.edge-line')
  const original = await line.getAttribute('d')
  await drag(page, transition.locator('[data-grip=segment][data-index="1"]'))
  const manual = await line.getAttribute('d')
  expect(manual).not.toBe(original)
  await transition.locator('.edge-condition').click({ button: 'right' })
  await command(page, 'Restore automatic routing').click()
  await expect(page.getByRole('button', { name: 'Auto', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(line).toHaveAttribute('d', original)
  await expect.poll(async () => (await stored(page)).tracks).toBeUndefined()
  await page.keyboard.press('Control+z')
  await expect(line).toHaveAttribute('d', manual)
})

test('Right-click targets the wire under the pointer even when another transition is selected', async ({
  page,
}) => {
  const other = edge(page, 'b')
  const line = edge(page, 'a').locator('.edge-line')
  await other.locator('.edge-condition').click()
  const original = await other.locator('.edge-line').getAttribute('d')
  await edge(page, 'a').locator('[data-grip=segment]').first().click({ button: 'right' })
  await style(page, 'Straight').click()
  await expect(line).toHaveAttribute('d', /^M[^LC]+L[^LC]+$/)
  await other.locator('.edge-condition').click({ button: 'right' })
  await page.keyboard.press('Escape')
  await expect(menu(page)).toBeHidden()
  await expect(other).toHaveClass(/active/)
  await edge(page, 'a').locator('.edge-priority').click({ button: 'right' })
  await command(page, 'Delete').click()
  await expect(line).toHaveCount(0)
  await expect(other.locator('.edge-line')).toHaveAttribute('d', original)
  await page.keyboard.press('Control+z')
  await expect(line).toHaveAttribute('d', /^M[^LC]+L[^LC]+$/)
})

test('Restore automatic routing also clears a forced direction, and repeated resets leave undo intact', async ({
  page,
}) => {
  const line = edge(page, 'b')
  const route = page.getByLabel('Routing', { exact: true })
  const original = await line.locator('.edge-line').getAttribute('d')
  await line.locator('.edge-condition').click()
  await route.selectOption('below')
  const forced = await line.locator('.edge-line').getAttribute('d')
  expect(forced).not.toBe(original)
  for (let i = 0; i < 2; i++) {
    await line.locator('.edge-condition').click({ button: 'right' })
    await command(page, 'Restore automatic routing').click()
    await expect(route).toHaveValue('auto')
    await expect(line.locator('.edge-line')).toHaveAttribute('d', original)
  }
  await page.keyboard.press('Control+z')
  await expect(line.locator('.edge-line')).toHaveAttribute('d', forced)
})
