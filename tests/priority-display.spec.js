import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'
import { canvasPriorities } from '../src/priorities.js'

test.use({ viewport: { width: 1440, height: 900 } })
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
const rank = (page, id) => page.locator('[data-edge=' + id + '] .edge-priority')
const badges = (page, id) => page.locator('[data-global-state=' + id + '] text')
const badgeSwitch = (page) => page.getByRole('switch', { name: 'Show global badges' })

function project() {
  return {
    ...blank(),
    initial: 's1',
    states: [1, 2, 3, 4].map((i) => ({
      id: 's' + i,
      code: 'S' + i,
      manualCode: true,
      name: 'STATE_' + i,
      note: '',
      values: {},
      x: 0,
      y: (i - 1) * 138,
    })),
    texts: [
      { id: 'reset', role: 'global', x: 365, y: 0, text: 'reset', sourceMode: 'following' },
      { id: 'fault', role: 'global', x: 365, y: 414, text: 'fault', sourceIds: ['s2', 's4'] },
    ],
    transitions: [
      { id: 'a', from: 's1', to: 's2', label: 'start' },
      { id: 'b', from: 's2', to: 's3', label: 'ready' },
      { id: 'c', from: 's3', to: 's4', label: 'done' },
      { id: 'r', from: 'reset', to: 's1', label: '' },
      { id: 'f', from: 'fault', to: 's4', label: '' },
    ],
  }
}

async function open(page, doc = project()) {
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  await expect(page.locator('[data-state]')).toHaveCount(4)
}

test('Auto counts global transitions at their effective sources, not by total number of rules', () => {
  const doc = project()
  doc.transitions = doc.transitions.slice(-2)
  doc.texts[0] = { id: 'reset', sourceIds: ['s3'] }
  // Two disjoint global rules. Neither state has a choice.
  const solo = canvasPriorities(doc)
  expect(solo.labels.size).toBe(0)
  expect([...solo.globals.keys()].sort()).toEqual(['s2', 's3', 's4'])
  doc.texts[0].sourceIds.push('s2')
  expect([...canvasPriorities(doc).labels.values()]).toEqual(['G1', 'G2'])
  doc.texts[0].sourceIds = []
  doc.transitions.push({ id: 'x', from: 's2', to: 's3' })
  expect(Object.fromEntries(canvasPriorities(doc).labels)).toEqual({ x: 'P1', f: 'G2' })
  doc.texts[1].sourceIds = []
  expect(canvasPriorities(doc).labels.size).toBe(0)
})

test('Priorities switch between Auto, Always and Off without changing transition text or order', async ({
  page,
}) => {
  await open(page)
  await expect(rank(page, 'a')).toHaveText('P1')
  await expect(rank(page, 'b')).toHaveText('P1')
  await expect(rank(page, 'c')).toHaveText('P1')
  await expect(rank(page, 'r')).toHaveText('G1')
  await expect(rank(page, 'f')).toHaveText('G2')
  await expect(badges(page, 's1')).toHaveText(['G1'])
  await expect(page.locator('[data-global-state=s1] [data-global-edge=r]')).toHaveAccessibleName(
    /G1.*Global hold.*reset/,
  )
  await expect(badges(page, 's2')).toHaveText(['G1', 'G2'])
  await expect(badges(page, 's3')).toHaveText(['G1'])
  await expect(badges(page, 's4')).toHaveText(['G1', 'G2'])
  const badge = await page.locator('[data-global-state=s2]').boundingBox()
  const state = await page.locator('[data-state=s2] .node-base').boundingBox()
  expect(badge.x).toBeGreaterThan(state.x + state.width / 2)
  expect(badge.y + badge.height < state.y || badge.x > state.x + state.width).toBe(true)
  await click(page, 'Always')
  await expect(rank(page, 'a')).toHaveText('P1')
  await click(page, 'Off')
  await expect(badgeSwitch(page)).toBeDisabled()
  await expect(badgeSwitch(page)).not.toBeChecked()
  await expect(page.locator('.edge-priority,.global-badge')).toHaveCount(0)
  await expect(page.locator('.edge-condition')).toHaveText(['start', 'ready', 'done'])
  await click(page, 'Undo')
  await expect(badgeSwitch(page)).toBeChecked()
  await expect(badges(page, 's2')).toHaveText(['G1', 'G2'])
  await expect(rank(page, 'a')).toHaveText('P1')
})

test('Global badges can be hidden without editing the project or suppressing line priorities', async ({
  page,
}) => {
  await open(page)
  const draft = () => page.evaluate(() => localStorage.getItem('stateflow.editor.project.v1'))
  const original = await draft()
  const toggle = badgeSwitch(page)
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(page.locator('.global-badge')).toHaveCount(0)
  await expect(rank(page, 'r')).toHaveText('G1')
  await expect(rank(page, 'b')).toHaveText('P1')
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  expect(await draft()).toBe(original)
  await page.reload()
  await expect(toggle).not.toBeChecked()
  await expect(page.locator('.global-badge')).toHaveCount(0)
  await click(page, 'Export')
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  const svg = await readFile(await (await pending).path(), 'utf8')
  expect(svg).not.toContain('data-global-state')
  expect(svg).toContain('>G1</text>')
  await click(page, 'Off')
  await click(page, 'Always')
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect(badges(page, 's2')).toHaveText(['G1', 'G2'])
})

