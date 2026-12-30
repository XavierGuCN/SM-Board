import { test, expect } from '@playwright/test'

const title = 'Transition coverage'
const dialog = (page) => page.getByRole('dialog', { name: title })
const cell = (page, from, to) => dialog(page).locator(`[data-from="s${from}"] [data-to="s${to}"]`)
const checkbox = (page) => dialog(page).getByRole('checkbox', { name: 'Include global conditions' })
const tooltip = (page) => dialog(page).getByRole('tooltip')
const conditions = (page) => tooltip(page).locator('.tt-condition')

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

test('状态转移覆盖矩阵显示空画布提示，关闭后可继续编辑', async ({ page }) => {
  await open(page)
  await expect(dialog(page)).toContainText('No states yet')
  await expect(checkbox(page)).toHaveCount(0)
  await dialog(page).getByRole('button', { name: 'Close' }).click()
  await expect(dialog(page)).toHaveCount(0)
  await page.locator('.empty-board').getByRole('button', { name: 'Add state' }).click()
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
  await expect(dialog(page)).toContainText('2 covered pairs')
  await expect(cell(page, 3, 3)).toHaveCSS('background-color', 'rgb(237, 237, 237)')
  await expect(cell(page, 1, 1)).toHaveAccessibleName('Self-loop, excluded')
  await expect(cell(page, 1, 2)).toHaveAccessibleName(/P1.*cond_1.*P2.*cond_2.*&& cond_3/)
  await expect(cell(page, 2, 1)).toHaveAccessibleName('No transition')
  await expect(cell(page, 2, 1)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(cell(page, 1, 2)).toHaveCSS('background-color', 'rgb(225, 238, 229)')
  await expect(checkbox(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Dark theme' }).click()
  await page.getByRole('button', { name: title, exact: true }).click()
  await expect(cell(page, 3, 3)).toHaveCSS('background-color', 'rgb(68, 68, 68)')
  await expect(cell(page, 1, 2)).toHaveCSS('background-color', 'rgb(54, 72, 61)')
  await expect(cell(page, 1, 3)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
})

test('Coverage details appear immediately, dismiss on click and follow the next cell', async ({ page }) => {
  await open(page, project())
  const tip = tooltip(page)
  const covered = cell(page, 1, 2)
  const empty = cell(page, 2, 1)
  await expect(covered).not.toHaveAttribute('title')
  await expect(empty).not.toHaveAttribute('title')

  // No dwell time should be needed for either kind of cell.
  await page.clock.install()
  await page.clock.pauseAt(new Date(Date.now() + 5000))
  await covered.hover()
  await expect(tip).toBeVisible()
  await expect(tip).toContainText(/S1.*STATE_1.*S2.*STATE_2/s)
  await expect(conditions(page)).toHaveText([/P1.*cond_1/s, /P2.*cond_2\n&& cond_3/s])
  await covered.click()
  await expect(tip).toBeHidden()
  await covered.hover({ position: { x: 5, y: 5 } })
  await expect(tip).toBeHidden()
  await empty.hover()
  await expect(tip).toContainText(/S2.*STATE_2.*S1.*STATE_1.*No transition/s)
  await expect(tip).not.toContainText('cond_1')
  await page.clock.resume()

  await cell(page, 2, 3).hover()
  await expect(conditions(page)).toHaveText([/P1.*One Clock/s])
  await cell(page, 3, 3).hover()
  await expect(tip).toBeHidden()
  await covered.hover()
  await expect(tip).toBeVisible()
  await dialog(page).getByRole('heading').hover()
  await expect(tip).toBeHidden()
})

test('Wide conditions keep explicit line breaks and scroll inside the coverage tooltip', async ({ page }) => {
  const doc = project()
  doc.transitions[0].label = 'signal && '.repeat(30) + '\n  ready'
  await open(page, doc)
  await cell(page, 1, 2).hover()
  const tip = tooltip(page)
  await expect(tip).toHaveAttribute('data-scroll', '')
  await expect(conditions(page).first()).toHaveCSS('white-space', 'pre')
  await expect(tip).toBeInViewport({ ratio: 1 })
  await tip.hover()
  await page.mouse.wheel(300, 0)
  await expect.poll(() => tip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
})

test('Long condition lists stay reachable without scrolling the matrix', async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 630 })
  const doc = project()
  doc.transitions = Array.from({ length: 32 }, (_, i) => ({
    id: 't' + i,
    from: 's1',
    to: 's2',
    label: 'condition_' + (i + 1),
  }))
  await open(page, doc)
  await cell(page, 1, 2).hover()
  const tip = tooltip(page)
  await expect(tip).toBeInViewport({ ratio: 1 })
  const box = await tip.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 })
  await page.mouse.wheel(0, 1600)
  const last = conditions(page).last()
  await expect(last).toBeInViewport()
  await expect(last).toHaveText(/P32.*condition_32/)
  await last.click()
  await expect(tip).toBeHidden()
})

