import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1600, height: 940 } })

const editor = (page) => page.locator('.inline-editor [contenteditable=true]')
const condition = '[data-edge=next] .edge-condition'
const frame = '[data-edge=next] .edge-bg'
const line = "ssdone == 1'b1 & efuse_done & config_loaded & enable_output & !watchdog_timeout"

async function open(page, label = '') {
  const project = {
    ...blank(),
    initial: 's0',
    labelBorder: true,
    signals: [{ id: 'data', name: 'value', width: 16, defaultValue: '0', description: '' }],
    visible: ['data'],
    states: [0, 1].map((i) => ({
      id: 's' + i,
      code: 'S' + i,
      name: 'STATE_' + i,
      x: 0,
      y: 200 * i,
      note: '',
      values: { data: '0' },
    })),
    transitions: [{ id: 'next', from: 's0', to: 's1', label }],
  }
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, project)
  await page.goto('/')
  await expect(page.locator(frame)).toBeVisible()
}

const size = (page, selector = frame) =>
  page.locator(selector).evaluate((el) => {
    const { width, height } = el.getBBox()
    return { width, height }
  })

// Compare the live glyphs with the painted frame, not the editor's padding.
async function expectInkInside(page, selector) {
  await expect
    .poll(() =>
      editor(page).evaluate((el, selector) => {
        const box = document.querySelector(selector).getBoundingClientRect()
        const range = document.createRange()
        const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()
        if (!text) return false
        range.selectNodeContents(text)
        const rects = range.getClientRects()
        return rects.length === 1 && rects[0].left >= box.left - 1 && rects[0].right <= box.right + 1
      }, selector),
    )
    .toBe(true)
}

test('Typing over One Clock grows and shrinks the actual border before commit, and Escape restores it', async ({
  page,
}) => {
  await open(page)
  const original = await size(page)
  await page.locator(condition).dblclick()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.type("ssdone == 1'b1")
  const first = await size(page)
  await page.keyboard.type(' & efuse_done')
  await expect.poll(async () => (await size(page)).width).toBeGreaterThan(first.width + 50)
  await expectInkInside(page, frame)
  await expect(page.locator('[data-edge=next] .clock-flag')).toHaveCount(0)
  await page.keyboard.press('Control+a')
  await page.keyboard.type('go')
  await expect.poll(async () => (await size(page)).width).toBeLessThan(first.width)
  await expectInkInside(page, frame)
  await page.keyboard.press('Escape')
  await expect(page.locator(condition)).toHaveText('One Clock')
  await expect.poll(() => size(page)).toEqual(original)
  await expect(page.locator('[data-edge=next] .clock-flag')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
})

test('Only Enter creates a second condition line, preserving the longest line after save and reload', async ({
  page,
}) => {
  await open(page, 'ready')
  const original = await size(page)
  await page.locator(condition).dblclick()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.insertText(line)
  await expect.poll(async () => (await size(page)).width).toBeGreaterThan(500)
  await expectInkInside(page, frame)
  const wide = await size(page)
  expect(wide.height).toBe(original.height)
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('& !fault')
  await expect.poll(async () => (await size(page)).height).toBeGreaterThan(wide.height)
  const two = await size(page)
  expect(two.width).toBe(wide.width)
  await page.keyboard.press('Control+Enter')
  await expect(editor(page)).toHaveCount(0)
  await page.reload()
  await expect.poll(() => size(page)).toEqual(two)
  await expect(page.locator(condition + ' > tspan[y]')).toHaveText([line, '& !fault'])
})

test('An output expression widens its chip and state without adding a row', async ({ page }) => {
  await open(page)
  const chip = '[data-state=s1] .output-chip'
  const value = '[data-state=s1] .output [data-field=value]'
  const state = '[data-state=s1] .node-base'
  const original = await size(page, state)
  const expression = 'valid && ready ? active_word[15:0] : pending_word[15:0]'
  await page.locator(value).dblclick()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.insertText(expression)
  await expect.poll(async () => (await size(page, chip)).width).toBeGreaterThan(320)
  await expectInkInside(page, chip)
  const expanded = await size(page, state)
  expect(expanded.width).toBeGreaterThan(original.width)
  expect(expanded.height).toBe(original.height)
  await page.keyboard.press('Control+Enter')
  await expect(page.locator(value)).toHaveText(expression)
  expect(await size(page, state)).toEqual(expanded)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => size(page, state)).toEqual(original)
})

test('Deleting a name keeps the caret in place and long names are never abbreviated', async ({ page }) => {
  await open(page, 'ready')
  const name = page.locator('[data-state=s0] .state-name')
  const state = '[data-state=s0] .node-base'
  const before = await name.boundingBox()
  await name.dblclick()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.press('Backspace')
  await expect(name).toHaveText('')
  const caret = await editor(page).boundingBox()
  expect(Math.abs(caret.x - before.x)).toBeLessThan(2)
  expect(Math.abs(caret.y + caret.height / 2 - before.y - before.height / 2)).toBeLessThan(3)
  const long = 'WAIT_UNTIL_ALL_INPUT_CHANNELS_ARE_READY_FOR_TRANSFER'
  await page.keyboard.insertText(long)
  await expect.poll(async () => (await size(page, state)).width).toBeGreaterThan(500)
  await expectInkInside(page, state)
  await page.keyboard.press('Enter')
  await expect(name).toHaveText(long)
})

test('A line longer than the viewport can scroll without adding a row or moving the wire out of view', async ({
  page,
}) => {
  await open(page, 'ready')
  const before = await size(page)
  await page.locator(condition).dblclick()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.insertText('ready && '.repeat(32) + 'valid')
  await expect.poll(async () => (await size(page)).width).toBeGreaterThan(2000)
  expect((await size(page)).height).toBe(before.height)
  const body = page.locator('.inline-body')
  expect(await body.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  await page.keyboard.press('Home')
  await expect.poll(() => body.evaluate((el) => el.scrollLeft)).toBe(0)
  await page.keyboard.press('End')
  await expect.poll(() => body.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  await page.keyboard.press('Escape')
  await expect(page.locator(condition)).toBeInViewport()
  await expect.poll(() => size(page)).toEqual(before)
})
