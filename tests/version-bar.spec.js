import { test, expect } from '@playwright/test'
import { fixture, seedCanvas } from './fixtures.js'

test.use({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Shanghai' })

const draft = 'Working draft'
const first = 'V01 2026-07-08'
const second = 'V02 2026-07-08'
const third = 'V03 2026-07-08'
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const field = (scope, name) => scope.getByLabel(name, { exact: true })
const tab = (page, name) => page.getByRole('tab', { name, exact: true })
const bar = (page) => page.getByRole('tablist')
const item = (page, name) => page.getByRole('menuitem', { name, exact: true })
const history = (page) => page.getByRole('dialog', { name: 'Version history', exact: true })
const state = (page) => page.locator('svg.drawing [data-state=n0]')

async function expectActive(page, name, stateName) {
  await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true')
  await expect(bar(page).getByRole('tab', { selected: true })).toHaveCount(1)
  if (stateName) await expect(state(page).locator('.state-name')).toHaveText(stateName)
}

async function addBlank(page, name) {
  await button(page, 'Add version').click()
  await expectActive(page, name)
  await expect(bar(page).getByRole('tab').first()).toHaveAccessibleName(name)
  await expect(page.locator('.empty-board')).toBeVisible()
}

async function duplicate(page, name, stateName) {
  await bar(page).getByRole('tab', { selected: true }).click({ button: 'right' })
  await item(page, 'Duplicate').click()
  await expectActive(page, name, stateName)
  await expect(bar(page).getByRole('tab').first()).toHaveAccessibleName(name)
}

async function renameState(page, text) {
  await state(page).locator('.node-base').click()
  await field(page, 'State name').fill(text)
  await expect(state(page).locator('.state-name')).toHaveText(text)
}

async function context(page, name) {
  await tab(page, name).click({ button: 'right' })
  await expect(item(page, 'Duplicate')).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  // The browser's local date is one day ahead of UTC.
  await page.clock.setFixedTime(new Date('2026-07-08T01:30:00+08:00'))
})

async function openCanvas(page) {
  await seedCanvas(page)
  await page.goto('/')
  await expectActive(page, draft, 'STATE_0')
}

test('旧工程的加号从 V01 开始，创建同一工程下的空白画布并保留原草稿', async ({ page }) => {
  await openCanvas(page)
  const current = () => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
  await expect.poll(async () => (await current()).projectId).toBeTruthy()
  const original = await current()
  await addBlank(page, first)
  await expect.poll(current).toMatchObject({
    projectId: original.projectId,
    name: original.name,
    states: [],
    signals: [],
    transitions: [],
    texts: [],
    groups: [],
    visible: [],
    initial: '',
  })
  await tab(page, draft).click()
  await expectActive(page, draft, 'STATE_0')
  await expect.poll(async () => (await current()).signals).toEqual(original.signals)
})

test('右键复制按当地日期从左插入新版本，版本与工作草稿独立保存，刷新保持选中', async ({ page }) => {
  await openCanvas(page)
  await expect(bar(page).getByRole('tab')).toHaveCount(1)
  const box = await bar(page).boundingBox()
  expect(box.y + box.height).toBeGreaterThan(page.viewportSize().height - 16)
  await renameState(page, 'DRAFT')
  await duplicate(page, first, 'DRAFT')
  await renameState(page, 'MASK_A')
  await duplicate(page, second, 'MASK_A')
  await renameState(page, 'MASK_B')
  await expect(bar(page).getByRole('tab')).toHaveText([second, first, draft])
  await tab(page, first).click()
  await expectActive(page, first, 'MASK_A')
  await renameState(page, 'MASK_A2')
  await tab(page, draft).click()
  await expectActive(page, draft, 'DRAFT')
  await tab(page, second).click()
  await expectActive(page, second, 'MASK_B')
  await page.reload()
  await expectActive(page, second, 'MASK_B')
  await tab(page, first).click()
  await expectActive(page, first, 'MASK_A2')
  await tab(page, draft).click()
  await expectActive(page, draft, 'DRAFT')
})

test('右键不切换画布，直接与当前版本对比，复制读取右键目标的独立内容', async ({ page }) => {
  await openCanvas(page)
  await duplicate(page, first)
  await renameState(page, 'STATE_A')
  await field(page, 'sig_0 output').fill('a_gate')
  await duplicate(page, second)
  await renameState(page, 'STATE_B')
  await field(page, 'sig_0 output').fill('b_gate')
  await context(page, first)
  await expectActive(page, second, 'STATE_B')
  await item(page, 'Compare').click()
  const dialog = history(page)
  await expect(field(dialog, 'Base version').locator('option:checked')).toContainText(first)
  await expect(field(dialog, 'Compare with').locator('option:checked')).toContainText(second)
  await expect(dialog.locator('.version-diff')).toContainText(/a_gate[\s\S]*b_gate/)
  await button(dialog, 'Close').click()
  await expectActive(page, second, 'STATE_B')
  await context(page, first)
  await item(page, 'Duplicate').click()
  await expectActive(page, third, 'STATE_A')
  await expect(bar(page).getByRole('tab')).toHaveText([third, second, first, draft])
  await state(page).locator('.node-base').click()
  await expect(field(page, 'sig_0 output')).toHaveValue('a_gate')
  await renameState(page, 'STATE_COPY')
  await tab(page, first).click()
  await expectActive(page, first, 'STATE_A')
  await context(page, first)
  await expect(item(page, 'Compare')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
})

test('右键改名和星标同步到历史，删除文字为红色，取消删除保留版本，确认删除不复用编号', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Create canvas').click()
  await expectActive(page, first)
  await expect(page.locator('svg.drawing [data-state]')).toHaveCount(0)
  await addBlank(page, second)
  await tab(page, first).click()
  await context(page, second)
  await item(page, 'Rename').click()
  const name = field(page.locator('.version-bar'), 'New version name')
  await name.fill('固定基线')
  await name.press('Enter')
  await context(page, '固定基线')
  await item(page, 'Star').click()
  await expectActive(page, first)
  await button(page, 'Version history').click()
  const dialog = history(page)
  await expect(button(dialog, 'Unstar 固定基线')).toBeVisible()
  await button(dialog, 'Rename 固定基线').click()
  await field(page, 'New version name').fill('候选方案')
  await button(page, 'Rename').click()
  await expect(button(dialog, 'Unstar 候选方案')).toBeVisible()
  await button(dialog, 'Close').click()
  await expect(tab(page, '固定基线')).toHaveCount(0)
  await context(page, '候选方案')
  const remove = item(page, 'Delete')
  const [red, green, blue] = await remove.evaluate((el) => getComputedStyle(el).color.match(/\d+/g).map(Number))
  expect(red).toBeGreaterThan(Math.max(green, blue) + 30)
  await remove.click()
  await button(page, 'Cancel').click()
  await context(page, '候选方案')
  await remove.click()
  await button(page, 'Delete').click()
  await expect(tab(page, '候选方案')).toHaveCount(0)
  await expectActive(page, first)
  await page.reload()
  await expectActive(page, first)
  await addBlank(page, third)
})

test('同名新项目的版本和序号隔离，版本历史里另存的快照可从底栏切换', async ({ page }) => {
  await openCanvas(page)
  await addBlank(page, first)
  const name = fixture.name
  await expect(button(page, 'Project menu')).toHaveText(name)
  await button(page, 'Project menu').click()
  await item(page, 'New project').click()
  await field(page, 'Project name').fill(name)
  await button(page, 'Create').click()
  await expect(state(page)).toHaveCount(0)
  await expect(bar(page).getByRole('tab')).toHaveCount(0)
  await button(page, 'New canvas').click()
  await expectActive(page, first)
  await expect(bar(page).getByRole('tab')).toHaveCount(1)
  await expect(tab(page, draft)).toHaveCount(0)
  await addBlank(page, second)
  await button(page, 'Version history').click()
  const dialog = history(page)
  await field(dialog, 'Version name').fill('从历史创建')
  await button(dialog, 'Save version').click()
  await expect(button(dialog, 'View version 从历史创建')).toBeVisible()
  await button(dialog, 'Close').click()
  await expect(bar(page).getByRole('tab').first()).toHaveAccessibleName('从历史创建')
  await tab(page, '从历史创建').click()
  await expectActive(page, '从历史创建')
  await expect(state(page)).toHaveCount(0)
})

test('从底栏删除当前版本切到相邻版本，从历史删除最后一个版本恢复工作草稿', async ({ page }) => {
  await openCanvas(page)
  await renameState(page, 'ORIGINAL_DRAFT')
  await duplicate(page, first)
  await renameState(page, 'FIRST_DESIGN')
  await duplicate(page, second)
  await renameState(page, 'SECOND_DESIGN')

  await context(page, second)
  await item(page, 'Delete').click()
  await button(page, 'Delete').click()
  await expect(tab(page, second)).toHaveCount(0)
  await expectActive(page, first, 'FIRST_DESIGN')

  await button(page, 'Version history').click()
  const dialog = history(page)
  await button(dialog, 'View version ' + first).click()
  await button(dialog, 'Delete version').click()
  await button(page, 'Delete').click()
  await expect(button(dialog, 'View version ' + first)).toHaveCount(0)
  await button(dialog, 'Close').click()
  await expect(bar(page).getByRole('tab')).toHaveCount(1)
  await expectActive(page, draft, 'ORIGINAL_DRAFT')
  await page.reload()
  await expectActive(page, draft, 'ORIGINAL_DRAFT')
  await duplicate(page, third, 'ORIGINAL_DRAFT')
})

test('切换多个版本后各自保留撤销和重做记录，不跨版本回退', async ({ page }) => {
  await openCanvas(page)
  const undo = button(page, 'Undo')
  const redo = button(page, 'Redo')
  await renameState(page, 'DRAFT_ROOT')
  await duplicate(page, first)
  await expect(undo).toBeDisabled()
  await renameState(page, 'FIRST_EDIT')
  await duplicate(page, second)
  await expect(undo).toBeDisabled()
  await renameState(page, 'SECOND_EDIT')
  await undo.click()
  await expectActive(page, second, 'FIRST_EDIT')
  await expect(undo).toBeDisabled()
  await expect(redo).toBeEnabled()
  await tab(page, first).click()
  await expectActive(page, first, 'FIRST_EDIT')
  await expect(redo).toBeDisabled()
  await undo.click()
  await expectActive(page, first, 'DRAFT_ROOT')
  await tab(page, second).click()
  await expectActive(page, second, 'FIRST_EDIT')
  await redo.click()
  await expectActive(page, second, 'SECOND_EDIT')
  await tab(page, draft).click()
  await expectActive(page, draft, 'DRAFT_ROOT')
  await undo.click()
  await expectActive(page, draft, 'STATE_0')
  await tab(page, first).click()
  await expectActive(page, first, 'DRAFT_ROOT')
  await redo.click()
  await expectActive(page, first, 'FIRST_EDIT')
})

test('在命名版本中备份历史，导入后草稿和当前修改分别保留', async ({ page }) => {
  await openCanvas(page)
  const { readFile } = await import('node:fs/promises')
  await renameState(page, 'DRAFT_COPY')
  await duplicate(page, first)
  await renameState(page, 'VERSION_COPY')
  await button(page, 'Version history').click()
  const dialog = history(page)
  const pending = page.waitForEvent('download')
  await button(dialog, 'Back up history').click()
  const buffer = await readFile(await (await pending).path())
  await button(dialog, 'Close').click()
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'Back up history.json', mimeType: 'application/json', buffer })
  await button(page.getByRole('dialog'), 'Import project').click()
  await expectActive(page, draft, 'DRAFT_COPY')
  await tab(page, first).click()
  await expectActive(page, first, 'VERSION_COPY')
  await duplicate(page, second, 'VERSION_COPY')
  await tab(page, draft).click()
  await expectActive(page, draft, 'DRAFT_COPY')
})

