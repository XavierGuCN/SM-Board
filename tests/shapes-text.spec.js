import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.use({ viewport: { width: 1440, height: 900 } })

const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
const field = (page, name) => page.getByLabel(name, { exact: true })
const state = (page, id) => page.locator(`svg.drawing [data-state="${id}"]`)
const note = (page) => page.locator('svg.drawing .note-box[data-text]')
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
const formatted = { role: 'note', text: '启动阶段\n确认供电', bold: true, align: 'center', border: 'solid' }

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(state(page, 'idle')).toBeVisible()
})

async function placeNote(page) {
  for (let i = 0; i < 3; i++) await click(page, '缩小')
  await click(page, '文本框 (B)')
  await page.locator('svg.drawing').click({ position: { x: 125, y: 350 } })
  await expect(note(page)).toBeVisible()
  await field(page, '文本内容').fill(formatted.text)
  await field(page, '文本内容').blur()
  return note(page)
}

async function formatNote(page) {
  for (const name of ['加粗', '居中对齐', '实线边框']) await click(page, name)
  await expect
    .poll(async () => (await saved(page)).texts.find((t) => t.role === 'note'))
    .toMatchObject(formatted)
}

async function download(page, format) {
  await click(page, '导出')
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: format }).click()
  const file = await pending
  return readFile(await file.path(), 'utf8')
}

test('八种外形使用不同轮廓，切换和撤销保留编号、名称、颜色、备注、输出及转移', async ({ page }) => {
  const run = state(page, 'run')
  await run.click()
  await click(page, '雾蓝色')
  const before = await saved(page)
  const { code, name, note, values, tint } = before.states.find((s) => s.id === 'run')
  const shapes = {
    矩形: 'rect',
    圆角矩形: 'rounded',
    胶囊形: 'capsule',
    六边形: 'hexagon',
    圆形: 'circle',
    双圆形: 'doubleCircle',
    椭圆形: 'ellipse',
    菱形: 'diamond',
  }
  const outlines = new Set()
  for (const [label, shape] of Object.entries(shapes)) {
    await click(page, label)
    await expect(run).toHaveAttribute('data-shape', shape)
    const base = run.locator('.node-base')
    await expect(base).toHaveAttribute('stroke', tint)
    outlines.add(await base.evaluate((el) => el.getTotalLength().toFixed(2)))
    await expect(run.locator('.state-code')).toHaveText(code)
    await expect(run.locator('.state-name')).toHaveText(name)
    await expect(run.locator('text', { hasText: note })).toBeVisible()
    await expect(run.locator('.output')).toHaveCount(before.visible.length)
    await expect(state(page, 'idle')).toHaveAttribute('data-shape', 'rect')
  }
  expect(outlines.size).toBe(8)
  await click(page, '撤销')
  await expect(run).toHaveAttribute('data-shape', 'ellipse')
  await click(page, '重做')
  await page.reload()
  await expect(run).toHaveAttribute('data-shape', 'diamond')
  const after = await saved(page)
  expect(after.states.find((s) => s.id === 'run')).toMatchObject({
    shape: 'diamond',
    code,
    name,
    note,
    values,
    tint,
  })
  expect(after.transitions).toEqual(before.transitions)
})

test('普通文本框独立于状态与信号，刷新保留多行内容和格式，删除后可撤销', async ({ page }) => {
  const before = await saved(page)
  const box = await placeNote(page)
  await formatNote(page)
  await expect(box.locator('[data-port], .port, .output, .state-code, image, use, svg')).toHaveCount(0)
  await expect(page.locator('svg.drawing .global-box')).toHaveCount(1)
  const after = await saved(page)
  expect(after.states.map((s) => s.id)).toEqual(before.states.map((s) => s.id))
  expect(after.signals).toEqual(before.signals)
  expect(after.transitions).toEqual(before.transitions)
  await page.reload()
  await expect(box).toBeVisible()
  expect((await box.locator('text').allTextContents()).join('')).toBe(formatted.text.replace('\n', ''))
  await expect(box.locator('text').first()).toHaveCSS('font-weight', /^[6-9]\d{2}$/)
  await box.click()
  await expect(field(page, '文本内容')).toHaveValue(formatted.text)
  await click(page, '删除文本框')
  await expect(box).toHaveCount(0)
  await expect(page.locator('svg.drawing [data-text=emergency]')).toBeVisible()
  await click(page, '撤销')
  await expect(box).toBeVisible()
  expect((await saved(page)).texts).toEqual(after.texts)
})

test('普通文本框不能作为转移的起点或终点，也不出现在转移属性选项中', async ({ page }) => {
  const before = await saved(page)
  const box = await placeNote(page)
  const id = await box.getAttribute('data-text')
  const idle = state(page, 'idle')
  for (const pair of [
    [box, idle],
    [idle, box],
  ]) {
    await click(page, '添加转移 (T)')
    for (const target of pair) {
      await target.click()
      if (target === box) await expect(page.locator('.toast')).toContainText(/文本|注释|转移|连接/)
    }
    await page.keyboard.press('Escape')
    await expect(page.locator('svg.drawing [data-edge]')).toHaveCount(before.transitions.length)
    expect((await saved(page)).transitions).toEqual(before.transitions)
  }
  await page.locator('svg.drawing [data-edge=e0] .edge-condition').click()
  for (const name of ['起始状态', '目标状态']) {
    const select = field(page, name)
    await expect(select).toBeVisible()
    await expect(select.locator(`option[value="${id}"]`)).toHaveCount(0)
  }
  await expect(field(page, '起始状态').locator('option[value=emergency]')).toHaveCount(1)
})

