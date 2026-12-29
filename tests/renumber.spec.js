import { test, expect } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 } })
const nameList = [
  'STATE_STANDBY',
  'STATE_LOAD_SETTINGS',
  'STATE_CHECK_INPUTS',
  'STATE_READY',
  'STATE_START_OUTPUT',
]
const button = (page, name) => page.getByRole('button', { name, exact: true })
const rows = (page) => page.locator('.state-section .nav-state')
const codes = (page) => rows(page).locator('.code')
const code = (page, id) => page.locator(`svg.drawing [data-state="${id}"] .state-code`)
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))

async function loadList(page, numbers) {
  const states = nameList.map((name, index) => ({
    id: 'id' + index,
    code: numbers[index],
    name,
    note: '',
    x: 0,
    y: index * 180,
    values: { v: String(index) },
  }))
  const project = {
    name: '初始化',
    states,
    initial: states[0].id,
    transitions: [{ id: 'enabled', from: 'id1', to: 'id2', label: 'ok' }],
    signals: [{ id: 'v', name: 'mode', width: 3, description: '', defaultValue: '0' }],
  }
  await page.addInitScript((item) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(item))
  }, project)
  await page.goto('/')
  await expect(codes(page)).toHaveText(numbers)
}

test('已有列表可原位修复乱序编号，预览取消不写入，撤销可还原', async ({ page }) => {
  const previous = ['S0', 'S1', 'S3', 'S4', 'S2']
  const ordered = ['S0', 'S1', 'S2', 'S3', 'S4']
  await loadList(page, previous)
  const before = await stored(page)
  await button(page, 'Reorder states').click()
  await expect(page.locator('.order-entry .order-code')).toHaveText(ordered)
  await expect(button(page, 'Apply order')).toBeEnabled()
  await button(page, 'Cancel').click()
  await expect(codes(page)).toHaveText(previous)
  await button(page, 'Renumber').click()
  await expect(codes(page)).toHaveText(ordered)
  await expect(rows(page).locator('.state-list-name')).toHaveText(nameList)
  await expect(code(page, 'id2')).toHaveText('S2')
  await expect(code(page, 'id4')).toHaveText('S4')
  const after = await stored(page)
  expect(after.states).toEqual(before.states.map((s, i) => ({ ...s, code: ordered[i] })))
  expect(after.transitions).toEqual(before.transitions)
  await button(page, 'Undo').click()
  await expect(codes(page)).toHaveText(previous)
  await button(page, 'Redo').click()
  await page.reload()
  await expect(codes(page)).toHaveText(ordered)
  await expect(button(page, 'Renumber')).toHaveCount(0)
})

test('把第三行拖到最后，原位置之后的状态自动前移，删除和撤销保持连续', async ({ page }) => {
  await loadList(page, ['S0', 'S1', 'S2', 'S3', 'S4'])
  const source = rows(page).nth(2)
  await rows(page).last().scrollIntoViewIfNeeded()
  await source.hover()
  await page.mouse.down()
  await rows(page).last().hover()
  await expect(page.locator('.order-preview')).toContainText('S2 → S4')
  await expect(code(page, 'id2')).toHaveText('S2')
  await page.mouse.up()
  await expect(codes(page)).toHaveText(['S0', 'S1', 'S2', 'S3', 'S4'])
  await expect(rows(page).locator('.state-list-name')).toHaveText([
    nameList[0],
    nameList[1],
    nameList[3],
    nameList[4],
    nameList[2],
  ])
  await expect(code(page, 'id2')).toHaveText('S4')
  await expect(code(page, 'id3')).toHaveText('S2')
  await rows(page).nth(2).click()
  await button(page, 'Delete state').click()
  await expect(codes(page)).toHaveText(['S0', 'S1', 'S2', 'S3'])
  await expect(code(page, 'id2')).toHaveText('S3')
  await button(page, 'Undo').click()
  await expect(code(page, 'id2')).toHaveText('S4')
})

test('侧栏输入已有编号时移动整行，回车或失焦提交，取消与撤销保留原顺序', async ({ page }) => {
  const sequence = ['S0', 'S1', 'S2', 'S3', 'S4']
  await loadList(page, sequence)
  const before = await stored(page)
  await rows(page).nth(1).click()
  const field = page.getByLabel('State ID', { exact: true })
  await field.fill('3')
  await field.press('Escape')
  await expect(field).toHaveValue('1')
  expect((await stored(page)).states).toEqual(before.states)

  await field.fill('S4')
  await expect(code(page, 'id1')).toHaveText('S1')
  await field.press('Enter')
  await expect(code(page, 'id1')).toHaveText('S4')
  await expect(code(page, 'id2')).toHaveText('S1')
  const moved = await stored(page)
  expect(moved.states).toEqual(
    [0, 2, 3, 4, 1].map((i, index) => ({ ...before.states[i], code: sequence[index] })),
  )
  expect(moved.transitions).toEqual(before.transitions)
  expect(moved.initial).toBe(before.initial)
  await button(page, 'Undo').click()
  await expect(code(page, 'id1')).toHaveText('S1')
  expect((await stored(page)).states).toEqual(before.states)
  await button(page, 'Redo').click()
  await page.reload()
  await expect(codes(page)).toHaveText(sequence)
  await expect(rows(page).last().locator('.state-list-name')).toHaveText(nameList[1])
  await rows(page).last().press('Alt+ArrowUp')
  await expect(code(page, 'id1')).toHaveText('S3')
  await expect(code(page, 'id4')).toHaveText('S4')
  await rows(page).nth(3).click()
  await field.fill('1')
  await field.blur()
  await expect(code(page, 'id1')).toHaveText('S1')
  expect((await stored(page)).states).toEqual(before.states)
})

test('旧项目打开时保留 S1 起始编号，首次重排后从 S0 连续编号，撤销可恢复', async ({ page }) => {
  const sequence = ['S1', 'S2', 'S3', 'S4', 'S5']
  await loadList(page, sequence)
  await rows(page).last().dragTo(rows(page).first())
  await expect(codes(page)).toHaveText(['S0', 'S1', 'S2', 'S3', 'S4'])
  await expect(code(page, 'id4')).toHaveText('S0')
  await expect(code(page, 'id0')).toHaveText('S1')
  await button(page, 'Undo').click()
  await expect(codes(page)).toHaveText(sequence)
})
