import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })
const badge = (page, edge) => page.locator(`[data-global-state=s2] .global-badge[data-global-edge=${edge}]`)
const box = (page, id) => page.locator(`.global-box[data-text=${id}]`)
const saved = (page) => page.evaluate(() => localStorage.getItem('stateflow.editor.project.v1'))

test.beforeEach(async ({ page }) => {
  // Both rules apply to S2, but one condition starts well below the viewport.
  const doc = {
    ...blank(),
    initial: 's1',
    states: [1, 2, 3].map((i) => ({
      id: 's' + i,
      code: 'S' + i,
      name: 'STATE_' + i,
      x: 0,
      y: (i - 1) * 138,
      note: '',
      values: {},
    })),
    texts: [
      { id: 'reset', role: 'global', x: 355, y: 0, text: 'reset', sourceMode: 'following' },
      { id: 'fault', role: 'global', x: 355, y: 2400, text: 'fault', sourceIds: ['s2'] },
    ],
    transitions: [
      { id: 'r', from: 'reset', to: 's1', label: '' },
      { id: 'f', from: 'fault', to: 's3', label: '' },
    ],
  }
  await page.addInitScript(
    (doc) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc)),
    doc,
  )
  await page.goto('/')
  await expect(page.locator('[data-global-state=s2] text')).toHaveText(['G1', 'G2'])
})

test('Global references use small regular type close to the state on the canvas color in both themes', async ({
  page,
}) => {
  const mark = badge(page, 'f')
  const text = mark.locator('text')
  await expect(text).toHaveCSS('font-size', '11px')
  await expect(text).toHaveCSS('font-weight', '400')
  const spacing = await mark.evaluate((el) => {
    const [a, b] = [...el.parentNode.querySelectorAll('text')].map((t) => t.getBoundingClientRect())
    return (b.left - a.right) / el.getScreenCTM().a
  })
  expect(spacing).toBeGreaterThan(2)
  expect(spacing).toBeLessThan(5)
  const state = await page.locator('[data-state=s2] .node-base').boundingBox()
  const rect = await mark.boundingBox()
  const gap = state.y - (rect.y + rect.height)
  expect(gap).toBeGreaterThanOrEqual(0)
  expect(gap).toBeLessThan(5)
  for (const name of ['Light theme', 'Dark theme']) {
    await page.getByRole('button', { name }).click()
    const color = await page.locator('.workspace').evaluate((el) => getComputedStyle(el).backgroundColor)
    await expect(mark.locator('rect')).toHaveCSS('fill', color)
  }
})

for (const keyboard of [false, true]) {
  test(`Jump to the condition behind each G number by ${keyboard ? 'keyboard' : 'click'} without editing the project`, async ({
    page,
  }) => {
    const original = await saved(page)
    await expect(box(page, 'fault')).not.toBeInViewport()
    for (const [edge, id, key] of [
      ['r', 'reset', 'Enter'],
      ['f', 'fault', 'Space'],
    ]) {
      const mark = badge(page, edge)
      if (keyboard) await mark.press(key)
      else await mark.click()
      await expect(box(page, id)).toHaveClass(/active/)
      await expect(box(page, id).locator('.text-base')).toBeInViewport({ ratio: 0.99 })
      await expect(page.locator('.global-box.active')).toHaveCount(1)
    }
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
    expect(await saved(page)).toEqual(original)
  })
}
