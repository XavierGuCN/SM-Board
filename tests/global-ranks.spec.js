import { test, expect } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 } })
const box = (page, id) => page.locator(`svg.drawing [data-text="${id}"]`)
const rank = (page, id) => page.locator(`svg.drawing [data-edge="${id}"] .edge-priority`)
const rows = (page) => page.locator('.sidebar .priority-row')
const selector = (page) => page.getByRole('combobox', { name: 'Transition priority', exact: true })
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()

test.beforeEach(async ({ page }) => {
  // Mix an older global box with a newer one, interleaving normal transitions.
  const doc = {
    name: '全图优先级',
    initial: 'a',
    states: ['a', 'b', 'c'].map((id, i) => ({ id, name: id, x: 0, y: i * 220, note: '', values: {} })),
    signals: [],
    texts: [
      { id: 'reset', x: -380, y: 0, text: 'reset' },
      { id: 'alarm', role: 'global', x: 380, y: 220, text: 'alarm' },
    ],
    transitions: [
      { id: 'ab', from: 'a', to: 'b', label: 'start' },
      { id: 'resetA', from: 'reset', to: 'a', label: '' },
      { id: 'bc', from: 'b', to: 'c', label: 'done' },
      { id: 'alarmB', from: 'alarm', to: 'b', label: '' },
      { id: 'ac', from: 'a', to: 'c', label: 'skip' },
      { id: 'resetB', from: 'reset', to: 'b', label: 'busy' },
    ],
  }
  await page.addInitScript((project) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(project))
  }, doc)
  await page.goto('/')
  await expect(box(page, 'reset')).toBeVisible()
})

async function expectRanks(page, globals) {
  for (const [i, id] of globals.entries()) await expect(rank(page, id)).toHaveText('G' + (i + 1))
  await expect(rank(page, 'ab')).toHaveText('P1')
  await expect(rank(page, 'ac')).toHaveText('P2')
  await expect(rank(page, 'bc')).toHaveText('P1')
}

test('不同全局条件和同一条件的多个转移共享 G 顺序，调序支持撤销及刷新', async ({ page }) => {
  const original = ['resetA', 'alarmB', 'resetB']
  const reordered = ['alarmB', 'resetA', 'resetB']
  await expectRanks(page, original)

  await box(page, 'reset').click()
  await expect(rows(page).locator('.count')).toHaveText(['G1', 'G3'])
  await box(page, 'alarm').click()
  await expect(rows(page).locator('.count')).toHaveText(['G2'])
  await rows(page).click()
  const select = selector(page)
  await expect(select).toHaveValue('2')
  await expect(select.locator('option')).toHaveText([/^G1/, /^G2/, /^G3/])
  await select.selectOption('1')
  await expectRanks(page, reordered)
  await click(page, 'Undo')
  await expectRanks(page, original)
  await click(page, 'Redo')
  await page.reload()
  await expectRanks(page, reordered)
  await box(page, 'reset').click()
  await expect(rows(page).locator('.count')).toHaveText(['G2', 'G3'])
})

test('删除全局转移或整个条件框后跨来源补位，状态转移仍独立排序', async ({ page }) => {
  await box(page, 'reset').click()
  await rows(page).first().click()
  await click(page, 'Delete transition')
  await expect(rank(page, 'resetA')).toHaveCount(0)
  await expectRanks(page, ['alarmB', 'resetB'])
  await click(page, 'Undo')
  await box(page, 'reset').click()
  await click(page, 'Delete condition')
  await expect(rank(page, 'resetA')).toHaveCount(0)
  await expect(rank(page, 'resetB')).toHaveCount(0)
  await expectRanks(page, ['alarmB'])
  await page.locator('svg.drawing [data-state="a"] .node-base').click()
  await expect(rows(page).locator('.count')).toHaveText(['G1', 'P1', 'P2'])
  await rows(page).filter({ hasText: 'P1' }).click()
  await expect(selector(page).locator('option')).toHaveText([/^P1/, /^P2/])
})
