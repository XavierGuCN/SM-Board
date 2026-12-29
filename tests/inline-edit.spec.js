import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
const editor = (page) => page.locator('.inline-editor [contenteditable=true]')
const button = (page, name) => page.getByRole('button', { name, exact: true })

async function open(page, grouped = false) {
  const board = {
    ...blank(),
    initial: 'n1',
    states: [1, 2].map((i) => ({
      id: 'n' + i,
      code: 'S' + i,
      name: 'STATE_' + i,
      x: 0,
      y: 220 * (i - 1),
      note: '',
      values: { en: String(i - 1) },
    })),
    groups: grouped ? [{ id: 'pair', ids: ['n1', 'n2'], name: 'Pair' }] : [],
    signals: [{ id: 'en', name: 'enable', width: 1, defaultValue: '0', description: '' }],
    visible: ['en'],
    transitions: [{ id: 'next', from: 'n1', to: 'n2', label: 'ready' }],
    texts: [
      { id: 'caption', role: 'note', text: 'Caption', x: 355, y: 0 },
      { id: 'reset', role: 'global', text: 'reset', x: 355, y: 220 },
    ],
  }
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, board)
  await page.goto('/')
  await expect(page.locator('.node')).toHaveCount(2)
}

async function start(page, field, selected) {
  const text = page.locator(field)
  const original = await text.boundingBox()
  await text.dblclick()
  await expect(editor(page)).toBeFocused()
  await expect.poll(() => page.evaluate(() => document.getSelection().toString())).toBe(selected)
  const area = await editor(page).boundingBox()
  expect(area.x).toBeLessThan(original.x + original.width)
  expect(area.y).toBeLessThan(original.y + original.height)
  expect(area.x + area.width).toBeGreaterThan(original.x)
  expect(area.y + area.height).toBeGreaterThan(original.y)
}

test('Editing a state selects its text in place, validates IDs and preserves undo and cancel', async ({
  page,
}) => {
  await open(page)
  const name = '[data-state=n1] .state-name'
  await start(page, name, 'STATE_1')
  await page.keyboard.type('WAIT')
  await page.keyboard.press('Enter')
  await expect(page.locator(name)).toHaveText('WAIT')
  await button(page, 'Undo').click()
  await expect(page.locator(name)).toHaveText('STATE_1')
  await button(page, 'Redo').click()
  await start(page, name, 'WAIT')
  await page.keyboard.insertText('取消')
  await page.keyboard.press('Escape')
  await expect(editor(page)).toHaveCount(0)
  await expect(page.locator(name)).toHaveText('WAIT')
  const before = await saved(page)
  const second = page.locator('[data-state=n2] .state-code')
  await second.dblclick()
  const number = page.locator('.inline-editor input[inputmode=numeric]')
  await expect(number).toBeFocused()
  await expect(number).toHaveValue('2')
  await number.fill('32')
  await number.press('Enter')
  await expect(page.locator('.inline-error')).toContainText(/0.*1/)
  expect((await saved(page)).states).toEqual(before.states)
  await number.fill('S_TIMEOUT')
  await expect(number).toHaveValue('32')
  await number.fill('0')
  await number.press('Enter')
  await expect(second).toHaveText('S0')
  await button(page, 'Undo').click()
  await expect(second).toHaveText('S2')
  expect((await saved(page)).states).toEqual(before.states)
  await button(page, 'Redo').click()
  await page.reload()
  await expect(page.locator(name)).toHaveText('WAIT')
  await expect(second).toHaveText('S0')
  const after = await saved(page)
  expect(after.states).toMatchObject([
    { id: 'n2', code: 'S0', name: 'STATE_2', values: { en: '1' } },
    { id: 'n1', code: 'S1', name: 'WAIT', values: { en: '0' } },
  ])
  expect(after.initial).toBe('n1')
  expect(after.transitions).toEqual(before.transitions)
})

