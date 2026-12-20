import { test, expect } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 } })

const state = (page, id) => page.locator(`svg.drawing [data-state="${id}"]`)
const box = (page, id) => page.locator(`svg.drawing [data-text="${id}"]`)
const button = (page, name) => page.getByRole('button', { name, exact: true })
const target = (page) => page.getByLabel('Anchor to', { exact: true })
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

async function openBoard(page, withCaption = false) {
  const doc = {
    name: '锚定测试',
    states: [
      [0, 0],
      [0, 225],
      [380, 225],
    ].map(([x, y], i) => ({
      id: 's' + (i + 1),
      code: 'S' + (i + 1),
      name: '状态' + (i + 1),
      x,
      y,
      note: '备注' + (i + 1),
      values: {},
    })),
    initial: 's1',
    signals: ['signal_1', 'signal_2'].map((id) => ({
      id,
      name: id,
      width: 1,
      description: '',
      defaultValue: '0',
    })),
    visible: ['signal_1'],
    texts: [{ id: 'condition', role: 'global', text: '条件一', x: 380, y: 0 }],
    transitions: [{ id: 'edge', from: 'condition', to: 's1', label: '' }],
  }
  if (withCaption) doc.texts.push({ id: 'caption', role: 'note', text: '标注', x: 620, y: 225 })
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await expect(state(page, 's3')).toBeVisible()
  for (let i = 0; i < 3; i++) await button(page, 'Zoom out').click()
}

for (const [tool, field, content] of [
  ['Text box (B)', 'Text content', '新文本'],
  ['Global condition (G)', 'Global condition', '条件二'],
]) {
  test(`${tool} 默认锚定最近状态，拖动修改偏移，更换目标和解除锚定时位置不跳动`, async ({ page }) => {
    await openBoard(page)
    const owner = state(page, 's3')
    const next = state(page, 's2')
    const r = await owner.boundingBox()
    await button(page, tool).click()
    await page.mouse.click(r.x + r.width + 110, r.y + r.height / 2)
    const input = page.getByLabel(field, { exact: true })
    await input.fill(content)
    await input.blur()
    await expect(button(page, 'Anchored')).toHaveAttribute('aria-pressed', 'true')
    await expect(target(page)).toHaveValue('s3')
    const text = page.locator('svg.drawing [data-text]').filter({ hasText: content })

    await drag(page, text, 17, -23)
    const adjusted = await offset(text, owner)
    await drag(page, owner, -29, 15)
    expect(await offset(text, owner)).toEqual(adjusted)
    await page.reload()
    expect(await offset(text, owner)).toEqual(adjusted)

    await text.click()
    const before = await position(text)
    await target(page).selectOption('s2')
    await expect(target(page)).toHaveValue('s2')
    expect(await position(text)).toEqual(before)
    const reassigned = await offset(text, next)
    await drag(page, next, -25, 11)
    expect(await offset(text, next)).toEqual(reassigned)

    await text.click()
    const fixed = await position(text)
    await button(page, 'Free').click()
    await expect(button(page, 'Free')).toHaveAttribute('aria-pressed', 'true')
    expect(await position(text)).toEqual(fixed)
    await page.reload()
    await drag(page, next, 21, 14)
    expect(await position(text)).toEqual(fixed)
    await text.click()
    await button(page, 'Anchored').click()
    await expect(target(page)).toHaveValue(/^(s3|s2)$/)
    expect(await position(text)).toEqual(fixed)
  })
}

