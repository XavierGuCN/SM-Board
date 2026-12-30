import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { fixture } from './fixtures.js'

test.use({ viewport: { width: 1440, height: 900 } })

const editor = (page) => page.locator('.inline-editor [contenteditable=true]')
const panel = (page) => page.locator('.text-inspector')
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const tool = (page, name) => button(panel(page), name).click()
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
const caption = (page) => page.locator('[data-text=caption] [data-field=text]')

test.beforeEach(async ({ page }) => {
  const doc = {
    ...fixture,
    states: fixture.states.slice(0, 2),
    transitions: fixture.transitions.slice(0, 1),
    texts: [{ id: 'caption', role: 'note', text: 'Handshake', x: 350, y: 90, width: 280 }],
  }
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await expect(caption(page)).toBeVisible()
})

test('Formatting a substring preserves the selection, plain state name, undo and reload', async ({ page }) => {
  const name = page.locator('[data-state=n0] .state-name')
  await name.dblclick()
  await expect(editor(page)).toBeFocused()
  await expect(button(panel(page), 'Markdown')).toHaveCount(0)
  await page.keyboard.press('Home')
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(() => page.evaluate(() => document.getSelection().toString())).toBe('STATE')
  for (const mark of ['Bold', 'Italic', 'Strikethrough', 'Subscript']) await tool(page, mark)
  await expect(editor(page).locator('sub')).toHaveText('STATE')
  await tool(page, 'Superscript')
  await expect(editor(page).locator('sub')).toHaveCount(0)
  await tool(page, 'Text color palette')
  await tool(page, 'Text color #4371c7')
  await tool(page, 'Done')
  const span = name.locator('tspan[baseline-shift]')
  await expect(span).toHaveText('STATE')
  await expect(span).toHaveAttribute('font-weight', '700')
  await expect(span).toHaveAttribute('font-style', 'italic')
  await expect(span).toHaveAttribute('text-decoration', 'line-through')
  await expect(span).toHaveAttribute('fill', '#4371c7')
  await expect(name).toHaveText('STATE_0')
  await button(page, 'Undo').click()
  await expect(span).toHaveCount(0)
  await button(page, 'Redo').click()
  await expect(span).toHaveText('STATE')
  await page.reload()
  await expect(span).toHaveText('STATE')
  const state = (await saved(page)).states[0]
  expect(state.name).toBe('STATE_0')
  expect(state.rich.name.content[0].content).toMatchObject([{ text: 'STATE' }, { text: '_0' }])
  await name.dblclick()
  await tool(page, 'Clear formatting')
  await tool(page, 'Done')
  await expect(name).toHaveText('STATE_0')
  await expect(name.locator('tspan')).toHaveCount(0)
  expect((await saved(page)).states[0].rich?.name).toBeUndefined()
})

test('Condition expressions retain literal operators through formatting and cancel', async ({ page }) => {
  const condition = page.locator('[data-edge=e0] .edge-condition')
  const expression = 'a ** b && **valid**'
  await condition.dblclick()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.type(expression)
  await expect(editor(page)).toHaveText(expression)
  await expect(editor(page).locator('strong')).toHaveCount(0)
  await page.keyboard.press('Control+a')
  await tool(page, 'Underline')
  await tool(page, 'Done')
  const marked = condition.locator('tspan[text-decoration=underline]')
  await expect(marked).toHaveText(expression)
  await page.reload()
  await expect(marked).toHaveText(expression)
  await condition.dblclick()
  await tool(page, 'Clear formatting')
  await tool(page, 'Cancel')
  await expect(marked).toHaveText(expression)
  const edge = (await saved(page)).transitions[0]
  expect(edge.label).toBe(expression)
  expect(edge.rich.label.content[0].content[0].marks).toContainEqual({ type: 'underline' })
})

test('Text boxes support styled runs, paragraph settings, indentation and lists', async ({ page }) => {
  await caption(page).dblclick()
  await panel(page).getByLabel('Font family').selectOption('Georgia')
  await panel(page).getByLabel('Font size').fill('20')
  await panel(page).getByLabel('Background color', { exact: true }).fill('#eaf2fd')
  await tool(page, 'Align center')
  await tool(page, 'Increase indent')
  await tool(page, 'Done')
  await expect(caption(page).locator('tspan[font-family=Georgia][font-size="20"]')).toHaveText('Handshake')
  await expect(caption(page).locator('rect[fill="#eaf2fd"]')).toHaveCount(1)
  const box = (await saved(page)).texts[0]
  expect(box.rich.text.content[0].attrs).toMatchObject({ textAlign: 'center', indent: 1 })
  await caption(page).dblclick()
  await tool(page, 'Decrease indent')
  await tool(page, 'Bulleted list')
  await expect(editor(page).locator('ul li')).toHaveText('Handshake')
  await tool(page, 'Numbered list')
  await expect(editor(page).locator('ol li')).toHaveText('Handshake')
  await tool(page, 'Done')
  await page.reload()
  await expect(caption(page).locator('tspan[text-anchor=end]')).toHaveText('1.')
})