async function openLocalCopy(page) {
  await openCanvas(page)
  // A project imported into a copy can have a different ID from its slot.
  const copy = await page.evaluate((source) => {
    const id = crypto.randomUUID()
    const projectId = crypto.randomUUID()
    const key = 'stateflow.editor.copy.v1.' + id
    const doc = {
      ...source,
      projectId,
      name: 'Original (Copy)',
      states: source.states.slice(0, 1),
      transitions: [],
      texts: [],
    }
    localStorage.setItem(key, JSON.stringify(doc))
    return { id, projectId, key }
  }, fixture)
  await page.goto('/?copy=' + copy.id)
  await expectActive(page, draft, 'STATE_0')
  return copy
}

async function backUpFromMain(page, copy) {
  const { readFile } = await import('node:fs/promises')
  await button(page, 'Project menu').click()
  await item(page, 'Local copies').click()
  await page.getByRole('link', { name: 'Main workspace' }).click()
  await button(page, 'Version history').click()
  await field(history(page), 'Local projects').selectOption(copy.projectId)
  const pending = page.waitForEvent('download')
  await button(history(page), 'Back up history').click()
  return readFile(await (await pending).path())
}

test('从主工作区备份本地副本，干净浏览器能还原最新草稿和独立的 V01', async ({ page, browser }) => {
  const copy = await openLocalCopy(page)
  await duplicate(page, first)
  await tab(page, draft).click()
  await expectActive(page, draft, 'STATE_0')
  await button(page, 'Project menu').click()
  await item(page, 'Rename').click()
  await field(page, 'Project name').fill('Latest copy')
  await button(page.getByRole('dialog'), 'Save').click()
  await state(page).locator('.node-base').hover()
  await page.locator('[data-source="n0"][data-quick-add="bottom"]').click()
  await expect(page.locator('svg.drawing [data-state]')).toHaveCount(2)
  const buffer = await backUpFromMain(page, copy)
  const archive = JSON.parse(buffer)
  expect(archive.project).toMatchObject({ name: 'Latest copy', projectId: copy.projectId })
  expect(archive.project.states).toHaveLength(2)
  expect(archive.project.transitions).toHaveLength(1)
  expect(archive.versions).toHaveLength(1)
  expect(archive.versions[0].doc.states).toHaveLength(1)
  const fresh = await browser.newPage()
  try {
    await fresh.goto(page.url())
    await fresh
      .locator('input[type=file]')
      .setInputFiles({ name: 'History.json', mimeType: 'application/json', buffer })
    await button(fresh.getByRole('dialog'), 'Import project').click()
    await expectActive(fresh, draft, 'STATE_0')
    await expect(button(fresh, 'Project menu')).toHaveText('Latest copy')
    await expect(fresh.locator('svg.drawing [data-state]')).toHaveCount(2)
    await expect(fresh.locator('svg.drawing [data-edge]')).toHaveCount(1)
    await tab(fresh, first).click()
    await expectActive(fresh, first, 'STATE_0')
    await expect(button(fresh, 'Project menu')).toHaveText('Original (Copy)')
    await expect(fresh.locator('svg.drawing [data-state]')).toHaveCount(1)
    await expect(fresh.locator('svg.drawing [data-edge]')).toHaveCount(0)
  } finally {
    await fresh.close()
  }
})

