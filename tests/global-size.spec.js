import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { seedCanvas } from './fixtures.js'

test.use({ viewport: { width: 1440, height: 900 } })
const rule = (page) => page.locator('[data-text=global0]')

test.beforeEach(async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  await rule(page).locator('.text-base').click()
})

// Measure the painted text in diagram units, independent of zoom or fit-to-page.
async function measure(page) {
  return rule(page).evaluate((box) => {
    const { width, height } = box.querySelector('.text-base').getBBox()
    const { e, f } = box.transform.baseVal.getItem(0).matrix
    const field = box.querySelector('[data-field=text]').getBBox()
    const wire = document.querySelector('[data-edge=e10] .edge-line').getPointAtLength(0)
    return {
      width,
      height,
      inset: field.x,
      gap: width - field.x - field.width,
      left: e,
      middle: f + height / 2,
      x: wire.x,
      y: wire.y,
    }
  })
}

test('A global condition grows for long expressions and shrinks to the widest explicit line', async ({
  page,
}) => {
  const input = page.getByLabel('Global condition', { exact: true })
  const compact = await measure(page)
  expect(compact.width).toBeLessThan(160)
  expect(compact.height).toBeLessThan(60)
  const term = 'i_configuration_word_transfer_complete'
  await input.fill(term + " && i_enable == 1'b1")
  const single = await measure(page)
  expect(single.height).toBe(compact.height)
  expect(single.width).toBeGreaterThan(440)
  await input.fill('!rst_n\n' + term + '\n|| timeout')
  const multi = await measure(page)
  expect(multi.width).toBeLessThan(single.width)
  expect(multi.width).toBeGreaterThan(300)
  expect(multi.height - single.height).toBeGreaterThanOrEqual(36)
  expect(multi.height - single.height).toBeLessThanOrEqual(44)
  for (const frame of [single, multi]) {
    expect(frame.inset).toBeCloseTo(10, 0)
    expect(Math.abs(frame.gap - frame.inset)).toBeLessThan(2)
    expect(frame.left).toBeCloseTo(compact.left)
    expect(frame.x).toBeCloseTo(frame.left)
    expect(frame.y).toBeCloseTo(frame.middle)
  }
  await page.reload()
  // Fitting the wider diagram on reload can round glyph bounds differently.
  expect(await measure(page)).toMatchObject({ width: multi.width, height: multi.height, left: multi.left })
  await rule(page).locator('.text-base').click()
  await input.fill('global_cond')
  expect(await measure(page)).toMatchObject({
    width: compact.width,
    height: compact.height,
    left: compact.left,
  })
})

test('The globe and source caption share a compact footer on the canvas and in SVG', async ({ page }) => {
  const expression = "i_fault_latched == 1'b1 || !i_power_good"
  await page.getByLabel('Global condition', { exact: true }).fill(expression)
  await page.getByLabel('From all states', { exact: true }).uncheck()
  await page.getByLabel('From all following states', { exact: true }).check()
  const check = async () => {
    const box = rule(page)
    await expect(box.locator('[data-field=text]')).toHaveText(expression)
    await expect(box.locator('.condition-sources')).toHaveText('From all following states')
    await expect(box.locator('svg.lucide-globe')).toBeVisible()
    const { icon, caption, text, frame } = await box.evaluate((g) => {
      const bounds = (s) => g.querySelector(s).getBoundingClientRect().toJSON()
      return {
        icon: bounds('svg.lucide-globe'),
        caption: bounds('.condition-sources'),
        text: bounds('[data-field=text]'),
        frame: bounds('.text-base'),
      }
    })
    expect(icon.left).toBeGreaterThan(frame.left)
    expect(icon.left - frame.left).toBeLessThan(frame.width * 0.05)
    expect(icon.bottom).toBeLessThan(frame.bottom)
    expect(icon.right).toBeLessThan(caption.left)
    expect(Math.min(icon.top, caption.top)).toBeGreaterThan(text.bottom)
    expect(Math.abs(icon.bottom - caption.bottom)).toBeLessThan(icon.height / 3)
    expect(caption.right).toBeLessThan(frame.right)
    expect(frame.right - caption.right).toBeLessThan(frame.width * 0.05)
  }
  await check()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await pending).path(), 'utf8'))
  await check()
})