test('Text boxes and notes retain punctuation without automatic formatting', async ({ page }) => {
  const literal = '# Waiting **en** ~~~ `valid`'
  for (const target of [caption(page), page.locator('[data-comment-state=n0]')]) {
    if (await target.getAttribute('data-field')) await target.dblclick()
    else await target.click()
    await expect(editor(page)).toBeFocused()
    await expect(button(panel(page), 'Markdown')).toHaveCount(0)
    await page.keyboard.type(literal)
    await page.keyboard.press('Enter')
    await page.keyboard.type('- **ready**')
    await expect(editor(page).locator('p')).toHaveText([literal, '- **ready**'])
    await expect(editor(page).locator('h1,ul,strong,code')).toHaveCount(0)
    await tool(page, 'Done')
  }
  await page.reload()
  const doc = await saved(page)
  expect(doc.texts[0].text).toBe(literal + '\n- **ready**')
  expect(doc.states[0].note).toBe(doc.texts[0].text)
  expect(doc.texts[0].rich).toBeUndefined()
  expect(doc.states[0].rich).toBeUndefined()
})

test('Previously formatted headings, lists and code stay editable and export to SVG', async ({ page }) => {
  // Legacy projects already store formatted text as a validated document tree.
  const doc = await saved(page)
  const text = (text, mark) => ({ type: 'text', text, ...(mark && { marks: [{ type: mark }] }) })
  const item = (leaf) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [leaf] }] })
  doc.texts[0].text = 'Protocol\nReady\nvalid\nq <= d;'
  doc.texts[0].rich = {
    text: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [text('Protocol')] },
        { type: 'bulletList', content: [item(text('Ready', 'bold')), item(text('valid', 'code'))] },
        { type: 'codeBlock', attrs: { language: 'verilog' }, content: [text('q <= d;')] },
      ],
    },
  }
  await page.evaluate(
    (project) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(project)),
    doc,
  )
  await page.reload()
  await caption(page).dblclick()
  await editor(page).locator('h1').click()
  await panel(page).getByLabel('Paragraph style').selectOption('h2')
  await expect(editor(page).locator('h2')).toHaveText('Protocol')
  await expect(editor(page).locator('li strong')).toHaveText('Ready')
  await expect(editor(page).locator('li code')).toHaveText('valid')
  await expect(editor(page).locator('pre code')).toHaveText('q <= d;')
  await tool(page, 'Done')
  await page.reload()
  await expect(caption(page).locator('tspan[font-weight="700"]')).toHaveText(['Protocol', 'Ready'])
  await expect(caption(page)).toContainText('q <= d;')
  await button(page, 'Export').click()
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  const svg = await readFile(await (await pending).path(), 'utf8')
  const lines = await page.evaluate((svg) => {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
    return Array.from(doc.querySelectorAll('[data-text=caption] text'), (t) => t.textContent)
  }, svg)
  expect(lines).toEqual(['Protocol', '•Ready', '•valid', 'q <= d;'])
  expect(svg).not.toMatch(/foreignObject|contenteditable|text-inspector/)
})

test('Double-click selects just the text without adding a frame or shifting a collapsed canvas', async ({
  page,
}) => {
  await button(page, 'Collapse sidebar').click()
  const name = page.locator('[data-state=n0] .state-name')
  await expect(button(page, 'Show sidebar')).toBeVisible()
  const original = await name.boundingBox()
  await name.dblclick()
  await expect(editor(page)).toBeFocused()
  await expect(page.locator('.field-editor')).toHaveCSS('box-shadow', 'none')
  await expect(page.locator('.field-editor')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(editor(page)).toHaveCSS('outline-style', 'none')
  await expect(editor(page)).toHaveCSS('border-width', '0px')
  expect(await name.boundingBox()).toEqual(original)
  await page.keyboard.press('Escape')
  await expect(button(page, 'Show sidebar')).toBeVisible()
})

test('Hover notes preserve styled text, lists and inline code after reload', async ({ page }) => {
  await page.locator('[data-edge=e0] .edge-label').hover()
  await button(page, 'Add transition note').click()
  await page.keyboard.insertText('Ready')
  await page.keyboard.press('Control+a')
  await tool(page, 'Text color palette')
  await tool(page, 'Text color #4371c7')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await tool(page, 'Clear formatting')
  await tool(page, 'Bulleted list')
  await tool(page, 'Bold')
  await page.keyboard.insertText('Wait')
  await page.keyboard.press('Enter')
  await tool(page, 'Inline code')
  await page.keyboard.insertText('en')
  await button(page, 'Save note').click()
  await page.reload()
  const pin = page.locator('[data-comment-edge=e0]')
  await pin.hover()
  const preview = page.getByRole('tooltip')
  await expect(preview.locator('span')).toHaveCSS('color', 'rgb(67, 113, 199)')
  await expect(preview.locator('li strong')).toHaveText('Wait')
  await expect(preview.locator('li code')).toHaveText('en')
  await pin.click()
  await expect(editor(page).locator('li strong')).toHaveText('Wait')
  await button(page, 'Delete note').click()
  await expect(pin).toHaveCount(0)
})

test('An edited text box fits its widest formatted line before commit and shrinks on undo', async ({
  page,
}) => {
  const box = page.locator('[data-text=caption] .note-base')
  const width = () => box.evaluate((node) => node.getBBox().width)
  const initial = await width()
  await caption(page).dblclick()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.insertText('Wait for the external clock to settle before enabling conversion.')
  await expect.poll(width).toBeGreaterThan(initial)
  const plain = await width()
  await page.keyboard.press('Control+a')
  await panel(page).getByLabel('Font size').fill('24')
  await expect.poll(width).toBeGreaterThan(plain * 1.4)
  const rich = await width()
  await expect(caption(page)).toHaveClass(/editing-field/)
  await tool(page, 'Done')
  expect(await width()).toBe(rich)
  await expect(caption(page)).toHaveCSS('opacity', '1')
  await button(page, 'Undo').click()
  await expect.poll(width).toBe(initial)
})
