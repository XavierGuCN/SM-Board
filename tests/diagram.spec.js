import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { seedCanvas } from './fixtures.js'

test.use({ viewport: { width: 1440, height: 900 } })
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
const field = (page, name) => page.getByLabel(name, { exact: true })
const state = (page, id) => page.locator('[data-state="' + id + '"]')

test.beforeEach(async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  await expect(state(page, 'n0')).toBeVisible()
})

test('修改同一起点的转移优先级，其他起点互不影响，刷新后保留顺序', async ({ page }) => {
  const rank = (id) => page.locator('[data-edge=e' + id + '] .edge-priority')
  // Add a retry branch so moving P3 to P1 also exercises the two intervening priorities.
  await click(page, 'Add transition (T)')
  await state(page, 'n3').click()
  await state(page, 'n1').click()
  await field(page, 'Transition condition').fill('retry')
  await field(page, 'Transition condition').blur()
  const retry = page.locator('.edge').filter({ hasText: 'retry' })
  const retryRank = retry.locator('.edge-priority')
  const select = field(page, 'Transition priority')
  await expect(select).toHaveValue('3')
  await select.selectOption('1')
  await expect(retryRank).toHaveText('P1')
  await expect(rank(3)).toHaveText('P2')
  await expect(rank(4)).toHaveText('P3')
  await expect(rank(7)).toHaveText('P2')
  await click(page, 'Undo')
  await expect(retryRank).toHaveText('P3')
  await click(page, 'Redo')
  await page.reload()
  await expect(retryRank).toHaveText('P1')
  await page.getByRole('button', { name: 'Off', exact: true }).click()
  await expect(page.locator('.edge-priority')).toHaveCount(0)
  await expect(retry.locator('.edge-condition')).toHaveText('retry')
})

test('手动设置颜色、修改编号和名称、切换主题、恢复默认颜色', async ({ page }) => {
  const n2 = state(page, 'n2')
  const border = n2.locator('.node-base')
  await n2.click()
  await click(page, 'Mist blue')
  await expect(border).toHaveAttribute('stroke', '#90b8df')
  await field(page, 'State color HEX').fill('345678')
  const id = field(page, 'State ID')
  await id.fill('5')
  await expect(n2.locator('.state-code')).toHaveText('S2')
  await id.blur()
  await expect(page.getByRole('combobox', { name: 'State order', exact: true })).toHaveValue('5')
  await expect(state(page, 'n3').locator('.state-code')).toHaveText('S2')
  await field(page, 'State name').fill('自定义状态')
  await click(page, 'Dark theme')
  await page.reload()
  await expect(n2.locator('.state-code')).toHaveText('S5')
  await expect(n2.locator('.state-name')).toHaveText('自定义状态')
  await expect(border).toHaveAttribute('stroke', '#345678')
  await n2.click()
  await click(page, 'Reset color')
  await expect(border).not.toHaveAttribute('stroke', '#345678')
  await click(page, 'Undo')
  await expect(border).toHaveAttribute('stroke', '#345678')
})

test('放置多行全局条件文本框，拖动后连接目标状态，保存及撤销删除', async ({ page }) => {
  // The new global condition has no sources yet. Show even inactive priorities.
  await click(page, 'Always')
  for (let i = 0; i < 3; i++) await click(page, 'Zoom out')
  await click(page, 'Global condition (G)')
  await page.locator('svg.drawing').click({ position: { x: 125, y: 350 } })
  const boxes = page.locator('.global-box')
  await expect(boxes).toHaveCount(2)
  const box = boxes.last()
  await field(page, 'Global condition').fill('reset == 1\n|| timeout')
  await expect(box.locator('text')).toHaveText(['reset == 1', '|| timeout', 'From no states'])
  const original = await box.getAttribute('transform')
  const b = await box.boundingBox()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 - 65, { steps: 6 })
  await page.mouse.up()
  const moved = await box.getAttribute('transform')
  expect(moved).not.toBe(original)
  await click(page, 'Add transition (T)')
  await box.click()
  await state(page, 'n0').click()
  await expect(field(page, 'Target state')).toHaveValue('n0')
  await expect(field(page, 'Source state')).toHaveValue(await box.getAttribute('data-text'))
  await expect(page.locator('.edge')).toHaveCount(12)
  const edge = page.locator('.edge').last()
  await expect(edge.locator('.edge-line')).toHaveAttribute('stroke-dasharray', '6 4')
  await expect(page.locator('[data-edge=e10] .edge-priority')).toHaveText('G1')
  await expect(edge.locator('.edge-priority')).toHaveText('G2')
  await page.reload()
  await expect(box).toHaveAttribute('transform', moved)
  await box.click()
  await expect(field(page, 'Global condition')).toHaveValue('reset == 1\n|| timeout')
  await click(page, 'Delete condition')
  await expect(boxes).toHaveCount(1)
  await expect(page.locator('.edge')).toHaveCount(11)
  await click(page, 'Undo')
  await expect(boxes).toHaveCount(2)
  await expect(page.locator('.edge')).toHaveCount(12)
})

test('Wrapped sources sit below the condition, aligned to the bottom right on canvas and in SVG', async ({
  page,
}) => {
  await page.evaluate(() => {
    const key = 'stateflow.editor.project.v1'
    const doc = JSON.parse(localStorage.getItem(key))
    for (const i of [1, 3, 5]) doc.states[i].code = 'CUSTOM_STATE_' + i
    doc.texts[0].sourceIds = ['n1', 'n3', 'n5']
    doc.texts[0].text = 'reset == 1\n|| timeout'
    localStorage.setItem(key, JSON.stringify(doc))
  })
  await page.reload()
  async function checkLayout() {
    const box = page.locator('.global-box')
    await expect(box.locator('.condition-sources')).toHaveText(
      'From CUSTOM_STATE_1、CUSTOM_STATE_3、CUSTOM_STATE_5',
    )
    const { lines, frame, condition } = await box.evaluate((g) => {
      const bounds = (el) => DOMRect.fromRect(el.getBBox()).toJSON()
      return {
        lines: Array.from(g.querySelectorAll('.condition-sources tspan'), bounds),
        frame: bounds(g.querySelector('.text-base')),
        condition: bounds(g.querySelector('[data-field=text]')),
      }
    })
    expect(lines.length).toBeGreaterThan(1)
    expect(lines[0].y).toBeGreaterThan(condition.y + condition.height)
    for (const line of lines) {
      expect(line.x).toBeGreaterThanOrEqual(9)
      expect(Math.abs(frame.width - (line.x + line.width) - 10)).toBeLessThan(2)
    }
    const last = lines.at(-1)
    expect(frame.height - (last.y + last.height)).toBeGreaterThan(3)
    expect(frame.height - (last.y + last.height)).toBeLessThan(11)
  }
  await checkLayout()
  await click(page, 'Export')
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await pending).path(), 'utf8'))
  await checkLayout()
})