test('Transition labels, global conditions and text boxes support multiline editing on the canvas', async ({
  page,
}) => {
  await open(page)
  await start(page, '[data-edge=next] .edge-condition', 'ready')
  await page.keyboard.insertText("valid == 1'b1")
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('&& ack')
  await page.keyboard.press('Control+Enter')
  await expect(editor(page)).toHaveCount(0)
  await start(page, '[data-text=reset] [data-field=text]', 'reset')
  await page.keyboard.insertText('!rst_n')
  await page.locator('svg.drawing').click({ position: { x: 40, y: 180 } })
  await expect(editor(page)).toHaveCount(0)
  await start(page, '[data-text=caption] [data-field=text]', 'Caption')
  await page.keyboard.insertText('第一行')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('第二行')
  await page.keyboard.press('Control+Enter')
  await expect(editor(page)).toHaveCount(0)
  await page.reload()
  await expect(page.locator('[data-text=reset]')).toContainText('!rst_n')
  const doc = await saved(page)
  expect(doc.transitions[0].label).toBe("valid == 1'b1\n&& ack")
  expect(doc.texts[0].text).toBe('第一行\n第二行')
})

test('Global boxes resize during inline editing and restore the original layout on cancel or undo', async ({
  page,
}) => {
  await open(page)
  const field = '[data-text=reset] [data-field=text]'
  const frame = page.locator('[data-text=reset] .text-base')
  const size = () =>
    frame.evaluate((el) => {
      const { width, height } = el.getBBox()
      return { width, height }
    })
  const original = await size()
  const line = 'ready && !abort && mask_registers_loaded && valid'
  await start(page, field, 'reset')
  await page.keyboard.insertText(line)
  await expect.poll(async () => (await size()).width).toBeGreaterThan(400)
  const wide = await size()
  expect(wide.height).toBe(original.height)
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('&& !busy')
  await expect.poll(async () => (await size()).height).toBeGreaterThan(wide.height)
  const tall = await size()
  expect(tall.width).toBe(wide.width)
  const edit = await editor(page).boundingBox()
  const box = await frame.boundingBox()
  expect(edit.x).toBeGreaterThan(box.x)
  expect(edit.x + edit.width).toBeLessThan(box.x + box.width)
  expect(edit.y + edit.height).toBeLessThan(
    (await page.locator('[data-text=reset] .condition-sources').boundingBox()).y,
  )
  expect((await saved(page)).texts[1].text).toBe('reset')
  await page.keyboard.press('Escape')
  await expect.poll(size).toEqual(original)
  await start(page, field, 'reset')
  await page.keyboard.insertText(line)
  await page.keyboard.press('Control+a')
  await button(page, 'Bold').click()
  await page.keyboard.press('Control+Enter')
  await expect(page.locator(field + ' tspan[font-weight="700"]')).toHaveText(line)
  expect((await size()).width).toBeGreaterThan(400)
  await button(page, 'Undo').click()
  await expect.poll(size).toEqual(original)
  await expect(page.locator(field)).toHaveText('reset')
})

test('Inline editing distinguishes a shared output name, a state-specific value and a group name', async ({
  page,
}) => {
  await open(page, true)
  await start(page, '[data-group=pair] [data-field=name]', 'Pair')
  await page.keyboard.insertText('Handshake')
  await page.keyboard.press('Enter')
  await start(page, '[data-state=n1] .output [data-field=name]', 'enable')
  await page.keyboard.insertText('valid')
  await page.keyboard.press('Enter')
  await expect(page.locator('.output [data-field=name]')).toHaveText(['valid', 'valid'])
  await start(page, '[data-state=n2] .output [data-field=value]', '1')
  await page.keyboard.insertText('hold')
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('.output [data-field=value]')).toHaveText(['0', 'hold'])
  expect((await saved(page)).groups[0].name).toBe('Handshake')
})

