import { test, expect } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 } })

const state = (page, id) => page.locator(`svg.drawing [data-state="${id}"]`)
const box = (page, id) => page.locator(`svg.drawing [data-text="${id}"]`)
const button = (page, name) => page.getByRole('button', { name, exact: true })
const target = (page) => page.getByLabel('锚定目标', { exact: true })
const savedTexts = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')).texts)

// Canvas coordinates stay comparable when the viewport refits after a reload.
const position = (node) =>
  node.evaluate((el) => {
    const { e, f } = el.transform.baseVal.getItem(0).matrix
    return { x: e, y: f }
  })

async function offset(text, owner) {
  const t = await position(text)
  const s = await position(owner)
  return { dx: t.x - s.x, dy: t.y - s.y }
}

async function drag(page, node, dx, dy) {
  const r = await node.boundingBox()
  const x = r.x + r.width / 2
  const y = r.y + r.height / 2
  const before = await position(node)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => position(node)).not.toEqual(before)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(state(page, 'pause')).toBeVisible()
  for (let i = 0; i < 3; i++) await button(page, '缩小').click()
})

for (const [tool, field, content] of [
  ['文本框 (B)', '文本内容', '保持制动'],
  ['全局条件 (G)', '全局跳转条件', 'reset == 1'],
]) {
  test(`${tool} 默认锚定最近状态，拖动修改偏移，更换目标和解除锚定时位置不跳动`, async ({ page }) => {
    const owner = state(page, 'pause')
    const next = state(page, 'slow')
    const r = await owner.boundingBox()
    await button(page, tool).click()
    await page.mouse.click(r.x + r.width + 110, r.y + r.height / 2)
    const input = page.getByLabel(field, { exact: true })
    await input.fill(content)
    await input.blur()
    await expect(button(page, '锚定状态')).toHaveAttribute('aria-pressed', 'true')
    await expect(target(page)).toHaveValue('pause')
    const text = page.locator('svg.drawing [data-text]').filter({ hasText: content })

    await drag(page, text, 17, -23)
    const adjusted = await offset(text, owner)
    await drag(page, owner, -29, 15)
    expect(await offset(text, owner)).toEqual(adjusted)
    await page.reload()
    expect(await offset(text, owner)).toEqual(adjusted)

    await text.click()
    const before = await position(text)
    await target(page).selectOption('slow')
    await expect(target(page)).toHaveValue('slow')
    expect(await position(text)).toEqual(before)
    const reassigned = await offset(text, next)
    await drag(page, next, -25, 11)
    expect(await offset(text, next)).toEqual(reassigned)

    await text.click()
    const fixed = await position(text)
    await button(page, '自由模式').click()
    await expect(button(page, '自由模式')).toHaveAttribute('aria-pressed', 'true')
    expect(await position(text)).toEqual(fixed)
    await page.reload()
    await drag(page, next, 21, 14)
    expect(await position(text)).toEqual(fixed)
    await text.click()
    await button(page, '锚定状态').click()
    await expect(target(page)).toHaveValue(/^(pause|slow)$/)
    expect(await position(text)).toEqual(fixed)
  })
}

test('旧项目全局条件默认锚定跳转目标，删除目标保留当前位置，撤销重做恢复锚定与转移', async ({ page }) => {
  const emergency = box(page, 'emergency')
  const fault = state(page, 'fault')
  const edge = page.locator('svg.drawing [data-edge=e12]')
  await emergency.click()
  await expect(target(page)).toHaveValue('fault')
  const initial = await offset(emergency, fault)
  await drag(page, fault, 28, 12)
  expect(await offset(emergency, fault)).toEqual(initial)
  const fixed = await position(emergency)
  await fault.click()
  await button(page, '删除状态').click()
  await expect(fault).toHaveCount(0)
  await expect(edge).toHaveCount(0)
  expect(await position(emergency)).toEqual(fixed)
  await emergency.click()
  await expect(button(page, '自由模式')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '撤销').click()
  await expect(edge).toBeVisible()
  await expect(target(page)).toHaveValue('fault')
  expect(await offset(emergency, fault)).toEqual(initial)
  await button(page, '重做').click()
  await page.reload()
  expect(await position(emergency)).toEqual(fixed)
  expect((await savedTexts(page)).find((t) => t.id === 'emergency').anchor).toBeNull()
})

