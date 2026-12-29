import { test, expect } from '@playwright/test'
import { blank } from '../src/model.js'

const title = 'Generate FSM code'
const base = () => ({
  ...blank(),
  initial: 'a',
  // State IDs and signal IDs live in different namespaces.
  signals: [
    { id: 'a', name: 'watchdog', width: 16, kind: 'counter', description: '', defaultValue: '0' },
    { id: 'b', name: 'o_en', width: 1, description: '', defaultValue: '0' },
    { id: 'hidden', name: 'internal_q', width: 1, description: '', defaultValue: '0' },
  ],
  visible: ['a', 'b'],
  states: ['a', 'b', 'c'].map((id, i) => ({
    id,
    code: 'S' + i,
    name: 'STATE_' + i,
    x: 0,
    y: 230 * i,
    note: '',
    values: { a: ['Increment', 'Hold', 'Reset'][i], b: ['0', '', 'Complex Behav'][i], hidden: '1' },
    ...(i === 2 ? { outputNotes: { b: 'Enable when valid' } } : {}),
  })),
})

async function open(page, project) {
  await page.setViewportSize({ width: 1440, height: 860 })
  await page.addInitScript(
    (doc) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc)),
    project,
  )
  await page.goto('/')
  await page.getByRole('button', { name: title, exact: true }).click()
  const diagram = page.locator('.fsm-diagram')
  const code = page.locator('.fsm-editor pre')
  const active = code.locator('.fsm-line.active')
  const cell = (state, signal) =>
    diagram.locator('[data-state="' + state + '"] [data-signal="' + signal + '"]')
  return { diagram, code, active, cell }
}

test('Part 3 links names, output values, counters, complex notes and implicit holds in both directions', async ({
  page,
}) => {
  const { diagram, code, active, cell } = await open(page, base())
  await cell('b', 'a').locator('[data-field=name]').click()
  await expect(active).toHaveText('reg [15:0] watchdog;')
  await expect(active).toBeInViewport()
  await expect(diagram.locator('.node.active')).toHaveCount(0)
  await expect(diagram.locator('.output.active')).toHaveCount(3)
  await cell('a', 'a').locator('[data-field=value]').click()
  await expect(active).toContainText('else if (cur_state == STATE_0)')
  await expect(code.locator('.related').filter({ hasText: "watchdog <= watchdog + 16'd1" })).toHaveCount(1)
  await expect(code.locator('.related[data-signal=b]')).toHaveCount(0)
  await expect(diagram.locator('.output.active')).toHaveCount(1)
  await expect(cell('a', 'a')).toHaveClass(/active/)
  await page.getByRole('checkbox', { name: 'Use begin/end' }).uncheck()
  await expect(active).toHaveAttribute('data-signal', 'a')
  await expect(active).toContainText('cur_state == STATE_0')
  for (const id of ['a', 'b']) {
    await cell('b', id).locator('rect').click()
    await expect(active).toHaveAttribute('data-role', 'output-hold')
    await expect(active).toHaveAttribute('data-object', id)
    await expect(active).toBeInViewport()
  }
  await diagram.locator('[data-state=c] .state-code').click()
  await expect(active).toHaveAttribute('data-role', 'case')
  await expect(diagram.locator('.output.active')).toHaveCount(0)
  await cell('c', 'b').locator('rect').click()
  await expect(active).toHaveAttribute('data-signal', 'b')
  await expect(active).toContainText('cur_state == STATE_2')
  await code.locator('.fsm-line').filter({ hasText: 'Enable when valid' }).click()
  await expect(diagram.locator('.node.active')).toHaveAttribute('data-state', 'c')
  await expect(cell('c', 'b')).toHaveClass(/active/)
  await expect(cell('c', 'b')).toBeInViewport()
  await code.locator('.fsm-line').filter({ hasText: "watchdog <= watchdog + 16'd1" }).click()
  await expect(diagram.locator('.node.active')).toHaveAttribute('data-state', 'a')
  await expect(cell('a', 'a')).toHaveClass(/active/)
  await expect(cell('a', 'a')).toBeInViewport()
  await code.locator('.fsm-line').filter({ hasText: 'reg o_en;' }).click()
  await expect(diagram.locator('.node.active')).toHaveCount(0)
  await expect(diagram.locator('.output.active[data-signal=b]')).toHaveCount(3)
  await code.locator('.fsm-line').filter({ hasText: 'reg internal_q;' }).click()
  await expect(diagram.locator('.output.active')).toHaveCount(0)
  await expect(diagram.locator('.output[data-signal=hidden]')).toHaveCount(0)
})