test('Changing global order, source scope and state order updates badges and local ranks together', async ({
  page,
}) => {
  await open(page)
  await rank(page, 'f').click()
  await page.getByLabel('Transition priority', { exact: true }).selectOption('1')
  await expect(badges(page, 's3')).toHaveText(['G2'])
  await expect(page.locator('[data-global-state=s2] [data-global-edge=f] text')).toHaveText('G1')
  await page.locator('[data-text=fault]').click()
  await page.getByRole('checkbox', { name: 'S2 STATE_2' }).uncheck()
  await expect(badges(page, 's2')).toHaveText(['G2'])
  // S4 still chooses between G1 (hold) and G2 (reset).
  await expect(rank(page, 'f')).toHaveText('G1')
  await page.getByRole('checkbox', { name: 'S4 STATE_4' }).uncheck()
  await expect(rank(page, 'f')).toHaveCount(0)
  await click(page, 'State order')
  await click(page, 'Move S1 down')
  await click(page, 'Apply order')
  await page.reload()
  await expect(badges(page, 's1')).toHaveText(['G2'])
  await expect(badges(page, 's2')).toHaveCount(0)
  await expect(rank(page, 'b')).toHaveCount(0)
  await expect(rank(page, 'c')).toHaveText('P1')
  await expect(badges(page, 's3')).toHaveText(['G2'])
  await badges(page, 's3').click()
  await expect(page.locator('.global-box.active')).toHaveAttribute('data-text', 'reset')
})

function holdingProject() {
  const doc = project()
  doc.texts[1].sourceIds = ['s2']
  doc.texts.push({
    id: 'hold',
    role: 'global',
    x: -360,
    y: 414,
    text: 'pause',
    rtlCondition: 'pause_req',
    sourceIds: ['s3', 's4'],
  })
  doc.transitions.push(
    { id: 'next', from: 's4', to: 's1', label: 'advance' },
    { id: 'h', from: 'hold', to: 's4', label: '' },
  )
  return doc
}

test('Global holds remain visible before local exits while diagonal coverage stays excluded', async ({
  page,
}) => {
  await open(page, holdingProject())
  await page.locator('[data-state=s3] .node-base').click()
  const priorities = page.locator('.route-row .count')
  await expect(priorities).toHaveText(['G1', 'G3', 'P1'])
  await expect(page.locator('.route-row').nth(1)).not.toContainText('Global hold')
  await page.locator('[data-state=s4] .node-base').click()
  await expect(priorities).toHaveText(['G1', 'G3', 'P1'])
  await expect(page.locator('.route-row').nth(1)).toContainText('Global hold')
  await expect(page.locator('[data-global-state=s4] [data-global-edge=h]')).toHaveAccessibleName(
    /G3.*Global hold.*pause/,
  )
  await expect(page.locator('[data-edge=h] .edge-flow')).toHaveCount(1)
  await click(page, 'Transition table')
  await expect(page.locator('[data-edge-id=h]')).toContainText('Global RTL · pause_req')
  await expect(page.locator('[data-state-id=s3] .td-applicable button')).toHaveText(['G1', 'G3'])
  await expect(page.locator('[data-state-id=s4] .td-applicable button')).toHaveText(['G1', 'G3 · Hold'])
  await page.keyboard.press('Escape')
  await click(page, 'Transition coverage')
  const conditions = page.getByRole('tooltip').locator('.tt-condition')
  await page.locator('[data-from=s3] [data-to=s4]').hover()
  await expect(conditions).toHaveText([/G3.*pause/, /P1.*done/])
  const diagonal = page.locator('[data-from=s4] [data-to=s4]')
  await expect(diagonal).toHaveText('—')
  await diagonal.hover()
  await expect(conditions).toHaveText([/G3.*Global hold.*pause/])
  await page.getByRole('checkbox', { name: 'Include global conditions' }).uncheck()
  await diagonal.hover()
  await expect(page.getByRole('tooltip')).toBeHidden()
})

test('Shared views show global holds and retain the target among source states', async ({ page }) => {
  const id = 'A'.repeat(22)
  await page.route('**/api/shares/' + id, (route) =>
    route.fulfill({
      json: holdingProject(),
      headers: { 'X-Share-Expires': String(Date.now() + 60000) },
    }),
  )
  await page.addInitScript((id) => history.replaceState(null, '', '/s/' + id), id)
  await page.goto('/')
  await click(page, 'Display options')
  await expect(badgeSwitch(page)).toBeChecked()
  await badgeSwitch(page).click()
  await expect(page.locator('.global-badge')).toHaveCount(0)
  await expect(rank(page, 'h')).toHaveText('G3')
  expect(await page.evaluate(() => localStorage.getItem('stateflow.showGlobalBadges'))).toBeNull()
  await click(page, 'Display options')
  await page.locator('[data-state=s4] .node-base').click()
  const inspector = page.locator('.viewer-inspector')
  await expect(inspector.getByRole('heading')).toHaveText([
    'State properties',
    'Global conditions',
    'Outgoing transitions',
    'Incoming transitions',
  ])
  const hold = inspector.getByRole('button', { name: /G3.*Global hold.*pause/ })
  await hold.click()
  await expect(inspector.getByText('pause_req', { exact: true })).toBeVisible()
  await expect(inspector.getByRole('button', { name: /S4.*STATE_4.*Global hold/ })).toBeVisible()
})
