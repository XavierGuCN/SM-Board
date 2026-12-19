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

test('保留手写编号，自动编号避开占用值，允许恢复，按键排序与鼠标一致', async ({ page }) => {
  await loadList(page, ['S0', 'S1', 'S2', 'S3', 'RESET'])
  await rows(page).last().click()
  await page.getByLabel('State ID', { exact: true }).fill('S4')
  await page.reload()
  await rows(page).last().press('Alt+ArrowUp')
  await expect(codes(page)).toHaveText(['S0', 'S1', 'S2', 'S4', 'S5'])
  await expect(code(page, 'id4')).toHaveText('S4')
  await rows(page).nth(3).click()
  await button(page, 'Restore auto numbering').click()
  await expect(code(page, 'id4')).toHaveText('S3')
  await expect(code(page, 'id3')).toHaveText('S4')
  await page.reload()
  await expect(codes(page)).toHaveText(['S0', 'S1', 'S2', 'S3', 'S4'])
})

test('从 S1 起始的项目仍然从 S1 连续编号', async ({ page }) => {
  const sequence = ['S1', 'S2', 'S3', 'S4', 'S5']
  await loadList(page, sequence)
  await rows(page).last().dragTo(rows(page).first())
  await expect(codes(page)).toHaveText(sequence)
  await expect(code(page, 'id4')).toHaveText('S1')
  await expect(code(page, 'id0')).toHaveText('S2')
})
