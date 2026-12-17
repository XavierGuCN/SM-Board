import { test, expect } from '@playwright/test'

const title = '状态机转移表'
const dialog = (page) => page.getByRole('dialog', { name: title })
const cell = (page, from, to) => dialog(page).locator(`[data-from="s${from}"] [data-to="s${to}"]`)
const checkbox = (page) => dialog(page).getByRole('checkbox', { name: '计入全局条件' })

function project(size = 3) {
  return {
    name: '测试画布',
    initial: 's1',
    signals: [],
    states: Array.from({ length: size }, (_, i) => ({
      id: 's' + (i + 1),
      code: 'S' + (i + 1),
      name: 'STATE_' + (i + 1),
      x: 0,
      y: i * 180,
      note: '',
      values: {},
    })),
    transitions: [
      { id: 't1', from: 's1', to: 's2', label: 'cond_1' },
      { id: 't2', from: 's2', to: 's3', label: '' },
      { id: 't3', from: 's1', to: 's2', label: 'cond_2\n&& cond_3' },
      { id: 't4', from: 's3', to: 's3', label: 'cond_4' },
    ],
  }
}

async function open(page, doc) {
  if (doc)
    await page.addInitScript((doc) => {
      const key = 'stateflow.editor.project.v1'
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
    }, doc)
  await page.goto('/')
  await page.getByRole('button', { name: title, exact: true }).click()
  await expect(dialog(page)).toBeVisible()
}

test('状态机转移表显示空画布提示，关闭后可继续编辑', async ({ page }) => {
  await open(page)
  await expect(dialog(page)).toContainText('还没有状态')
  await expect(checkbox(page)).toHaveCount(0)
  await dialog(page).getByRole('button', { name: '关闭' }).click()
  await expect(dialog(page)).toHaveCount(0)
  await page.locator('.empty-board button').click()
  await page.getByRole('button', { name: title, exact: true }).click()
  await expect(dialog(page).locator('td')).toHaveText(['—'])
})

test('行是起点，列是终点，只有显式转移显示绿底勾，忽略自环并合并同一对状态的多条转移', async ({ page }) => {
  const doc = project()
  doc.states.reverse()
  await open(page, doc)
  const table = dialog(page).getByRole('table')
  await expect(table.locator('thead th b')).toHaveText(['S3', 'S2', 'S1'])
  await expect(table.locator('tbody th span')).toHaveText(['STATE_3', 'STATE_2', 'STATE_1'])
  await expect(table.locator('td')).toHaveText(['—', '', '', '✓', '—', '', '', '✓', '—'])
  await expect(dialog(page)).toContainText('3 条直接转移')
  await expect(cell(page, 3, 3)).toHaveCSS('background-color', 'rgb(237, 237, 237)')
  await expect(cell(page, 1, 1)).toHaveAccessibleName('自环，不计入统计')
  await expect(cell(page, 1, 2)).toHaveAttribute('title', /P1.*cond_1\nP2.*cond_2\n&& cond_3/)
  await expect(cell(page, 2, 1)).toHaveAccessibleName('无转移')
  await expect(cell(page, 2, 1)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(cell(page, 1, 2)).toHaveCSS('background-color', 'rgb(225, 238, 229)')
  await expect(checkbox(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await page.getByRole('button', { name: '夜间主题' }).click()
  await page.getByRole('button', { name: title, exact: true }).click()
  await expect(cell(page, 3, 3)).toHaveCSS('background-color', 'rgb(68, 68, 68)')
  await expect(cell(page, 1, 2)).toHaveCSS('background-color', 'rgb(54, 72, 61)')
  await expect(cell(page, 1, 3)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
})

test('可选择计入全局条件，目标可从其他状态进入，保留局部和全局优先级，不改画布', async ({ page }) => {
  const doc = project()
  doc.texts = [{ id: 'g', role: 'global', x: 360, y: 0, text: 'global_1' }]
  doc.transitions.push({ id: 'gt', from: 'g', to: 's2', label: 'cond_5' })
  await open(page, doc)
  const stored = () => page.evaluate(() => localStorage.getItem('stateflow.editor.project.v1'))
  const before = await stored()
  await expect(checkbox(page)).not.toBeChecked()
  await expect(cell(page, 3, 2)).toHaveText('')
  await checkbox(page).check()
  await expect(dialog(page).locator('td[data-to="s2"]')).toHaveText(['✓', '—', '✓'])
  await expect(cell(page, 1, 2)).toHaveAttribute(
    'title',
    /P1.*cond_1[\s\S]*P2.*cond_2[\s\S]*G1.*global_1.*cond_5/,
  )
  await expect(cell(page, 3, 1)).toHaveText('')
  await checkbox(page).uncheck()
  await expect(cell(page, 1, 2)).toHaveText('✓')
  await expect(cell(page, 3, 2)).toHaveText('')
  expect(await stored()).toEqual(before)
})

test('窄屏大表可滚动到末行末列，行列标题固定，返回开头仍显示原始关系', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 680 })
  const doc = project(96)
  doc.transitions.push({ id: 't5', from: 's96', to: 's96', label: 'last' })
  await open(page, doc)
  const scroll = dialog(page).locator('.tt-scroll')
  const corner = dialog(page).locator('thead th').first()
  const before = await corner.boundingBox()
  await scroll.evaluate((el) => el.scrollTo(el.scrollWidth, el.scrollHeight))
  await expect(cell(page, 96, 96)).toBeInViewport()
  await expect(cell(page, 96, 96)).toHaveText('—')
  await expect(dialog(page).locator('tbody th').last()).toBeInViewport()
  await expect(dialog(page).locator('thead th').last()).toBeInViewport()
  expect(await corner.boundingBox()).toEqual(before)
  await scroll.evaluate((el) => el.scrollTo(0, 0))
  await expect(cell(page, 1, 2)).toBeInViewport()
  await expect(cell(page, 1, 2)).toHaveText('✓')
})
