import { expect, test } from '@playwright/test'
import { blank } from '../src/model.js'
import { canvasPriorities } from '../src/priorities.js'

test.use({ viewport: { width: 1440, height: 900 } })
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
const rank = (page, id) => page.locator('[data-edge=' + id + '] .edge-priority')
const badges = (page, id) => page.locator('[data-global-state=' + id + '] text')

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

async function open(page) {
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, project())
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
  expect([...solo.globals.keys()].sort()).toEqual(['s2', 's3'])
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
  await expect(rank(page, 'a')).toHaveCount(0)
  await expect(rank(page, 'b')).toHaveText('P1')
  await expect(rank(page, 'c')).toHaveText('P1')
  await expect(rank(page, 'r')).toHaveText('G1')
  await expect(rank(page, 'f')).toHaveText('G2')
  await expect(badges(page, 's1')).toHaveCount(0)
  await expect(badges(page, 's2')).toHaveText(['G1', 'G2'])
  await expect(badges(page, 's3')).toHaveText(['G1'])
  await expect(badges(page, 's4')).toHaveText(['G1'])
  const badge = await page.locator('[data-global-state=s2]').boundingBox()
  const state = await page.locator('[data-state=s2] .node-base').boundingBox()
  expect(badge.x).toBeGreaterThan(state.x + state.width / 2)
  expect(badge.y + badge.height < state.y || badge.x > state.x + state.width).toBe(true)
  await click(page, 'Always')
  await expect(rank(page, 'a')).toHaveText('P1')
  await click(page, 'Off')
  await expect(page.locator('.edge-priority,.global-badge')).toHaveCount(0)
  await expect(page.locator('.edge-condition')).toHaveText(['start', 'ready', 'done'])
  await click(page, 'Undo')
  await expect(badges(page, 's2')).toHaveText(['G1', 'G2'])
  await expect(rank(page, 'a')).toHaveText('P1')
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
  await expect(rank(page, 'f')).toHaveCount(0)
  await click(page, 'State order')
  await click(page, 'Move S1 down')
  await click(page, 'Apply order')
  await page.reload()
  await expect(badges(page, 's2')).toHaveCount(0)
  await expect(rank(page, 'b')).toHaveCount(0)
  await expect(rank(page, 'c')).toHaveText('P1')
  await expect(badges(page, 's3')).toHaveText(['G2'])
  await badges(page, 's3').click()
  await expect(page.locator('.global-box.active')).toHaveAttribute('data-text', 'reset')
})
