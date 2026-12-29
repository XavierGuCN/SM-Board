import { test, expect } from '@playwright/test'
import { fixture } from './fixtures.js'

// Never upload a test project to a deployment, even when TEST_URL was supplied.
test.skip(
  process.env.SM_BOARD_SHARE_LOCAL !== '1' ||
    new URL(process.env.TEST_URL || 'http://localhost').hostname !== '127.0.0.1',
  'Requires the isolated local share Worker.',
)

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const state = (page) => page.locator('[data-state="n3"]')
const zoom = (page) => page.locator('.readout').innerText().then(parseFloat)
const storage = (page) => page.evaluate(() => ({ ...localStorage }))

async function viewProject(page, request) {
  const data = structuredClone(fixture)
  data.showBlocks = 'auto'
  data.groups = [{ id: 'group1', name: '启动', ids: ['n0', 'n1'] }]
  const note = '等待反馈 < 5 & "ready"'
  data.states[3].note = note
  data.states[3].rich = {
    note: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: note, marks: [{ type: 'bold' }] }] }],
    },
  }
  data.transitions[3].label = 'ready &&\n数据 < 9'
  data.transitions[3].note = 'Check the counter'
  const response = await request.post('/api/shares', {
    data,
    headers: { 'X-Turnstile-Token': 'local-token' },
  })
  expect(response.ok()).toBe(true)
  const { id } = await response.json()
  const calls = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/')) calls.push(req.method() + ' ' + path)
  })
  await page.addInitScript(() => {
    localStorage.setItem('stateflow.editor.project.v1', 'existing draft')
    localStorage.setItem('stateflow.matrix.axis', 'rows')
  })
  await page.goto('/s/' + id)
  await expect(page.getByText('View only', { exact: true })).toBeVisible()
  await expect(page.locator('[data-state]')).toHaveCount(data.states.length)
  await expect(page.locator('[data-edge]')).toHaveCount(data.transitions.length)
  await expect(page.locator('[data-group]')).toHaveCount(data.groups.length)
  return async () => {
    expect(calls).toEqual(['GET /api/shares/' + id])
    expect(await storage(page)).toEqual({
      'stateflow.editor.project.v1': 'existing draft',
      'stateflow.matrix.axis': 'rows',
    })
  }
}

test('Viewer inspects the original diagram and tables without editor actions or storage writes', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const verify = await viewProject(page, request)
  const inspector = page.locator('.viewer-inspector')
  const item = state(page)
  const position = await item.getAttribute('transform')
  await item.dblclick()
  await expect(inspector.locator('strong')).toHaveText('等待反馈 < 5 & "ready"')
  await expect(inspector.locator('.viewer-value').first().locator('.output-action')).toHaveText('(set)')
  await item.click({ button: 'right' })
  for (const key of ['Delete', 'Backspace', 'Control+z', 'Control+v', 'Control+d', 'a', 'c', 't'])
    await page.keyboard.press(key)
  await expect(
    page.locator(
      '[contenteditable=true],.popup,.quick-add,.port,.edge-grip,[data-clock-edge],.comment-pin:not(.saved)',
    ),
  ).toHaveCount(0)
  await expect(item).toHaveAttribute('transform', position)
  await expect(page.locator('.edge-flow')).toHaveCount(3)
  await button(page, 'Display options').click()
  const guides = page.getByRole('switch', { name: 'Show block guides' })
  await expect(guides).not.toBeChecked()
  await expect(page.locator('[data-block-divider]')).toHaveCount(0)
  await guides.click()
  await expect(page.locator('[data-block-divider]')).toHaveCount(2)
  await guides.click()
  await expect(page.locator('[data-block-divider]')).toHaveCount(0)
  const highlight = page.locator('.signal-section').getByRole('switch', { name: 'Mark Changes' })
  await expect(highlight).toHaveAttribute('aria-checked', 'false')
  await highlight.click()
  const signal = item.locator('[data-signal=sig_0]')
  await expect(signal.locator('.output-marker')).toHaveAttribute('fill', 'var(--ink)')
  await expect(signal.locator('.output-chip')).toHaveAttribute('fill', 'var(--valueFill)')
  await expect(signal.locator('[data-field=value]')).toHaveAttribute('fill', 'var(--text)')
  await page.getByRole('switch', { name: 'Flow animation' }).click()
  await expect(page.locator('.edge-flow')).toHaveCount(0)
  await page.getByRole('switch', { name: 'Show conditions' }).click()
  await page.getByRole('checkbox', { name: 'sig_2' }).click()
  await expect(page.locator('[data-state="n2"]')).toContainText("8'hA0")
  await button(page, 'Search states').click()
  await page.locator('.state-search').fill('STATE_3')
  await page.keyboard.press('Enter')
  await expect(inspector).toContainText('STATE_3')
  await inspector.getByRole('button', { name: /ready &&/ }).click()
  await expect(inspector).toContainText('Check the counter')
  await button(page, 'Fit to view').click()
  await page.locator('[data-text="global0"]').click()
  await expect(inspector).toContainText('Source states')
  await expect(inspector).toContainText('STATE_3')
  await button(page, 'Close panel').click()
  const dialog = page.getByRole('dialog')
  await button(page, 'Transition table').click()
  await expect(dialog.locator('.td-state')).toHaveCount(fixture.states.length)
  await expect(dialog.locator('[data-edge-id="e3"] [data-field="label"]')).toHaveText('ready &&\n数据 < 9')
  await expect(
    dialog.locator('.td-add-state,.td-grip,.td-delete,.td-action,[contenteditable=true]'),
  ).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await button(dialog, 'Close').click()
  await button(page, 'Transition coverage').click()
  await dialog.locator('[data-from="n3"] [data-to="n6"]').hover()
  await expect(dialog.getByRole('tooltip')).toContainText('数据 < 9')
  await button(dialog, 'Close').click()
  await button(page, 'Output signals').click()
  await expect(button(dialog, 'Signals in columns')).toHaveAttribute('aria-pressed', 'true')
  await button(dialog, 'Signals in rows').click()
  await button(dialog, 'Filter signals').click()
  await button(dialog, 'Show only sig_2').click()
  await button(dialog, 'Done').click()
  await expect(dialog.locator('.sm-static-value')).toHaveCount(fixture.states.length)
  await expect(dialog.locator('.sm-static-value').nth(1)).toHaveText('(keep) 0')
  await expect(dialog.locator('.sm-static-value').nth(2)).toHaveText("8'hA0")
  await expect(dialog.locator('.sm-static-value').nth(3)).toHaveText('(set) 0')
  await expect(dialog.locator('.sm-static-value').nth(1).locator('mark')).toHaveCount(0)
  await expect(dialog.locator('.sm-static-value').nth(3).locator('mark')).toHaveText('(set)')
  await expect(dialog.locator('textarea,.sm-add,[data-order-id]')).toHaveCount(0)
  await button(dialog, 'Close').click()
  await verify()
})