test('Double-clicking an empty output chip anchors the editor to that chip, including its padding', async ({
  page,
}) => {
  await open(page)
  const chip = page.locator('[data-state=n2] .output rect')
  const value = page.locator('[data-state=n2] .output [data-field=value]')
  // Start outside the painted text, then clear the value and edit the same chip again.
  await chip.dblclick({ position: { x: 3, y: 9 } })
  await expect(editor(page)).toHaveAccessibleName('Output value')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Control+Enter')
  await expect(value).toHaveText('')
  await start(page, '[data-state=n2] .output rect', '')
  await page.keyboard.insertText('Hold')
  await page.keyboard.press('Control+Enter')
  await expect(value).toHaveText('Hold')
  await expect(page.locator('[data-state=n1] .output [data-field=value]')).toHaveText('0')
  await button(page, 'Undo').click()
  await expect(value).toHaveText('')
  await chip.dblclick({ position: { x: 3, y: 9 } })
  await expect(editor(page)).toBeFocused()
  await page.keyboard.insertText('1')
  await page.keyboard.press('Escape')
  await expect(value).toHaveText('')
})

test('Editing a complex behavior on the canvas clears only its note and undo restores it', async ({
  page,
}) => {
  await open(page)
  const doc = await saved(page)
  doc.states[1].values.en = 'Complex Behav'
  doc.states[1].outputNotes = { en: '仅在 ready 时使能' }
  await page.evaluate((doc) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc)), doc)
  await page.reload()
  const title = page.locator('[data-state=n2] .output title')
  await expect(title).toContainText('仅在 ready 时使能')
  await start(page, '[data-state=n2] .output [data-field=value]', 'Complex Behav')
  await page.keyboard.insertText('1')
  await page.keyboard.press('Control+Enter')
  await expect(title).toHaveText('enable = 1')
  expect((await saved(page)).states[1].outputNotes).toBeUndefined()
  await button(page, 'Undo').click()
  await expect(title).toContainText('仅在 ready 时使能')
})

for (const [kind, target, id, collection, noun] of [
  ['state', '[data-state=n1]', 'n1', 'states', 'state'],
  ['edge', '[data-edge=next] .edge-label', 'next', 'transitions', 'transition'],
]) {
  test(`A ${noun} note can be added, previewed after a delay, edited and removed without changing layout`, async ({
    page,
  }) => {
    await open(page)
    const item = page.locator(target)
    const marker = page.locator(`[data-comment-${kind}=${id}]`)
    const popup = page.getByRole('tooltip')
    const before = await item.boundingBox()
    await expect(marker).toHaveCount(0)
    await item.hover()
    await expect(marker).toHaveAccessibleName('Add ' + noun + ' note')
    // Cross the space outside the label instead of jumping straight to the button.
    const icon = await marker.boundingBox()
    await page.mouse.move(icon.x + icon.width / 2, icon.y + icon.height / 2, { steps: 6 })
    await marker.click()
    await expect(editor(page)).toBeFocused()
    await page.keyboard.insertText('等待完成')
    await button(page, 'Save note').click()
    await page.mouse.move(15, 150)
    await expect(marker).toHaveAccessibleName('Edit ' + noun + ' note')
    await expect(item).not.toContainText('等待完成')
    expect(await item.boundingBox()).toEqual(before)
    expect((await saved(page))[collection][0].note).toBe('等待完成')
    await page.reload()
    await expect(marker).toBeVisible()
    await page.clock.install()
    await page.clock.pauseAt(new Date(Date.now() + 5000))
    await item.hover()
    await page.clock.runFor(300)
    await expect(popup).toHaveCount(0)
    await page.clock.runFor(300)
    await expect(popup).toContainText('等待完成')
    await page.clock.resume()
    await marker.click()
    await page.keyboard.press('Control+a')
    await page.keyboard.insertText('edited')
    await button(page, 'Save note').click()
    await expect(editor(page)).toHaveCount(0)
    expect((await saved(page))[collection][0].note).toBe('edited')
    await marker.click()
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Backspace')
    await button(page, 'Save note').click()
    await page.mouse.move(15, 150)
    await expect(marker).toHaveCount(0)
    expect((await saved(page))[collection][0].note || '').toBe('')
    await button(page, 'Undo').click()
    await expect(marker).toHaveAccessibleName('Edit ' + noun + ' note')
    await marker.hover()
    await expect(popup).toContainText('edited')
  })
}