test.describe('Touch input', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 680 } })
  test('Tap shows details, a second tap dismisses them', async ({ page }) => {
    await open(page, project())
    const covered = cell(page, 1, 2)
    await covered.tap()
    await expect(tooltip(page)).toContainText('cond_1')
    await covered.tap()
    await expect(tooltip(page)).toBeHidden()
    await cell(page, 2, 1).tap()
    await expect(tooltip(page)).toContainText('No transition')
  })
})

test('Compact cells, a split From/To header, target IDs and one-line source labels', async ({ page }) => {
  await open(page, project(8))
  const table = dialog(page).getByRole('table')
  const corner = table.locator('.tt-corner')
  await expect(corner.locator('svg path')).toHaveAttribute('d', 'M0 0L100 100')
  const from = await corner.getByText('From', { exact: true }).boundingBox()
  const to = await corner.getByText('To', { exact: true }).boundingBox()
  expect(from.x + from.width).toBeLessThan(to.x)
  expect(from.y).toBeGreaterThan(to.y)
  const target = table.locator('thead th').nth(1)
  await expect(target).toHaveText('S1')
  await expect(target).toHaveAttribute('title', /STATE_1/)
  const source = table.locator('tbody th').first()
  const code = await source.locator('b').boundingBox()
  const name = await source.locator('span').boundingBox()
  expect(Math.abs(code.y - name.y)).toBeLessThan(2)
  expect(name.x).toBeGreaterThan(code.x)
  const { width, height } = await cell(page, 1, 2).boundingBox()
  expect(height).toBeLessThanOrEqual(32)
  expect(width).toBeGreaterThan(height)
  expect(width).toBeLessThanOrEqual(50)
  await cell(page, 1, 2).hover()
  await expect(table.locator('thead th[data-active]')).toHaveText('S2')
})

test('旧项目默认计入所有来源，保留局部和全局优先级，取消计入不改画布', async ({ page }) => {
  const doc = project()
  doc.texts = [{ id: 'g', role: 'global', x: 360, y: 0, text: 'global_1' }]
  doc.transitions.push({ id: 'gt', from: 'g', to: 's2', label: 'cond_5' })
  await open(page, doc)
  const stored = () => page.evaluate(() => localStorage.getItem('stateflow.editor.project.v1'))
  const before = await stored()
  await expect(checkbox(page)).toBeChecked()
  await expect(dialog(page)).toContainText('3 covered pairs')
  await expect(dialog(page).locator('td[data-to="s2"]')).toHaveText(['✓', '—', '✓'])
  await cell(page, 1, 2).hover()
  await expect(conditions(page)).toHaveText([/G1.*global_1.*cond_5/s, /P1.*cond_1/s, /P2.*cond_2/s])
  await expect(cell(page, 3, 1)).toHaveText('')
  await checkbox(page).uncheck()
  await expect(cell(page, 1, 2)).toHaveText('✓')
  await expect(cell(page, 3, 2)).toHaveText('')
  await cell(page, 3, 2).hover()
  await expect(tooltip(page)).toContainText('No transition')
  await cell(page, 1, 2).hover()
  await expect(conditions(page)).toHaveText([/P1.*cond_1/s, /P2.*cond_2/s])
  await cell(page, 1, 2).click()
  await expect(dialog(page)).toContainText('2 covered pairs')
  expect(await stored()).toEqual(before)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: title, exact: true }).click()
  await expect(checkbox(page)).toBeChecked()
  await expect(cell(page, 3, 2)).toHaveText('✓')
})