test('SVG 与项目文件保留外形和文本，信号 CSV 不包含独立文本，JSON 可导回', async ({ page }) => {
  const box = await placeNote(page)
  await formatNote(page)
  const run = state(page, 'run')
  await run.click()
  await click(page, '六边形')
  const svg = await download(page, /SVG/)
  expect(svg).toContain('data-shape="hexagon"')
  expect(svg).toContain('启动阶段')
  expect(svg).toContain('确认供电')
  const csv = await download(page, /CSV/)
  expect(csv).toContain('RUNNING')
  expect(csv).not.toContain('启动阶段')
  const json = await download(page, /JSON/)
  const project = JSON.parse(json)
  expect(project.states.find((s) => s.id === 'run').shape).toBe('hexagon')
  expect(project.texts.find((t) => t.role === 'note')).toMatchObject(formatted)
  await click(page, '矩形')
  await box.click()
  await click(page, '删除文本框')
  await expect(box).toHaveCount(0)
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'shapes.json', mimeType: 'application/json', buffer: Buffer.from(json) })
  await click(page, '确认导入项目')
  await expect(run).toHaveAttribute('data-shape', 'hexagon')
  await expect(box).toBeVisible()
  expect((await saved(page)).texts.find((t) => t.role === 'note')).toMatchObject(formatted)
})

test('多选批量切换双圆形，保留状态间距和转移端点，撤销可恢复原形状', async ({ page }) => {
  const idle = state(page, 'idle'),
    check = state(page, 'check')
  const dimensions = async () =>
    page.evaluate(() => {
      const r = (id) => document.querySelector('[data-state="' + id + '"] .node-base').getBoundingClientRect()
      const a = r('idle'),
        b = r('check')
      const path = document.querySelector('[data-edge=e0] .edge-line')
      const at = (length) => path.getPointAtLength(length).matrixTransform(path.getScreenCTM())
      const zoom = path.getScreenCTM().a
      return {
        gap: (b.top - a.bottom) / zoom,
        start: (at(0).y - a.bottom) / zoom,
        end: (b.top - at(path.getTotalLength()).y) / zoom,
      }
    })
  const before = await dimensions()
  await idle.click()
  await check.click({ modifiers: ['Shift'] })
  await click(page, '双圆形')
  for (const selected of [idle, check]) {
    await expect(selected).toHaveAttribute('data-shape', 'doubleCircle')
    const frame = await selected
      .locator('.node-base')
      .evaluate((n) => n.getBBox().toJSON?.() || { w: n.getBBox().width, h: n.getBBox().height })
    expect(frame.width ?? frame.w).toEqual(frame.height ?? frame.h)
  }
  const after = await dimensions()
  expect(after.gap).toBeCloseTo(before.gap, 1)
  expect(after.start).toBeCloseTo(0, 1)
  expect(after.end).toBeCloseTo(3, 1)
  await click(page, '撤销')
  await expect(idle).toHaveAttribute('data-shape', 'rect')
  await expect(check).toHaveAttribute('data-shape', 'rect')
})

test('快捷键添加文本框，自由移动和改变字号宽度不会挤动状态，G 添加全局条件', async ({ page }) => {
  const before = await saved(page)
  await page.keyboard.press('b')
  // Use the actual gap, independent of camera framing and initial markers.
  const upper = await state(page, 'lock').locator('.node-base').boundingBox()
  const lower = await state(page, 'fault').locator('.node-base').boundingBox()
  await page.mouse.click(upper.x + 36, (upper.y + upper.height + lower.y) / 2)
  const box = note(page)
  await field(page, '文本内容').fill('流程说明')
  await field(page, '字号').fill('28')
  await field(page, '文本框宽度').fill('320')
  await field(page, '文本框宽度').blur()
  await expect(box.locator('.note-base')).toHaveAttribute('width', '320')
  const original = await box.getAttribute('transform')
  const r = await box.boundingBox()
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
  await page.mouse.down()
  await page.mouse.move(r.x + r.width / 2 + 105, r.y + r.height / 2 - 46, { steps: 5 })
  await page.mouse.up()
  await expect(box).not.toHaveAttribute('transform', original)
  const edited = await saved(page)
  expect(edited.states).toEqual(before.states)
  expect(edited.texts.find((t) => t.role === 'note')).toMatchObject({ fontSize: 28, width: 320 })
  await page.keyboard.press('g')
  await page.locator('svg.drawing').click({ position: { x: 340, y: 590 } })
  await expect(page.locator('.global-box')).toHaveCount(2)
  await expect(field(page, '全局跳转条件')).toBeFocused()
})
