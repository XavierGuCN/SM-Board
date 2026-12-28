import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

const button = (page, name) => page.getByRole('button', { name, exact: true })

async function expectFrame(frame, dashed = false) {
  // SVG elements with opacity zero still count as visible in Playwright.
  await expect(frame).toHaveCSS('opacity', '1')
  await expect(frame).toHaveCSS('stroke', /^rgb/)
  await expect(frame).toHaveCSS('stroke-dasharray', dashed ? /^[1-9]/ : 'none')
}

test('New text boxes keep their solid frame during editing and show a temporary guide for No border', async ({
  page,
}) => {
  await page.goto('/')
  await button(page, 'Create canvas').click()
  await button(page, 'Text box (B)').click()
  await page.locator('svg.drawing').click({ position: { x: 360, y: 260 } })
  const box = page.locator('svg.drawing .note-box')
  const frame = box.locator('.note-base')
  const text = box.locator('[data-field=text]')
  const editor = page.locator('.inline-editor [contenteditable=true]')
  await expect(button(page, 'Solid border')).toHaveAttribute('aria-pressed', 'true')
  await expectFrame(frame)
  await page.getByLabel('Text content', { exact: true }).fill('Caption')
  await text.dblclick()
  await expect(editor).toBeFocused()
  await expectFrame(frame)
  await page.keyboard.press('Control+Enter')
  await expect(editor).toHaveCount(0)
  await expectFrame(frame)

  await button(page, 'No border').click()
  await expect(frame).toHaveCSS('stroke', 'none')
  const initial = await frame.boundingBox()
  await text.dblclick()
  await expect(editor).toBeFocused()
  await expectFrame(frame, true)
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Second line')
  await expect.poll(async () => (await frame.boundingBox()).height).toBeGreaterThan(initial.height)
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  await expect(frame).toHaveCSS('stroke', 'none')
  expect(await frame.boundingBox()).toEqual(initial)
  await expect(button(page, 'No border')).toHaveAttribute('aria-pressed', 'true')

  await button(page, 'Dashed border').click()
  await text.dblclick()
  await expect(editor).toBeFocused()
  await expectFrame(frame, true)
  await page.keyboard.press('Control+Enter')
  await expect(editor).toHaveCount(0)
  await expectFrame(frame, true)
})

test('Importing a legacy text box without a border setting keeps it borderless', async ({ page }) => {
  await page.goto('/')
  const project = { ...blank(), texts: [{ id: 'caption', role: 'note', text: 'Caption', x: 0, y: 0 }] }
  await page.locator('input[type=file]').setInputFiles({
    name: 'legacy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  })
  await button(page.getByRole('dialog'), 'Import project').click()
  const box = page.locator('svg.drawing [data-text=caption]')
  await box.click()
  await expect(box.locator('.note-base')).toHaveCSS('stroke', 'none')
  await expect(button(page, 'No border')).toHaveAttribute('aria-pressed', 'true')
})
