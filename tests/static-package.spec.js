import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { parseProject } from '../src/files.js'

test('静态网站在浏览器内打包，项目数据不离开本机，解压后可离线编辑', async ({ page, context }) => {
  test.skip(!process.env.SM_BOARD_STATIC, '仅用于 npm run build:cloudflare 的生产构建')
  const project = {
    projectId: 'local-zip-test',
    name: '静态打包测试',
    initial: 'start',
    signals: [{ id: 'led', name: 'led_en', width: 1, description: '', defaultValue: '0' }],
    states: [
      {
        id: 'start',
        name: 'LOCAL_ONLY',
        note: '测试 <&> "打包"',
        x: 0,
        y: 0,
        values: { led: "1'b1\n&& enabled" },
      },
    ],
    transitions: [{ id: 'loop', from: 'start', to: 'start', label: 'test_ready' }],
  }
  await page.addInitScript((doc) => {
    if (location.search.startsWith('?pack='))
      localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc))
  }, project)

  // Only the export page and the clean, same-origin editor HTML may be requested.
  const requests = []
  context.on('request', (req) => {
    if (/^https?:/.test(req.url()))
      requests.push([req.method(), req.url(), req.postData(), req.headers().referer || undefined])
  })
  await page.goto('/?pack=' + encodeURIComponent(project.name))
  await page.getByRole('button', { name: 'Create ZIP' }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download ZIP', exact: true }).click()
  const download = await pending
  expect(download.suggestedFilename()).toBe(project.name + '.zip')
  expect(download.url()).toMatch(/^blob:/)
  expect(requests).toEqual([
    ['GET', page.url(), null, undefined],
    ['GET', new URL('./', page.url()).href, null, undefined],
  ])
  const zip = unzipSync(await readFile(await download.path()))
  const json = project.name + '.json'
  const html = project.name + '-SM Board.html'
  expect(Object.keys(zip).sort()).toEqual([json, html].sort())
  const expected = parseProject(JSON.stringify(project))
  expect(JSON.parse(strFromU8(zip[json]))).toEqual(expected)

  // Load the extracted HTML from memory with networking disabled.
  await context.setOffline(true)
  const offline = 'http://localhost/offline-project.html'
  await page.route(offline, (route) =>
    route.fulfill({ body: Buffer.from(zip[html]), contentType: 'text/html; charset=utf-8' }),
  )
  await page.goto(offline)
  const encoded = await page.locator('meta[name="stateflow-data"]').getAttribute('content')
  expect(JSON.parse(decodeURIComponent(encoded))).toEqual(expected)
  const state = page.locator('svg.drawing [data-state="start"]')
  await expect(state.locator('.state-name')).toHaveText('LOCAL_ONLY')
  await state.locator('.node-base').click()
  await page.getByLabel('State name', { exact: true }).fill('EDITED_OFFLINE')
  await expect(state.locator('.state-name')).toHaveText('EDITED_OFFLINE')
})