test('同一目标的全局条件按来源独立生效，空范围不生效，状态顺序和自环不影响结果', async ({ page }) => {
  const doc = project(5)
  doc.states.reverse()
  doc.texts = [
    { id: 'a', role: 'global', x: 360, y: 0, text: 'first', sourceIds: ['s1', 's2', 's3'] },
    { id: 'b', role: 'global', x: 360, y: 180, text: 'second', sourceIds: ['s3', 's4'] },
    { id: 'c', role: 'global', x: 360, y: 360, text: 'unused', sourceIds: [] },
  ]
  doc.transitions.push(
    { id: 'ga', from: 'a', to: 's2', label: '' },
    { id: 'gb', from: 'b', to: 's2', label: '' },
    { id: 'gc', from: 'c', to: 's5', label: '' },
    { id: 'gd', from: 'b', to: 's3', label: 'extra' },
  )
  await open(page, doc)
  await expect(checkbox(page)).toBeChecked()
  await expect(dialog(page)).toContainText('5 covered pairs')
  await expect(dialog(page).locator('td[data-to="s2"]')).toHaveText(['', '✓', '✓', '—', '✓'])
  await expect(dialog(page).locator('td[data-to="s5"]')).toHaveText(['—', '', '', '', ''])
  await cell(page, 1, 2).hover()
  await expect(conditions(page)).toHaveText([/G1.*first/s, /P1.*cond_1/s, /P2.*cond_2/s])
  await expect(cell(page, 3, 2)).toHaveAccessibleName(/G1.*first.*G2.*second/)
  await expect(cell(page, 4, 2)).not.toHaveAccessibleName(/G1/)
  await cell(page, 4, 3).hover()
  await expect(conditions(page)).toHaveText([/G4.*second.*extra/s])
  await expect(cell(page, 3, 3)).toHaveText('—')
  await checkbox(page).uncheck()
  await expect(cell(page, 4, 3)).toHaveText('')
  await expect(cell(page, 1, 2)).toHaveText('✓')
  await expect(cell(page, 1, 2)).not.toHaveAccessibleName(/G1/)
  await checkbox(page).check()
  await expect(cell(page, 4, 3)).toHaveText('✓')
})

test('A shared dynamic condition resolves each target against its own position', async ({ page }) => {
  const doc = project(5)
  doc.texts = [
    { id: 'g', role: 'global', x: 340, y: 0, text: 'fault', sourceMode: 'following', anchor: null },
  ]
  doc.transitions = [
    { id: 'a', from: 'g', to: 's2', label: '' },
    { id: 'b', from: 'g', to: 's4', label: '' },
    { id: 'c', from: 'g', to: 's5', label: '' },
  ]
  await open(page, doc)
  await expect(checkbox(page)).toBeChecked()
  await expect(dialog(page)).toContainText('4 covered pairs')
  await expect(dialog(page).locator('td[data-to=s2]')).toHaveText(['', '—', '✓', '✓', '✓'])
  await expect(dialog(page).locator('td[data-to=s4]')).toHaveText(['', '', '', '—', '✓'])
  await expect(dialog(page).locator('td[data-to=s5]')).toHaveText(['', '', '', '', '—'])
  await cell(page, 5, 5).hover()
  await expect(conditions(page)).toHaveText([/G3.*Global hold.*fault/])
  await checkbox(page).uncheck()
  await expect(dialog(page)).toContainText('0 covered pairs')
})

test('窄屏大表可滚动到末行末列，行列标题固定，返回开头仍显示原始关系', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 680 })
  const doc = project(96)
  doc.transitions.push({ id: 't5', from: 's96', to: 's96', label: 'last' })
  doc.states[95].name = 'STATE_WAIT_FOR_ACKNOWLEDGEMENT_FROM_CONTROLLER'
  doc.transitions.push({ id: 't6', from: 's95', to: 's96', label: 'ack_received' })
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
  await cell(page, 95, 96).hover()
  await expect(tooltip(page)).toContainText(doc.states[95].name)
  await expect(tooltip(page)).toContainText('ack_received')
  await expect(tooltip(page)).toBeInViewport({ ratio: 1 })
  await scroll.evaluate((el) => el.scrollTo(0, 0))
  await expect(tooltip(page).filter({ hasText: 'ack_received' })).toBeHidden()
  await expect(cell(page, 1, 2)).toBeInViewport()
  await expect(cell(page, 1, 2)).toHaveText('✓')
})