test('旧项目全局条件默认锚定跳转目标，删除目标保留当前位置，撤销重做恢复锚定与转移', async ({ page }) => {
  await openBoard(page)
  const condition = box(page, 'condition')
  const destination = state(page, 's1')
  const edge = page.locator('svg.drawing [data-edge=edge]')
  await condition.click()
  await expect(target(page)).toHaveValue('s1')
  const initial = await offset(condition, destination)
  await drag(page, destination, 28, 12)
  expect(await offset(condition, destination)).toEqual(initial)
  const fixed = await position(condition)
  await destination.click()
  await button(page, 'Delete state').click()
  await expect(destination).toHaveCount(0)
  await expect(edge).toHaveCount(0)
  expect(await position(condition)).toEqual(fixed)
  await condition.click()
  await expect(button(page, 'Free')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Undo').click()
  await expect(edge).toBeVisible()
  await expect(target(page)).toHaveValue('s1')
  expect(await offset(condition, destination)).toEqual(initial)
  await button(page, 'Redo').click()
  await page.reload()
  expect(await position(condition)).toEqual(fixed)
  expect((await savedTexts(page)).find((t) => t.id === 'condition').anchor).toBeNull()
})

test('状态备注支持悬浮、锚定与自由位置，外置后保留编辑和全局显示控制', async ({ page }) => {
  await openBoard(page)
  const owner = state(page, 's3')
  const marker = page.locator('[data-comment-state=s3]')
  await owner.click()
  await expect(marker).toBeVisible()
  await expect(owner).not.toContainText('备注3')
  await button(page, 'Anchored').click()
  await expect(marker).toHaveCount(0)
  const external = (await savedTexts(page)).find((t) => t.noteFor === 's3')
  expect(external).toMatchObject({ role: 'note', anchor: { id: 's3' } })
  const note = box(page, external.id)
  await expect(note).toContainText('备注3')
  await owner.click()
  await page.locator('#note').fill('更新后的备注')
  await expect(note).toContainText('更新后的备注')
  await button(page, 'Back to display settings').click()
  const toggle = page.getByRole('switch', { name: 'Show notes' })
  await toggle.click()
  await expect(note).toBeHidden()
  await toggle.click()
  await expect(note).toBeVisible()
  await page.reload()
  await owner.click()
  const fixed = await position(note)
  await button(page, 'Free').click()
  await drag(page, owner, -28, 18)
  expect(await position(note)).toEqual(fixed)
  await owner.click()
  await button(page, 'Hover').click()
  await expect(note).toHaveCount(0)
  await marker.hover()
  await expect(page.getByRole('tooltip')).toContainText('更新后的备注')
  expect((await savedTexts(page)).some((t) => t.noteFor === 's3')).toBe(false)
})

test('多列布局中标注跟随 S3 移动，侧方全局条件跟随 S1 中心，自由模式保留坐标', async ({ page }) => {
  await openBoard(page, true)
  const source = state(page, 's1')
  const right = state(page, 's3')
  const caption = box(page, 'caption')
  const condition = box(page, 'condition')
  const original = await position(caption)
  const aligned = await offset(caption, right)
  const top = await position(condition)
  const conditionOffset = await offset(condition, source)
  const signal = page.getByRole('checkbox', { name: 'signal_2', exact: true })
  await signal.click()
  expect((await position(caption)).y).toBe(original.y + 42)
  // S3 also grows by 28 px. A side anchor follows its centre, 14 px below the old top offset.
  expect(await offset(caption, right)).toEqual({ ...aligned, dy: aligned.dy + 14 })
  expect((await position(condition)).y).toBe(top.y + 14)
  await caption.click()
  await expect(target(page)).toHaveValue('s3')
  await expect(page.locator('[data-anchor-target="s3"]')).toHaveCount(1)
  await button(page, 'Free').click()
  await button(page, 'Back to display settings').click()
  await signal.click()
  expect((await position(caption)).y).toBe(original.y + 42)
  expect(await position(condition)).toEqual(top)
  await page.reload()
  expect((await position(caption)).y).toBe(original.y + 42)
  await button(page, 'Vertical layout').click()
  expect((await position(caption)).y).toBe(original.y + 42)
  expect(await offset(condition, source)).toEqual(conditionOffset)
})

test('从外置备注编辑内容，恢复悬浮并重新加载仍保留修改', async ({ page }) => {
  await openBoard(page)
  const first = state(page, 's1')
  await first.click()
  await button(page, 'Anchored').click()
  await button(page, 'Style note').click()
  await page.getByLabel('Text content', { exact: true }).fill('另一条备注')
  await button(page, 'Show note on hover').click()
  const marker = page.locator('[data-comment-state=s1]')
  await marker.hover()
  await expect(page.getByRole('tooltip')).toContainText('另一条备注')
  await page.reload()
  await first.hover()
  await expect(page.getByRole('tooltip')).toContainText('另一条备注')
  await expect(page.locator('.note-box')).toHaveCount(0)
})
