import { test, expect } from '@playwright/test'
import { sections } from '../src/helpTopics.js'

const dialog = (page) => page.getByRole('dialog')
const choose = (page, name) => dialog(page).getByRole('button', { name, exact: true }).click()
const active = (page) => dialog(page).locator('nav [aria-current="location"]')

test('each category lists the same tasks as its article in both languages', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Project menu' }).click()
  await page.getByRole('menuitem', { name: /^Help/ }).click()
  const guide = dialog(page)
  for (const lang of [0, 1]) {
    if (lang) await choose(page, '简体中文')
    for (const group of sections) {
      await guide
        .getByRole('navigation')
        .getByRole('button', { name: group.title[lang], exact: true })
        .click()
      const titles = group.topics.map((topic) => topic.title[lang])
      await expect(guide.locator('.guide-links button')).toHaveText(titles)
      await expect(guide.locator('article h3')).toHaveText(titles)
      await expect(guide.locator('article h3').first()).toBeInViewport()
    }
  }
})

test('Help starts in English and switches languages without losing the topic or changing the project', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Add state', exact: true }).click()
  const design = () => page.evaluate(() => localStorage.getItem('stateflow.editor.project.v1'))
  await expect.poll(design).toBeTruthy()
  const before = await design()
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await expect(dialog(page)).toHaveAccessibleName('SM Board Help')
  await choose(page, 'FSM Lint & encoding')
  await choose(page, 'Resolve priority warnings')
  await expect(active(page)).toHaveText('Resolve priority warnings')
  await choose(page, '简体中文')
  await expect(active(page)).toHaveText('排查优先级遮蔽')
  await expect(dialog(page).getByRole('heading', { name: '排查优先级遮蔽' })).toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await expect.poll(design).toBe(before)
  await page.reload()
  await page.locator('svg.drawing').waitFor()
  await page.keyboard.press('?')
  await expect(dialog(page)).toHaveAccessibleName('SM Board 帮助')
})

test('Help searches both languages, opens a result and clears a failed search with Escape', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Add state', exact: true }).waitFor()
  await page.keyboard.press('?')
  const input = dialog(page).getByRole('textbox')
  await page.keyboard.press('/')
  await expect(input).toBeFocused()
  await input.fill('行为差异')
  await expect(dialog(page).locator('.guide-result').first()).toContainText(
    'Compare behavior across versions',
  )
  await input.press('Enter')
  await expect(active(page)).toHaveText('Compare behavior across versions')
  await choose(page, '简体中文')
  await input.fill('Mark Changes')
  await dialog(page).locator('.guide-result').filter({ hasText: '区分 set 和 keep' }).click()
  await expect(active(page)).toHaveText('区分 set 和 keep')
  await expect(dialog(page).getByRole('heading', { name: '区分 set 和 keep' })).toBeInViewport()
  await input.fill('missing-topic-999')
  await expect(dialog(page).getByRole('article')).toContainText('未找到相关内容')
  await input.press('Escape')
  await expect(input).toHaveValue('')
  await expect(active(page)).toHaveText('区分 set 和 keep')
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
})

test('narrow Help lets readers expand a category and pick a topic without horizontal scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 734 })
  await page.addInitScript(() => localStorage.setItem('stateflow.theme', 'dark'))
  await page.goto('/')
  await page.locator('.empty-board').waitFor()
  await page.keyboard.press('?')
  await expect(dialog(page).getByRole('textbox')).toHaveValue('')
  await expect(dialog(page).getByRole('textbox')).not.toBeFocused()
  const contents = dialog(page).locator('.guide-menu')
  await contents.click()
  await choose(page, 'Transitions & routing')
  await choose(page, 'Choose which states respond')
  const article = dialog(page).getByRole('article')
  await expect(article.getByRole('heading', { name: 'Choose which states respond' })).toBeInViewport()
  await expect(article).toContainText('From all following states')
  await choose(page, '简体中文')
  await expect(article.getByRole('heading', { name: '选择全局条件的来源状态' })).toBeInViewport()
  expect(await article.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await contents.click()
  await choose(page, '键盘与鼠标')
  await choose(page, '编辑与保存')
  await expect(article).toContainText('Ctrl')
  await expect(article.getByRole('heading', { name: '编辑与保存' })).toBeInViewport()
  expect(await article.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})
