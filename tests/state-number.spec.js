import { test, expect } from '@playwright/test'
import { blank, editStateNumber, makeState } from '../src/model.js'
import { parseProject } from '../src/files.js'
import { maintainSequence, numberByPosition } from '../src/numbering.js'
import { moveState } from '../src/listOrder.js'
import { resolveEncoding } from '../src/stateEncoding.js'
import { generateFsmCode } from '../src/fsmCode.js'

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
  const edited = editStateNumber(doc, doc.states[0], '002')
  expect(read(edited).states[2]).toMatchObject({ code: 'S2', name: 'STATE_2', id: a.id })
  expect(edited).toEqual(moveState(doc, a.id, 2))
  expect(editStateNumber(doc, doc.states[1], '0').states[0]).toMatchObject({ code: 'S0', name: 'WAIT' })
  for (const bad of ['-1', '', '3.5', 'WAIT', '3', '4'.repeat(64)]) {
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
  expect(editStateNumber(legacy, legacy.states[2], null)).toBe(legacy)
  expect(editStateNumber(legacy, legacy.states[1], '0').states[0]).toMatchObject({ code: 'S0', name: 'WAIT' })
  expect(editStateNumber(legacy, legacy.states[2], '1').states[1]).toMatchObject({
    code: 'S1',
    name: 'STATE_6',
  })
})

test('Changing RUN from a pinned S7 to the last row updates RTL while Custom remains keyed by ID', () => {
  const doc = fresh()
  const [idle, run, done] = doc.states
  for (const [state, name] of [
    [idle, 'IDLE'],
    [run, 'RUN'],
    [done, 'DONE'],
  ])
    Object.assign(state, { name, autoName: false })
  Object.assign(run, { code: 'S7', manualCode: true })
  doc.texts = [{ id: 'g', text: 'fault', sourceMode: 'following', anchor: { id: run.id } }]
  doc.transitions = [{ id: 'g1', from: 'g', to: idle.id, label: '' }]
  const moved = editStateNumber(doc, run, '2')
  expect(moved).toEqual(moveState(doc, run.id, 2))
  expect(pairs(moved.states)).toEqual([
    ['S0', 'IDLE'],
    ['S1', 'DONE'],
    ['S2', 'RUN'],
  ])
  expect(moved.states[2]).not.toHaveProperty('manualCode')
  const rtl = generateFsmCode(moved, { current: 'state_q' }).code
  expect(rtl).toMatch(/parameter RUN\s+= 2'h2;/)
  expect(rtl).toContain('else if ((fault) && (state_q >= RUN))')
  for (const [mode, expected] of [
    ['binary', 2n],
    ['one-hot', 4n],
    ['gray', 3n],
  ]) {
    const next = editStateNumber({ ...doc, encoding: { mode } }, run, '2')
    expect(resolveEncoding(next).values.get(run.id)).toBe(expected)
  }
  const customByStateId = { [idle.id]: '0', [run.id]: '7', [done.id]: '2' }
  const encoding = { mode: 'custom', width: 3, customByStateId }
  const custom = editStateNumber({ ...doc, encoding }, run, '2')
  expect(custom.states).toEqual(moved.states)
  expect(custom.encoding).toEqual(encoding)
  expect(generateFsmCode(custom).code).toMatch(/parameter RUN\s+= 3'h7;/)
})

test('A user name matching the next default does not create a gap in the numbers', () => {
  const doc = fresh()
  Object.assign(doc.states[1], { name: 'STATE_3', autoName: false })
  doc.states.push(makeState(doc, { x: 0, y: 360 }))
  expect(doc.states[3].code).toBe('S3')
  expect(read(doc).states[3].name).not.toBe('STATE_3')
  const moved = moveState(doc, doc.states[0].id, 3)
  expect(read(moved).states.map((s) => s.code)).toEqual(['S0', 'S1', 'S2', 'S3'])
  expect(moved.states[0].name).toBe('STATE_3')
})

test('Multi-digit edits move once on confirmation, with a single undo and no partial order', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const doc = fresh()
  while (doc.states.length < 13) doc.states.push(makeState(doc, { x: 0, y: doc.states.length * 135 }))
  Object.assign(doc.states[2], { name: 'RUN', autoName: false })
  await page.addInitScript((d) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(d)), doc)
  await page.goto('/')
  const stored = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')).states)
  await page.locator('.nav-state').filter({ hasText: 'RUN' }).click()
  const number = page.getByLabel('State ID', { exact: true })
  await number.fill('13')
  await number.press('Enter')
  await expect(page.getByRole('alert')).toContainText(/0.*12/)
  await number.fill('1')
  expect((await stored())[2].name).toBe('RUN')
  await number.press('2')
  await expect(number).toHaveValue('12')
  expect((await stored())[2].name).toBe('RUN')
  await number.press('Enter')
  await expect(number).toHaveValue('12')
  await expect(page.locator('[data-state="' + doc.states[2].id + '"] .state-code')).toHaveText('S12')
  expect((await stored())[12]).toMatchObject({ id: doc.states[2].id, code: 'S12', name: 'RUN' })
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(number).toHaveValue('2')
  expect((await stored()).map((s) => s.id)).toEqual(doc.states.map((s) => s.id))
})

test('Sidebar, quick add, canvas and transition table share one state number sequence', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.locator('.project-start').getByRole('button', { name: 'Add state' }).click()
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
  await expect(nodes.locator('.state-name')).toHaveText([
    'STATE_0',
    'STATE_1',
    'STATE_2',
    'STATE_3',
    'STATE_4',
  ])
  await expect(box).toHaveCount(1)
  await expect(box).toHaveAttribute('data-text', globalId)
})