test('副本正在编辑命名版本，备份只更新对应版本，遇到同 ID 的多个草稿中止', async ({ page }) => {
  const copy = await openLocalCopy(page)
  await renameState(page, 'DRAFT')
  await duplicate(page, first)
  // Simulate a version autosave that has reached localStorage but not IndexedDB.
  await page.evaluate((key) => {
    const current = JSON.parse(localStorage.getItem(key))
    current.states[0].name = 'LIVE_VERSION'
    current._fileToken = 'do-not-export'
    localStorage.setItem(key, JSON.stringify(current))
  }, copy.key)
  const archive = JSON.parse(await backUpFromMain(page, copy))
  expect(archive.project.states[0].name).toBe('DRAFT')
  expect(archive.versions[0].doc.states[0].name).toBe('LIVE_VERSION')
  expect(archive.versions[0].doc).not.toHaveProperty('_fileToken')
  await page.evaluate((key) => {
    localStorage.setItem('stateflow.editor.copy.v1.' + crypto.randomUUID(), localStorage.getItem(key))
  }, copy.key)
  await button(history(page), 'Back up history').click()
  await expect(history(page).getByRole('alert')).toContainText('Could not verify the latest draft')
})

test('工作区被替换后，历史备份需明确选择仅备份已保存版本', async ({ page }) => {
  const { readFile } = await import('node:fs/promises')
  await openCanvas(page)
  await duplicate(page, first)
  await renameState(page, 'LAST_VERSION')
  await tab(page, draft).click()
  await expectActive(page, draft, 'STATE_0')
  const id = await page.evaluate(
    () => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')).projectId,
  )
  await button(page, 'Project menu').click()
  await item(page, 'New project').click()
  await field(page, 'Project name').fill('Replacement')
  await button(page, 'Create').click()
  await button(page, 'Version history').click()
  await field(history(page), 'Local projects').selectOption(id)
  await button(history(page), 'Back up history').click()
  await expect(history(page).getByRole('alert')).toContainText('No local draft was found')
  const pending = page.waitForEvent('download')
  await button(history(page), 'Back up versions only').click()
  const data = JSON.parse(await readFile(await (await pending).path()))
  expect(data.project.states[0].name).toBe('LAST_VERSION')
  expect(data.versions[0].doc).toEqual(data.project)
})

test('加载中的命名版本失去工作区后，延迟恢复不能覆盖较新的版本快照', async ({ page }) => {
  await openCanvas(page)
  await duplicate(page, first)
  await renameState(page, 'CURRENT_VERSION')
  await tab(page, draft).click()
  await expectActive(page, draft, 'STATE_0')
  await tab(page, first).click()
  await expectActive(page, first, 'CURRENT_VERSION')
  await page.addInitScript(() => {
    // The initial read sees a stale page. The next read, inside the repair
    // transaction, sees the other tab's more recent autosave.
    const original = Storage.prototype.getItem
    Storage.prototype.getItem = function (key) {
      const raw = original.call(this, key)
      if (key !== 'stateflow.editor.project.v1') return raw
      Storage.prototype.getItem = original
      const data = JSON.parse(raw)
      data.states[0].name = 'STALE_VERSION'
      return JSON.stringify(data)
    }
  })
  await page.reload()
  await expectActive(page, first, 'STALE_VERSION')
  await tab(page, draft).click()
  await expectActive(page, draft, 'STATE_0')
  await tab(page, first).click()
  await expectActive(page, first, 'CURRENT_VERSION')
})
