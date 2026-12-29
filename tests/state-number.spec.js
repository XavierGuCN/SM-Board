import { test, expect } from '@playwright/test'
import { blank, editStateNumber, makeState } from '../src/model.js'
import { parseProject } from '../src/files.js'
import { maintainSequence, numberByPosition } from '../src/numbering.js'

const fresh = () => {
  const doc = blank()
  for (let i = 0; i < 3; i++) doc.states.push(makeState(doc, { x: 0, y: i * 120 }))
  doc.initial = doc.states[0].id
  return doc
}
const read = (doc) => parseProject(JSON.stringify(doc))
const pairs = (states) => states.map((s) => [s.code, s.name])

test('Generated names always follow the state number and user names survive reordering and editing', () => {
  const doc = fresh()
  doc.states[1].name = 'WAIT'
  doc.states[1].autoName = false
  const [a, b, c] = read(doc).states
  const ordered = numberByPosition([c, a, b])
  expect(pairs(ordered)).toEqual([
    ['S0', 'STATE_0'],
    ['S1', 'STATE_1'],
    ['S2', 'WAIT'],
  ])
  const inserted = maintainSequence(ordered, [ordered[0], makeState(doc, {}), ...ordered.slice(1)])
  expect(pairs(inserted)).toEqual([
    ['S0', 'STATE_0'],
    ['S1', 'STATE_1'],
    ['S2', 'STATE_2'],
    ['S3', 'WAIT'],
  ])
  const edited = editStateNumber(doc, doc.states[0], '007')
  expect(read(edited).states[0]).toMatchObject({ code: 'S007', name: 'STATE_007', manualCode: true })
  expect(editStateNumber(doc, doc.states[1], '42').states[1]).toMatchObject({ code: 'S42', name: 'WAIT' })
  for (const bad of ['-1', '', '3.5', 'WAIT', '2', '4'.repeat(64)]) {
    expect(() => editStateNumber(doc, doc.states[0], bad)).toThrow()
  }
})

test('Legacy IDs survive reimport until explicitly changed and new codes avoid name collisions', () => {
  const doc = fresh()
  const raw = [
    ['0', 'IDLE'],
    ['5', 'WAIT'],
    ['END', 'STATE_6'],
  ]
  doc.states = doc.states.map((s, i) => ({ ...s, code: raw[i][0], name: raw[i][1], autoName: undefined }))
  const legacy = read(doc)
  expect(pairs(read(legacy).states)).toEqual(raw)
  expect(makeState(legacy, {})).toMatchObject({ code: 'S7', name: 'STATE_7' })
  expect(editStateNumber(legacy, legacy.states[2], '')).toBe(legacy)
  expect(editStateNumber(legacy, legacy.states[1], '12').states[1]).toMatchObject({ code: 'S12', name: 'WAIT' })
})

test('Sidebar, quick add, canvas and transition table share one state number sequence', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.locator('.empty-board').getByRole('button', { name: 'Add state' }).click()
  const sidebar = page.locator('#state-code')
  await expect(sidebar).toHaveValue('0')
  await sidebar.fill('abc')
  await expect(sidebar).toHaveValue('0')
  await sidebar.press('Enter')
  const nodes = page.locator('svg.drawing [data-state]')
  await expect(nodes.locator('.state-code')).toHaveText(['S0'])
  await expect(nodes.locator('.state-name')).toHaveText(['STATE_0'])
  const box = page.locator('svg.drawing .global-box')
  const globalId = await box.getAttribute('data-text')
  await nodes.first().locator('.node-base').hover()
  await page.locator('[data-quick-add=bottom]').click()
  await expect(nodes.locator('.state-name')).toHaveText(['STATE_0', 'STATE_1'])
  const drawing = page.locator('svg.drawing')
  const { width, height } = await drawing.boundingBox()
  await drawing.dblclick({ position: { x: width * 0.74, y: height * 0.76 } })
  await expect(nodes).toHaveCount(3)
  await page.getByRole('button', { name: 'Add state (S)', exact: true }).click()
  await drawing.click({ position: { x: width * 0.21, y: height * 0.35 } })
  await expect(nodes).toHaveCount(4)
  await page.getByRole('button', { name: 'Transition table', exact: true }).click()
  await page.locator('.td-dialog').getByRole('button', { name: 'Add state', exact: true }).click()
  await page.keyboard.press('Enter')
  await page.locator('.td-dialog').getByRole('button', { name: 'Close', exact: true }).click()
  await page.reload()
  await expect(nodes.locator('.state-code')).toHaveText(['S0', 'S1', 'S2', 'S3', 'S4'])
  await expect(nodes.locator('.state-name')).toHaveText(['STATE_0', 'STATE_1', 'STATE_2', 'STATE_3', 'STATE_4'])
  await expect(box).toHaveCount(1)
  await expect(box).toHaveAttribute('data-text', globalId)
})
