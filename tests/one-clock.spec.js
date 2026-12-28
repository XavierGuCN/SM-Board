import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'
import { saveProjectJSON } from './fixtures.js'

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
  expect(JSON.parse(await saveProjectJSON(page)).transitions.map((t) => t.label)).toEqual(['', ' \n ', ''])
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

const flag = (page, id) => page.locator('[data-edge=' + id + '] .clock-flag')
const savedLabel = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')).transitions[0].label)

test('The warning confirms only its own blank transition on double-click and survives undo and reload', async ({
  page,
}) => {
  await open(page)
  const mark = flag(page, 'a')
  const tip = page.locator('.clock-preview')
  await expect(mark).toHaveAccessibleName('Confirm One Clock')
  await expect(flag(page, 'resetEdge')).toHaveCount(0)
  await mark.hover()
  await expect(tip).toContainText('Condition unchanged. The default is One Clock.')
  await expect(tip.locator('small')).toHaveText('double click to confirm the “One Clock” Condition.')
  await mark.click()
  expect(await savedLabel(page)).toBe('')
  await mark.dblclick()
  await expect(mark).toHaveCount(0)
  await expect(tip).toHaveCount(0)
  await expect(page.locator('.inline-editor')).toHaveCount(0)
  await expect(flag(page, 'b')).toBeVisible()
  await expect(page.locator('#edge-label')).toHaveValue('One Clock')
  expect(await savedLabel(page)).toBe('')
  expect(JSON.parse(await saveProjectJSON(page)).transitions[0].oneClockConfirmed).toBe(true)
  await button(page, 'Undo').click()
  await expect(mark).toBeVisible()
  expect(await savedLabel(page)).toBe('')
  await button(page, 'Redo').click()
  await page.reload()
  await expect(label(page, 'a')).toHaveText('One Clock')
  await expect(mark).toHaveCount(0)
  await expect(label(page, 'a')).toHaveAttribute('fill', 'var(--text)')
  await label(page, 'a').click()
  await page.locator('#edge-label').fill('')
  await expect(mark).toBeVisible()
  await mark.focus()
  await expect(tip).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(mark).toHaveCount(0)
  expect(await savedLabel(page)).toBe('')
  expect(JSON.parse(await saveProjectJSON(page)).transitions[0].oneClockConfirmed).toBe(true)
})

test('An unchanged table placeholder stays empty, while typing One Clock confirms the condition', async ({
  page,
}) => {
  await open(page)
  await button(page, 'Transition table').click()
  const table = page.getByRole('dialog', { name: 'Transition table', exact: true })
  const field = table.locator('[data-edge-id=a] [data-field=label]')
  await expect(field.locator('.td-clock')).toHaveText('One Clock')
  await field.click()
  await expect(table.locator('[contenteditable=true]')).toHaveText('')
  await page.keyboard.press('Control+Enter')
  expect(await savedLabel(page)).toBe('')
  await field.click()
  await page.keyboard.insertText('One Clock')
  await page.keyboard.press('Control+Enter')
  await expect(field).toHaveText('One Clock')
  await expect(field.locator('.td-clock')).toHaveCount(0)
  await table.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(flag(page, 'a')).toHaveCount(0)
  expect(await savedLabel(page)).toBe('One Clock')
  await expect(flag(page, 'b')).toBeVisible()
})

test('a confirmed One Clock survives JSON, reload and export without changing generated code', async ({
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page)
  const preview = page.getByRole('dialog', { name: 'Generate FSM code' })
  const generate = () => button(page, 'Generate FSM code').click()
  await generate()
  const before = await preview.locator('pre').textContent()
  await preview.locator('.fsm-review').click()
  const pending = preview.locator('.fsm-issues button').filter({ hasText: 'Unconfirmed One Clock' })
  await expect(pending).toHaveCount(2)
  await pending.first().click()
  await expect(preview.locator('.fsm-line.active')).toHaveAttribute('data-object', 'a')
  await button(preview, 'Close').click()
  await flag(page, 'a').dblclick()
  await flag(page, 'b').dblclick()
  const json = JSON.parse(await saveProjectJSON(page))
  expect(json.transitions.map((e) => e.label)).toEqual(['', ' \n ', ''])
  expect(json.transitions.map((e) => e.oneClockConfirmed)).toEqual([true, true, undefined])
  await page.reload()
  await expect(flag(page, 'a')).toHaveCount(0)
  await generate()
  await expect(preview.locator('.fsm-review')).toHaveCount(0)
  expect(await preview.locator('pre').textContent()).toEqual(before)
  await button(preview, 'Copy code').click()
  await expect(button(preview, 'Copied')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(before)
  expect(before).toContain('else if ((!rst_n) && (cur_state == STATE_3))')
  const download = page.waitForEvent('download')
  await button(preview, 'Download .sv').click()
  const after = await readFile(await (await download).path(), 'utf8')
  expect(after).toBe(before)
  expect(after).not.toContain('One Clock')
  expect(after).toContain('nxt_state = STATE_2;')
})
