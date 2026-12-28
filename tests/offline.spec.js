import { test, expect } from '@playwright/test'
import { fixture, seedCanvas } from './fixtures.js'

test('Project menu opens GitHub in a new tab and Export lists only project outputs', async ({
  page,
  context,
}) => {
  await seedCanvas(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Project menu' }).click()
  await expect(page.getByText(/Download source/i)).toHaveCount(0)
  const url = 'https://github.com/XavierGuCN/SM-Board'
  const link = page.getByRole('menuitem', { name: /GitHub/ })
  await expect(link).toHaveAttribute('href', url)
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', /\bnoopener\b/)
  await expect(link).toHaveAttribute('rel', /\bnoreferrer\b/)
  await context.route('https://github.com/**', (route) => route.fulfill({ body: 'SM Board' }))
  const opened = page.waitForEvent('popup')
  await link.click()
  const repo = await opened
  await expect(repo).toHaveURL(url)
  await repo.close()
  await expect(page.getByRole('button', { name: 'Project menu' })).toContainText(fixture.name)

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await expect(page.getByText(/Offline app/i)).toHaveCount(0)
  for (const format of ['SV', 'PNG', 'SVG', 'CSV'])
    await expect(page.getByRole('menu').getByText(format, { exact: true })).toBeVisible()
})

test('兼容旧版独立 HTML 的主题、项目、离线编辑和存储', async ({ page }) => {
  const html = await (await page.request.get('/')).text()
  test.skip(html.includes('/@vite/client'), '仅构建版包含完整的单文件编辑器')
  const note = '更新备注 <3 </title> & "sig_2"'
  const project = structuredClone(fixture)
  project.states[2].note = note
  const encoded = encodeURIComponent(JSON.stringify(project))
  const meta = `<meta name="stateflow-data" data-theme="dark" data-key="legacy" content="${encoded}">`
  const body = html.replace('<head>', '<head>' + meta)
  await page.context().setOffline(true)
  const local = 'http://localhost/offline.html'
  await page.route(local, (r) => r.fulfill({ body, contentType: 'text/html; charset=utf-8' }))
  await page.goto(local)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const field = page.getByLabel('State note', { exact: true })
  await page.locator('[data-state=n2]').click()
  await expect(field).toHaveValue(note)
  await field.fill('离线编辑')
  await field.blur()
  await page.reload()
  await page.locator('[data-state=n2]').click()
  await expect(field).toHaveValue('离线编辑')
})