test.describe('Mobile shared canvas', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  test('Fit, pinch, pan over a state, inspect and switch themes on a phone', async ({ page, request }) => {
    const verify = await viewProject(page, request)
    const header = page.locator('header.top')
    await expect(button(header, 'Edit a copy')).toBeVisible()
    expect(await header.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    const surface = page.locator('.drawing > g')
    const item = state(page)
    const before = await item.getAttribute('transform')
    const initial = await zoom(page)
    const cdp = await page.context().newCDPSession(page)
    const touch = (type, distance) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: distance
          ? [
              { x: 195 + distance, y: 410, id: 1 },
              { x: 195 - distance, y: 410, id: 2 },
            ]
          : [],
      })
    await touch('touchStart', 25)
    await touch('touchMove', 50)
    await touch('touchMove', 100)
    await touch('touchEnd')
    await expect.poll(() => zoom(page)).toBeGreaterThan(initial * 2)
    await button(page, 'Fit to view').tap()
    await expect.poll(() => zoom(page)).toBe(initial)
    const canvas = await surface.getAttribute('transform')
    const box = await item.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(270, 360, { steps: 6 })
    await page.mouse.up()
    await expect(surface).not.toHaveAttribute('transform', canvas)
    await expect(item).toHaveAttribute('transform', before)
    await button(page, 'Fit to view').tap()
    await item.tap()
    await expect(page.locator('.viewer-inspector h2')).toHaveText('State properties')
    await button(header, 'Dark theme').tap()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.screenshot({ path: test.info().outputPath('viewer-phone.png'), animations: 'disabled' })
    await button(header, 'Light theme').tap()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await verify()
  })
})

test('Shared counters keep reset settings and per-state notes without editable controls', async ({
  page,
  request,
}) => {
  const data = structuredClone(fixture)
  Object.assign(data.signals[0], {
    kind: 'counter',
    width: 16,
    name: 'watchdogtimer',
    resetCondition: 'reset_count',
  })
  data.states[0].values.sig_0 = 'Increment'
  data.states[1].values.sig_0 = 'Complex Behav'
  data.states[2].values.sig_0 = 'Reset'
  data.states[1].outputNotes = { sig_0: '装载预设值\nwait for enable' }
  const create = await request.post('/api/shares', { data, headers: { 'X-Turnstile-Token': 'local-token' } })
  expect(create.ok()).toBe(true)
  const { id } = await create.json()
  await page.goto('/s/' + id)
  await expect(page.getByText('View only', { exact: true })).toBeVisible()
  await button(page, 'Display options').click()
  await page.locator('.signal-section').getByRole('switch', { name: 'Mark Changes' }).click()
  await expect(page.locator('[data-signal=sig_0] [data-field=value][font-weight="700"]')).toHaveText([
    'Complex Behav',
    'Reset',
  ])
  await page.locator('[data-state=n2] .node-base').click()
  await expect(page.locator('.viewer-value .code').filter({ hasText: /^Reset$/ })).toHaveCSS(
    'font-weight',
    '700',
  )
  await button(page, 'Output signals').click()
  const table = page.getByRole('dialog')
  await button(table, 'FSM Counter').click()
  await expect(table.locator('.sm-name')).toHaveCount(1)
  await expect(table.locator('.sm-name')).toHaveAttribute('title', /reset_count/)
  const values = table.locator('.sm-static-value')
  await expect(values.nth(0)).toHaveText('Increment')
  await expect(values.nth(0)).not.toHaveCSS('font-weight', '700')
  await expect(values.nth(1)).toHaveCSS('font-weight', '700')
  await expect(values.nth(2)).toHaveCSS('font-weight', '700')
  await expect(table.locator('.sm-behavior-note')).not.toHaveCSS('font-weight', '700')
  await expect(table.locator('.sm-behavior-note')).toHaveText('装载预设值\nwait for enable')
  await expect(table.locator('textarea, .sm-preset')).toHaveCount(0)
  await button(table, 'FSM Output').click()
  await expect(table.locator('.sm-name')).toHaveCount(data.signals.length - 1)
})
