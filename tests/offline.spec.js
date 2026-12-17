import { test, expect } from '@playwright/test'
import { seedCanvas } from './fixtures.js'

test('构建版的独立 HTML 包含完整项目，断网后可以编辑和存储', async ({ page }) => {
  await seedCanvas(page)
  await page.goto('/')
  await page.getByRole('button', { name: '夜间主题' }).click()
  await page.locator('[data-state=n2]').click()
  const note = '更新备注 <3 </title> & "sig_2"'
  const field = page.getByLabel('状态备注', { exact: true })
  await field.fill(note)
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const link = page.getByRole('menuitem', { name: /离线应用/ })
  test.skip((await link.count()) === 0, '仅构建版提供单文件下载')
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
  const path = await download.path()
  // Serve the downloaded bytes from memory with the browser network disabled.
  await page.context().setOffline(true)
  const local = 'http://localhost/offline.html'
  await page.route(local, (r) => r.fulfill({ path, contentType: 'text/html; charset=utf-8' }))
  await page.goto(local)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.locator('[data-state=n2]').click()
  await expect(field).toHaveValue(note)
  await field.fill('离线编辑')
  await field.blur()
  await page.reload()
  await page.locator('[data-state=n2]').click()
  await expect(field).toHaveValue('离线编辑')
})
