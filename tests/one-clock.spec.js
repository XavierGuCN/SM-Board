import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })
const button = (page, name) => page.getByRole('button', { name, exact: true })
const label = (page, id) => page.locator('[data-edge=' + id + '] .edge-condition')

async function open(page) {
  const doc = {
    ...blank(),
    initial: 's1',
    states: [1, 2, 3].map((i) => ({
      id: 's' + i,
      code: 'S' + i,
      name: 'STATE_' + i,
      x: 0,
      y: i * 120,
      note: '',
      values: {},
    })),
    texts: [{ id: 'reset', role: 'global', text: '!rst_n', x: 390, y: 120, sourceIds: ['s3'] }],
    transitions: [
      { id: 'a', from: 's1', to: 's2', label: '' },
      { id: 'b', from: 's2', to: 's3', label: ' \n ' },
      { id: 'resetEdge', from: 'reset', to: 's1', label: '' },
    ],
  }
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await expect(label(page, 'a')).toHaveText('One Clock')
}

async function exported(page, name) {
  await button(page, 'Export').click()
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name }).click()
  return readFile(await (await pending).path(), 'utf8')
}

test('Empty conditions render at normal size in both themes and in SVG without changing project values', async ({
  page,
}) => {
  await open(page)
  await expect(label(page, 'b')).toHaveText('One Clock')
  await expect(label(page, 'resetEdge')).toHaveCount(0)
  for (const theme of ['Light theme', 'Dark theme']) {
    await button(page, theme).click()
    const muted = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--muted').trim(),
    )
    await expect(label(page, 'a')).toHaveAttribute('font-size', '13')
    await expect(label(page, 'a')).toHaveAttribute('fill', 'var(--muted)')
    const color = await page.evaluate(
      (svg) =>
        new DOMParser()
          .parseFromString(svg, 'image/svg+xml')
          .querySelector('[data-edge=a] .edge-condition')
          .getAttribute('fill'),
      await exported(page, /SVG/),
    )
    expect(color).toBe(muted)
  }
  expect(JSON.parse(await exported(page, /JSON/)).transitions.map((t) => t.label)).toEqual(['', ' \n ', ''])
  await button(page, 'Always').click()
  const show = page.getByRole('switch', { name: 'Show conditions' })
  await show.click()
  await expect(page.locator('.edge-condition')).toHaveCount(0)
  await expect(page.locator('.edge-priority')).toHaveText(['P1', 'P1', 'G1'])
  await show.click()
  await button(page, 'Off').click()
  await expect(page.locator('.edge-priority')).toHaveCount(0)
  await expect(page.locator('.edge-condition')).toHaveText(['One Clock', 'One Clock'])
  await page.locator('[data-text=reset] [data-field=text]').dblclick()
  await expect(page.locator('.inline-editor [contenteditable=true]')).toBeFocused()
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Control+Enter')
  await expect(label(page, 'resetEdge')).toHaveText('One Clock')
  await expect(page.locator('[data-text=reset]')).not.toContainText('One Clock')
})

test('Editing a one-clock edge opens a blank field and clearing real text restores the placeholder', async ({
  page,
}) => {
  await open(page)
  const editor = page.locator('.inline-editor [contenteditable=true]')
  await label(page, 'b').dblclick()
  await expect(editor).toBeFocused()
  await page.keyboard.press('Control+Enter')
  await expect(editor).toHaveCount(0)
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')).transitions[1].label,
    ),
  ).toBe(' \n ')
  for (const id of ['a', 'b']) {
    const text = label(page, id)
    await text.dblclick()
    await expect(editor).toBeFocused()
    await expect(editor).toHaveText('')
    await page.keyboard.insertText('ready')
    await page.keyboard.press('Control+Enter')
    await expect(text).toHaveText('ready')
    await expect(text).not.toHaveAttribute('fill', 'var(--muted)')
    await text.dblclick()
    await expect(editor).toBeFocused()
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Control+Enter')
    await expect(text).toHaveText('One Clock')
  }
  await page.reload()
  await label(page, 'a').click()
  await expect(page.locator('#edge-label')).toHaveValue('')
  await expect(page.locator('#edge-label')).toHaveAttribute('placeholder', 'One Clock')
  await page.locator('[data-state=s1]').click()
  await expect(page.locator('.route-summary > .code')).toHaveText('One Clock')
})
