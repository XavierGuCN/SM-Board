import { expect, test } from '@playwright/test'
import { seedCanvas } from './fixtures.js'

test.use({ viewport: { width: 1440, height: 900 } })
const state = (page, id) => page.locator(`[data-state="${id}"]`)
const body = (page, id) => state(page, id).locator('.node-base')
const menu = (page) => page.locator('.state-menu[role="menu"]')
const item = (page, name) => menu(page).getByRole('menuitem', { name, exact: true })

async function toggle(page, ...ids) {
  for (const id of ids) await body(page, id).click({ modifiers: ['Control'] })
}

async function open(page, id) {
  await body(page, id).click({ button: 'right' })
  await expect(menu(page)).toBeVisible()
}

async function run(page, id, name) {
  await open(page, id)
  await item(page, name).click()
  await expect(menu(page)).toBeHidden()
}

test.beforeEach(async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  await expect(body(page, 'n0')).toBeVisible()
})

test('right-clicking outside the selection targets just that state for shape and deletion', async ({
  page,
}) => {
  await toggle(page, 'n6', 'n2')
  await open(page, 'n4')
  await expect(page.locator('.node.active')).toHaveCount(1)
  await expect(state(page, 'n4')).toHaveClass(/active/)
  await expect(menu(page).locator('button:visible')).toHaveCount(2)
  await item(page, 'Change shape').click()
  await expect(menu(page).getByRole('menuitemradio')).toHaveCount(2)
  await menu(page).getByRole('menuitemradio', { name: 'Rounded rectangle' }).click()
  await expect(menu(page)).toBeHidden()
  await expect(state(page, 'n4')).toHaveAttribute('data-shape', 'rounded')
  await expect(state(page, 'n6')).toHaveAttribute('data-shape', 'rect')
  await run(page, 'n4', 'Delete')
  await expect(state(page, 'n4')).toHaveCount(0)
  await expect(page.locator('.node')).toHaveCount(7)
  await page.keyboard.press('Control+z')
  await expect(state(page, 'n4')).toHaveAttribute('data-shape', 'rounded')
})

test('right-click and Escape preserve Ctrl selection order, removing the first state promotes the next', async ({
  page,
}) => {
  await toggle(page, 'n7', 'n6', 'n1')
  const reference = page.locator('[data-state][data-reference=true]')
  await open(page, 'n1')
  await expect(reference).toHaveAttribute('data-state', 'n7')
  await page.keyboard.press('Escape')
  await expect(menu(page)).toBeHidden()
  await expect(page.locator('.node.active')).toHaveCount(3)
  await toggle(page, 'n7')
  await expect(reference).toHaveAttribute('data-state', 'n6')
  const before = await body(page, 'n6').boundingBox()
  expect((await body(page, 'n1').boundingBox()).x).toBeLessThan(before.x)
  await open(page, 'n1')
  await expect(item(page, 'Distribute horizontally')).toBeDisabled()
  await expect(item(page, 'Distribute vertically')).toBeDisabled()
  await item(page, 'Align left').click()
  await expect(menu(page)).toBeHidden()
  expect(await body(page, 'n6').boundingBox()).toEqual(before)
  expect((await body(page, 'n1').boundingBox()).x).toBeCloseTo(before.x)
})

test('group, ungroup, change shapes and delete from the same multi-selection', async ({ page }) => {
  const ids = ['n4', 'n2', 'n3']
  await toggle(page, ...ids)
  await run(page, 'n3', 'Group')
  await expect(page.locator('[data-group]')).toHaveCount(1)
  await run(page, 'n2', 'Ungroup')
  await expect(page.locator('[data-group]')).toHaveCount(0)
  await open(page, 'n4')
  await item(page, 'Change shape').click()
  await expect(menu(page).getByRole('menuitemradio')).toHaveCount(2)
  await expect(menu(page)).toBeInViewport({ ratio: 1 })
  await menu(page).getByRole('menuitemradio', { name: 'Rounded rectangle' }).click()
  for (const id of ids) await expect(state(page, id)).toHaveAttribute('data-shape', 'rounded')
  await expect(state(page, 'n5')).toHaveAttribute('data-shape', 'rect')
  await run(page, 'n2', 'Delete')
  await expect(page.locator('.node')).toHaveCount(5)
  for (const id of ids) await expect(state(page, id)).toHaveCount(0)
  await page.keyboard.press('Control+z')
  for (const id of ids) await expect(state(page, id)).toHaveAttribute('data-shape', 'rounded')
})