test('Grouped Part 3 branches are reachable from every contributing state', async ({ page }) => {
  const doc = base()
  doc.signals = [
    doc.signals[0],
    ...Array.from({ length: 64 }, (_, i) => ({
      id: 'x' + i,
      name: 'other_' + i,
      width: 1,
      defaultValue: '0',
      description: '',
    })),
  ]
  doc.visible = ['a']
  doc.states = Array.from({ length: 64 }, (_, i) => ({
    ...doc.states[0],
    id: i ? 'q' + i : 'a',
    code: 'S' + i,
    name: 'STATE_' + i,
    x: Math.floor(i / 8) * 400,
    y: (i % 8) * 145,
    values: Object.fromEntries(doc.signals.map((s) => [s.id, s.id === 'a' ? 'Increment' : 'Hold'])),
  }))
  const { diagram, code, active, cell } = await open(page, doc)
  await cell('q5', 'a').locator('rect').click()
  await expect(active).toHaveAttribute('data-signal', 'a')
  await expect(active).toContainText('cur_state == STATE_5')
  await expect(active).toBeInViewport()
  await code.locator('.fsm-line.related').filter({ hasText: "watchdog <= watchdog + 16'd1" }).click()
  await expect(diagram.locator('.output.active')).toHaveCount(8)
  await expect(cell('q5', 'a')).toHaveClass(/active/)
})

test('Wrapped output conditions locate individual values, whole groups and implicit holds', async ({
  page,
}) => {
  const doc = base()
  doc.signals = [doc.signals[1]]
  doc.visible = ['b']
  doc.initial = 'u0'
  doc.states = Array.from({ length: 12 }, (_, i) => ({
    ...doc.states[0],
    id: 'u' + i,
    code: 'S' + i,
    name: 'STATE_STEP_' + i,
    x: Math.floor(i / 4) * 360,
    y: (i % 4) * 145,
    values: { b: i === 11 ? 'Hold' : i === 10 ? '1' : String(i % 2) },
  }))
  doc.transitions = doc.states
    .slice(1)
    .map((s, i) => ({ id: 't' + i, from: 'u' + i, to: s.id, label: 'One Clock' }))
  const { diagram, code, active, cell } = await open(page, doc)
  for (const id of ['u0', 'u10', 'u11']) {
    await cell(id, 'b').locator('rect').click()
    await expect(active).toHaveAttribute('data-role', 'output-hold')
    await expect(active).toContainText('always @')
  }
  await cell('u9', 'b').locator('rect').click()
  await expect(active.locator('[data-ref=u9]')).toHaveText('STATE_STEP_9')
  await expect(active.locator('[data-ref=u9]')).toBeInViewport()
  await code.locator('.fsm-line.related').filter({ hasText: "o_en <= 1'b1;" }).click()
  await expect(diagram.locator('.output.active')).toHaveCount(5)
  await expect(cell('u9', 'b')).toHaveClass(/active/)
  await expect(cell('u10', 'b')).not.toHaveClass(/active/)
  await code.locator('[data-signal=b] [data-ref=u5]').click()
  await expect(diagram.locator('.output.active')).toHaveCount(1)
  await expect(cell('u5', 'b')).toHaveClass(/active/)
  await page.getByRole('checkbox', { name: 'Use begin/end' }).uncheck()
  await expect(active.locator('[data-ref=u5]')).toHaveText('STATE_STEP_5')
  await expect(code.locator('.fsm-line').filter({ hasText: "o_en <= 1'b1;" })).toHaveCount(1)
  await expect(code).not.toContainText('o_en <= o_en;')
})
