import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'
import { sourceLabel } from '../src/conditionSources.js'

test.use({ viewport: { width: 1440, height: 900 } })

const key = 'stateflow.editor.project.v1'
const global = (page) => page.locator('[data-text=reset]')
const target = (page) => page.getByLabel('Target state', { exact: true })
const button = (page, name) => page.getByRole('button', { name, exact: true })
const saved = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), key)

async function open(page, numeric = false) {
  const doc = {
    ...blank(),
    initial: 's0',
    states: Array.from({ length: 6 }, (_, i) => ({
      id: 's' + i,
      code: (numeric ? '' : 'S') + i,
      name: 'STATE_' + i,
      x: 0,
      y: i * 130,
      values: {},
      shape: 'rect',
      note: '',
    })),
    transitions: [{ id: 'back', from: 'reset', to: 's0', label: '' }],
    texts: [
      {
        id: 'reset',
        role: 'global',
        text: 'rst',
        sourceIds: ['s1', 's2', 's3', 's5'],
        x: 380,
        y: 0,
        anchor: { id: 's1', ax: 1, ay: -1, dx: 180, dy: -74 },
      },
    ],
  }
  await page.addInitScript(
    ({ key, doc }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
    },
    { key, doc },
  )
  await page.goto('/')
  await global(page).locator('.text-base').click()
}

test('The target hover hint identifies a separate manual anchor, and Follow target preserves position', async ({
  page,
}) => {
  await open(page)
  const hint = page.locator('.condition-anchor-hint')
  const position = () => global(page).getAttribute('transform')
  const before = await position()
  await expect(hint).toBeHidden()
  await target(page).hover()
  await expect(hint).toBeVisible()
  await expect(hint).toHaveText('Anchored to S1 · STATE_1')
  await target(page).selectOption('s2')
  await global(page).hover()
  await expect(hint).toBeHidden()
  expect((await saved(page)).texts[0].anchor.id).toBe('s1')
  await button(page, 'Follow target').click()
  await expect(button(page, 'Follow target')).toBeDisabled()
  expect(await position()).toEqual(before)
  expect((await saved(page)).texts[0].anchor.id).toBe('s2')
  await button(page, 'Undo').click()
  expect((await saved(page)).texts[0].anchor.id).toBe('s1')
  await button(page, 'Redo').click()
  await page.reload()
  await global(page).locator('.text-base').click()
  await target(page).hover()
  await expect(hint).toHaveText('Anchored to S2 · STATE_2')
  expect(await position()).toEqual(before)
  await button(page, 'Free').click()
  await page.locator('.route-row').click()
  await target(page).hover()
  await expect(hint).toHaveText('Free position')
  await button(page, 'Follow target').click()
  expect((await saved(page)).texts[0].anchor.id).toBe('s2')
  expect(await position()).toEqual(before)
})

test('Legacy numeric captions compress on the canvas and table, and the source count expands all selected IDs', async ({
  page,
}) => {
  await open(page, true)
  await expect(global(page).locator('.condition-sources')).toHaveText('From 1~3、5')
  const count = page.locator('.source-count')
  await expect(count).toHaveText('4/6')
  await count.click()
  await expect(page.locator('.source-choice .code')).toHaveText(['1', '2', '3', '5'])
  await expect(count).toHaveAttribute('aria-expanded', 'true')
  await count.click()
  await expect(page.locator('.source-choice')).toHaveCount(6)
  await button(page, 'Transition table').click()
  await expect(page.locator('.td-sources')).toHaveText('From 1~3、5')
})

test('Numeric IDs keep their spelling, split at gaps, and never merge into S-numbers', () => {
  const codes = [
    '0',
    '3',
    '09',
    '07',
    '10',
    '11',
    '2',
    'S1',
    'S2',
    '13',
    '9007199254740992',
    '9007199254740993',
  ]
  const states = codes.map((code) => ({ code, id: code }))
  const box = { id: 'reset', sourceIds: codes.slice(1) }
  expect(sourceLabel(states, box, [])).toBe('From 2~3、07、09~11、13、9007199254740992~9007199254740993、S1~S2')
})