test('Right-click targets a group only on the frame or in an explicit multi-selection', async ({ page }) => {
  await toggle(page, 'n1', 'n2')
  await page.keyboard.press('Control+g')
  await page.keyboard.press('Escape')
  await open(page, 'n1')
  await expect(item(page, 'Ungroup')).toHaveCount(0)
  await expect(page.locator('.node.active')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await page.locator('[data-group] [data-field=name]').click({ button: 'right' })
  await expect(item(page, 'Ungroup')).toBeEnabled()
  await page.keyboard.press('Escape')
  await open(page, 'n2')
  await expect(item(page, 'Ungroup')).toHaveCount(0)
  await expect(page.locator('.node.active')).toHaveCount(1)
  await expect(state(page, 'n2')).toHaveClass(/active/)
})

test('the menu distributes unevenly spaced states in both axes', async ({ page }) => {
  const center = await body(page, 'n6').boundingBox()
  const x = center.x + center.width / 2,
    y = center.y + center.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 35, y + 25, { steps: 4 })
  await page.mouse.up()
  for (const [action, a, b, axis, size] of [
    ['Distribute horizontally', 'n1', 'n5', 'x', 'width'],
    ['Distribute vertically', 'n7', 'n3', 'y', 'height'],
  ]) {
    await page.keyboard.press('Escape')
    await toggle(page, 'n6', a, b)
    const difference = async () => {
      const [first, mid, last] = await Promise.all([a, 'n6', b].map((id) => body(page, id).boundingBox()))
      return mid[axis] - first[axis] - first[size] - (last[axis] - mid[axis] - mid[size])
    }
    expect(Math.abs(await difference())).toBeGreaterThan(10)
    await run(page, b, action)
    expect(await difference()).toBeCloseTo(0)
  }
})

test('moving a selection and using the menu keyboard controls keep the same reference', async ({ page }) => {
  await body(page, 'n6').click()
  await body(page, 'n1').click({ modifiers: ['Meta'] })
  const reference = page.locator('[data-reference=true]')
  await expect(reference).toHaveAttribute('data-state', 'n6')
  const start = await body(page, 'n1').boundingBox()
  await page.mouse.move(start.x + 40, start.y + 15)
  await page.mouse.down()
  await page.mouse.move(start.x + 72, start.y + 30, { steps: 5 })
  await page.mouse.up()
  await expect(reference).toHaveAttribute('data-state', 'n6')
  await open(page, 'n1')
  await page.keyboard.press('End')
  await expect(item(page, 'Delete')).toBeFocused()
  await page.keyboard.press('Home')
  await expect(item(page, 'Auto layout')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(item(page, 'Align left')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(menu(page)).toBeHidden()
  await page.keyboard.press('Control+z')
  await expect(reference).toHaveAttribute('data-state', 'n6')
  await open(page, 'n1')
  await page.mouse.click(32, 300)
  await expect(menu(page)).toBeHidden()
})

test('Ctrl-click leaves a narrow canvas available for the next click and its context menu', async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 720 })
  await expect(page.locator('.sidebar')).toHaveCount(0)
  await toggle(page, 'n6')
  await expect(page.locator('.scrim')).toHaveCount(0, { timeout: 1500 })
  await toggle(page, 'n1', 'n5')
  await open(page, 'n5')
  await expect(menu(page)).toBeInViewport({ ratio: 1 })
  await expect(menu(page).locator('.align-reference')).toHaveText('to S6')
  await item(page, 'Change shape').click()
  await expect(menu(page).getByRole('menuitemradio')).toHaveCount(2)
  await expect(menu(page)).toBeInViewport({ ratio: 1 })
  await menu(page).getByRole('menuitemradio', { name: 'Rounded rectangle' }).click()
  await expect(page.locator('[data-shape=rounded]')).toHaveCount(3)
})