test('状态备注支持框内、锚定与自由位置，外置后保留编辑和全局显示控制', async ({ page }) => {
  const pause = state(page, 'pause')
  const inline = pause.locator('text', { hasText: '暂停并保持制动' })
  await pause.click()
  await expect(inline).toBeVisible()
  await button(page, '锚定状态').click()
  await expect(inline).toHaveCount(0)
  const external = (await savedTexts(page)).find((t) => t.noteFor === 'pause')
  expect(external).toMatchObject({ role: 'note', anchor: { id: 'pause' } })
  const note = box(page, external.id)
  await expect(note).toContainText('暂停并保持制动')
  await pause.click()
  await page.locator('#note').fill('等待恢复')
  await expect(note).toContainText('等待恢复')
  await button(page, '返回显示设置').click()
  const toggle = page.getByRole('switch', { name: '状态备注' })
  await toggle.click()
  await expect(note).toBeHidden()
  await toggle.click()
  await expect(note).toBeVisible()
  await page.reload()
  await pause.click()
  const fixed = await position(note)
  await button(page, '自由模式').click()
  await drag(page, pause, -28, 18)
  expect(await position(note)).toEqual(fixed)
  await pause.click()
  await button(page, '框内').click()
  await expect(note).toHaveCount(0)
  await expect(pause.locator('text', { hasText: '等待恢复' })).toBeVisible()
  expect((await savedTexts(page)).some((t) => t.noteFor === 'pause')).toBe(false)
})

test('多列示例中标注跟随 S4 跨列移动，侧方全局条件跟随 S1 中心，自由模式保留坐标', async ({ page }) => {
  await button(page, '项目菜单').click()
  await page.getByRole('menuitem', { name: '载入多列示例' }).click()
  await button(page, '确认载入多列示例').click()
  const source = state(page, 'branch1')
  const right = state(page, 'branch4')
  const caption = box(page, 'caption')
  const reset = box(page, 'reset')
  const original = await position(caption)
  const aligned = await offset(caption, right)
  const top = await position(reset)
  const resetOffset = await offset(reset, source)
  const signal = button(page, '切换此状态的 speed_ref 显示')
  await source.click()
  await signal.click()
  expect((await position(caption)).y).toBe(original.y + 28)
  expect(await offset(caption, right)).toEqual(aligned)
  expect((await position(reset)).y).toBe(top.y + 14)
  await caption.click()
  await expect(target(page)).toHaveValue('branch4')
  await expect(page.locator('[data-anchor-target="branch4"]')).toHaveCount(1)
  await button(page, '自由模式').click()
  await source.click()
  await signal.click()
  expect((await position(caption)).y).toBe(original.y + 28)
  expect(await position(reset)).toEqual(top)
  await page.reload()
  expect((await position(caption)).y).toBe(original.y + 28)
  await button(page, '纵向布局').click()
  expect((await position(caption)).y).toBe(original.y + 28)
  expect(await offset(reset, source)).toEqual(resetOffset)
})

test('从外置备注编辑内容，收回框内并重新加载仍保留修改', async ({ page }) => {
  const idle = state(page, 'idle')
  await idle.click()
  await button(page, '锚定状态').click()
  await button(page, '设置备注样式').click()
  await page.getByLabel('文本内容', { exact: true }).fill('确认启动信号')
  await button(page, '收回框内').click()
  await expect(idle).toContainText('确认启动信号')
  await page.reload()
  await expect(idle).toContainText('确认启动信号')
  await expect(page.locator('.note-box')).toHaveCount(0)
})
