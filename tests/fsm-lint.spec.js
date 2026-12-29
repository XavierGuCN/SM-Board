import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fixture, saveProjectJSON } from './fixtures.js'

const button = (root, name) => root.getByRole('button', { name, exact: true })
const ready = (page) => page.locator('.lint-summary[aria-busy=false]')
const issue = (page, rule) => page.locator('.lint-issue[data-rule=' + rule + ']').first()
const draft = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')))
const panel = (page) => page.locator('.lint-panel')
const locate = (page, rule) => button(issue(page, rule), 'Locate').click()

function design() {
  const d = structuredClone(fixture)
  d.name = 'Control FSM'
  d.projectId = 'control'
  d._jsonDirty = false
  d.states[2].code = 'S01'
  d.states[2].manualCode = true
  d.texts[0].sourceIds = []
  d.signals[7].defaultValue = ''
  d.states[3].values.sig_7 = ''
  d.transitions[3].label = 'enable'
  d.transitions[4].label = 'enable && mode'
  d.transitions[0].label = ''
  return d
}
async function load(page, doc = design()) {
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
    localStorage.setItem('stateflow.matrix.hidden.control', '["sig_7"]')
  }, doc)
  await page.goto('/')
  await expect(ready(page)).toBeVisible()
}

test('The summary tracks an unconfirmed One Clock, undo and redo with no automatic split or markers', async ({
  page,
}) => {
  await page.goto('/')
  await button(page, 'Create canvas').click()
  const summary = ready(page)
  await expect(summary).toHaveAccessibleName(/0 Errors, 0 Warnings, 0 Info/)
  await page.locator('.empty-board').getByText('Add state').click()
  await page.locator('[data-state] .node-base').hover()
  await page.locator('[data-quick-add=bottom]').click()
  await expect(summary).toHaveAccessibleName(/2 Warnings/)
  await expect(page.locator('.lint-overlay,.lint-panel,dialog')).toHaveCount(0)
  await button(page, 'Undo').click()
  await expect(summary).toHaveAccessibleName(/0 Warnings/)
  await button(page, 'Redo').click()
  await expect(summary).toHaveAccessibleName(/2 Warnings/)
  await summary.click()
  await expect(issue(page, 'RT06')).toBeVisible()
  await page.locator('.clock-flag').dblclick()
  await expect(summary).toHaveAccessibleName(/1 Warning,/)
  await expect(issue(page, 'RT06')).toHaveCount(0)
})

test('Global preemption keeps full shadow warnings and only local overlaps in the lint panel', async ({
  page,
}) => {
  const doc = structuredClone(fixture)
  doc.states = doc.states.slice(0, 4)
  doc.texts = [{ ...doc.texts[0], text: 'fault', sourceIds: ['n0', 'n1'] }]
  doc.transitions = [
    { id: 'g', from: 'global0', to: 'n3', label: '' },
    { id: 'p1', from: 'n0', to: 'n1', label: 'done' },
    { id: 'p2', from: 'n0', to: 'n2', label: 'ready' },
    { id: 'blocked', from: 'n1', to: 'n2', label: 'fault && retry' },
  ]
  await load(page, doc)
  await ready(page).click()
  const warning = issue(page, 'PR02')
  await expect(warning.locator('.lint-level')).toHaveText('Warning')
  await expect(warning.locator('.lint-message')).toHaveText('P1 is shadowed by G1')
  await expect(panel(page).locator('[data-rule=PR03]')).toHaveCount(1)
  const overlap = issue(page, 'PR03')
  await expect(overlap.locator('.lint-level')).toHaveText('Info')
  await expect(overlap.locator('.lint-message')).toHaveText('P2 overlaps P1')
  await overlap.locator('.lint-disclose').click()
  await expect(overlap.locator('.lint-detail')).toContainText('Shared with P1')
  await expect(overlap.locator('.lint-related button')).toHaveText(['S0 · P2', 'S0 · P1'])
})

test('Splitter, selection, related targets, cell and encoding navigation do not change the file or undo stack', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await load(page)
  const summary = ready(page)
  const before = await draft(page)
  const canvas = page.locator('.workspace')
  const original = await canvas.boundingBox()
  const counts = await summary.getAttribute('aria-label')
  await summary.click()
  const splitter = page.getByRole('separator', { name: 'Resize FSM Lint' })
  const box = await splitter.boundingBox()
  await page.mouse.move(box.x + 50, box.y + 5)
  await page.mouse.down()
  await page.mouse.move(box.x + 50, box.y - 58, { steps: 4 })
  await page.mouse.up()
  expect((await canvas.boundingBox()).height).toBeLessThan(original.height * 0.7)
  await expect(page.getByRole('tablist')).toBeInViewport()
  await expect(page.locator('.sidebar')).toBeInViewport()
  await expect(page.locator('.lint-overlay')).toBeVisible()
  await expect(page.locator('.drawing .lint-overlay')).toHaveCount(0)
  await locate(page, 'EN02')
  await expect(page.locator('.encoding-dialog [data-focused=true]')).toContainText('S1')
  await page.keyboard.press('Escape')
  await locate(page, 'RT07')
  await expect(page.locator('.sm-lint-cell[data-state-id=n3][data-signal-id=sig_7]')).toBeFocused()
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => localStorage.getItem('stateflow.matrix.hidden.control'))).toBe('["sig_7"]')
  await locate(page, 'GL01')
  await issue(page, 'GL01').locator('.lint-related button').last().click()
  await expect(page.locator('.global-box.active')).toHaveCount(1)
  await locate(page, 'ST05')
  await expect(page.locator('.node.active')).toHaveCount(1)
  await panel(page)
    .getByRole('button', { name: /^Warnings/ })
    .click()
  await expect(summary).toHaveAttribute('aria-label', counts)
  const row = issue(page, 'PR02')
  await row.locator('.lint-reason').press('Enter')
  await expect(page.locator('[data-edge=e4].active')).toHaveCount(1)
  await expect(row.locator('.lint-detail')).toContainText('enable')
  await row.locator('.lint-related button').last().click()
  await expect(page.locator('[data-edge=e3].active')).toHaveCount(1)
  await row.locator('.lint-reason').click()
  await expect(page.locator('[data-edge=e4].active')).toHaveCount(1)
  const marker = page.locator('[data-lint-target=e4]')
  const at = await marker.boundingBox()
  await page.keyboard.press('+')
  await expect.poll(async () => (await marker.boundingBox()).x).not.toBe(at.x)
  const camera = () => page.locator('svg.drawing > g[transform]').first().getAttribute('transform')
  const view = await camera()
  await splitter.focus()
  await page.keyboard.press('Escape')
  await expect(page.locator('.lint-panel,.lint-overlay')).toHaveCount(0)
  await expect(page.locator('[data-edge=e4].active')).toHaveCount(1)
  await expect.poll(async () => (await canvas.boundingBox()).height).toBe(original.height)
  expect(await camera()).toBe(view)
  expect(await draft(page)).toEqual(before)
  await expect(button(page, 'Undo')).toBeDisabled()
  await expect(page.locator('.save-dot')).toHaveCount(0)
})

test('Ignore is explicit, survives reloading, moving and versioning, and rechecks changed guards', async ({
  page,
}) => {
  await load(page)
  const summary = ready(page)
  await summary.click()
  const pr = issue(page, 'PR02')
  await button(pr, 'Ignore').click()
  await expect(pr).toHaveCount(0)
  await expect(page.locator('[data-edge].active')).toHaveCount(0)
  await expect.poll(async () => (await draft(page)).lintIgnores?.length).toBe(1)
  const saved = JSON.parse(await saveProjectJSON(page))
  expect(saved.lintIgnores[0]).toEqual({ rule: 'PR02', fingerprint: expect.stringMatching(/^[a-f0-9]{32}$/) })
  expect(saved).not.toHaveProperty('diagnostics')
  await page.reload()
  await expect(summary).toHaveAttribute('aria-expanded', 'false')
  const node = page.locator('[data-state=n3] .node-base')
  const box = await node.boundingBox()
  await page.mouse.move(box.x + 10, box.y + 12)
  await page.mouse.down()
  await page.mouse.move(box.x + 39, box.y + 52, { steps: 5 })
  await page.mouse.up()
  await summary.click()
  await expect(pr).toHaveCount(0)
  await panel(page)
    .getByRole('button', { name: /^Ignored/ })
    .click()
  await expect(pr).toContainText('shadowed')
  await page.getByRole('tab', { name: 'Working draft', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click()
  await expect(page.getByRole('tab', { name: /V01/ })).toHaveAttribute('aria-selected', 'true')
  await button(pr, 'Restore').click()
  await panel(page).getByRole('button', { name: /^All/ }).click()
  await expect(pr).toBeVisible()
  await page.getByRole('tab', { name: 'Working draft' }).click()
  await expect(pr).toHaveCount(0)
  await panel(page)
    .getByRole('button', { name: /^Ignored/ })
    .click()
  await locate(page, 'PR02')
  await page.locator('#edge-label').fill('enable && mode && start')
  await panel(page).getByRole('button', { name: /^All/ }).click()
  await expect(pr).toBeVisible()
  await expect.poll(async () => (await draft(page)).lintIgnores).toEqual(saved.lintIgnores)
  await button(page, 'Undo').click()
  await expect(pr).toHaveCount(0)
})

test('Marker-free SVG and PNG exports are byte-identical with the pane closed and open', async ({ page }) => {
  await load(page)
  async function download(kind) {
    await button(page, 'Export').click()
    const pending = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: new RegExp(kind) }).click()
    return readFile(await (await pending).path())
  }
  const svg = await download('SVG'),
    png = await download('PNG')
  await ready(page).click()
  await expect(page.locator('.lint-overlay')).toBeVisible()
  expect((await download('SVG')).equals(svg)).toBe(true)
  expect((await download('PNG')).equals(png)).toBe(true)
})

test('Toolbar, counts, sidebar, open panel and versions coexist on desktop and phones', async ({ page }) => {
  const d = design()
  d.transitions.push(
    ...Array.from({ length: 28 }, (_, i) => ({
      id: 'extra' + i,
      from: 'n0',
      to: 'n2',
      label: 'payload_' + i + ' = 1',
    })),
  )
  await load(page, d)
  await ready(page).click()
  await button(page, 'Dark theme').click()
  for (const width of [1920, 1366, 1260, 1040, 861, 850, 620, 390, 320]) {
    await page.setViewportSize({ width, height: 768 })
    await expect
      .poll(() =>
        page.evaluate(() => {
          const [tools, summary, reopen, panel, versions] = [
            '.toolbar',
            '.lint-summary',
            '.reopen',
            '.lint-panel',
            '.version-bar',
          ].map((k) => document.querySelector(k)?.getBoundingClientRect())
          const overlap = (a, b) =>
            a && b && a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom
          return (
            !(
              overlap(tools, summary) ||
              overlap(summary, reopen) ||
              overlap(tools, reopen) ||
              overlap(panel, versions)
            ) &&
            summary.right <= innerWidth &&
            panel.right <= innerWidth &&
            versions.bottom <= innerHeight + 1
          )
        }),
      )
      .toBe(true)
  }
  await button(panel(page), 'Close FSM Lint').click()
  await expect(page.locator('.lint-overlay')).toHaveCount(0)
})

test('Engine errors are explicit. A retry uses the current project', async ({ page }) => {
  await page.addInitScript(() => {
    const Worker = window.Worker
    window.Worker = class extends Worker {
      constructor(...args) {
        if (!window.canCheck) throw Error('Worker unavailable')
        super(...args)
      }
    }
  })
  await load(page)
  await expect(ready(page)).toHaveAccessibleName(/Analysis incomplete/)
  await ready(page).click()
  await expect(panel(page)).toContainText('Analysis incomplete')
  await expect(panel(page)).not.toContainText('No issues found')
  await page.evaluate(() => {
    window.canCheck = true
  })
  await button(panel(page), 'Retry').click()
  await expect(issue(page, 'EN02')).toBeVisible()
})

test('Large drafts debounce composition, cancel superseded jobs and ignore camera changes', async ({
  page,
}) => {
  const doc = design()
  doc.states = Array.from({ length: 160 }, (_, i) => ({
    ...doc.states[1],
    id: 'n' + i,
    code: 'S' + i,
    name: 'PHASE_' + i,
    x: (i % 10) * 400,
    y: Math.floor(i / 10) * 230,
  }))
  doc.transitions = doc.states
    .slice(1)
    .map(({ id }, i) => ({ from: 'n' + i, to: id, id: 't' + i, label: 'ready' }))
  doc.texts = []
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    window.jobs = 0
    const worker = window.Worker
    window.Worker = class extends worker {
      postMessage(data) {
        ++window.jobs
        if (window.delay) {
          // Deliver an old result even if the browser had already queued
          // its event by the time the job was superseded.
          const callback = this.onmessage
          setTimeout(() => callback({ data: { job: data.job, failed: true } }), 800)
        } else super.postMessage(data)
      }
    }
  })
  await load(page, doc)
  const jobs = () => page.evaluate(() => window.jobs)
  const first = await jobs()
  await button(page, 'Zoom in').click()
  await button(page, 'Fit to view').click()
  await page.locator('[data-edge=t0] .edge-condition').click()
  const label = page.locator('#edge-label')
  await label.dispatchEvent('compositionstart')
  for (let i = 0; i < 6; i++) await label.fill('busy_' + i + ' &&')
  await page.waitForTimeout(250)
  expect(await jobs()).toBe(first)
  await page.evaluate(() => {
    window.delay = true
  })
  await label.dispatchEvent('compositionend')
  await expect.poll(jobs).toBeGreaterThan(first)
  await page.evaluate(() => {
    window.delay = false
  })
  await label.fill('go')
  await expect(ready(page)).toHaveAccessibleName(/0 Errors/)
  await page.waitForTimeout(850)
  await expect(ready(page)).toHaveAccessibleName(/0 Errors, 1 Warning,/)
  await ready(page).click()
  await expect(panel(page)).not.toContainText('Analysis incomplete')
  await expect(panel(page)).not.toContainText('RT01')
  expect(errors).toEqual([])
})

test('Printing the transition table excludes live markers and lint results', async ({ page }) => {
  await load(page)
  await ready(page).click()
  await expect(issue(page, 'EN02')).toBeVisible()
  await button(page, 'Transition table').click()
  await page.evaluate(() => {
    window.print = () => window.dispatchEvent(new Event('beforeprint'))
  })
  await button(page.getByRole('dialog'), 'Print').click()
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.td-print')).toContainText('STATE_0')
  await expect(panel(page)).toBeHidden()
  await expect(page.locator('.lint-overlay')).toBeHidden()
  expect((await page.pdf()).subarray(0, 4).toString()).toBe('%PDF')
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
})

test('Following evidence is scoped to the live edit. A fresh import closes the panel and clears earlier results', async ({
  page,
}) => {
  const doc = structuredClone(fixture)
  doc.texts[0].sourceMode = 'following'
  doc.transitions.at(-1).to = 'n6'
  doc.states.forEach((s) => (s.manualCode = true))
  await load(page, doc)
  await ready(page).click()
  await expect(issue(page, 'GL05')).toHaveCount(0)
  await button(page, 'State order').click()
  await button(page, 'Move S6 down').click()
  await button(page, 'Apply order').click()
  await expect(issue(page, 'GL05')).toBeVisible()
  await issue(page, 'GL05').locator('.lint-disclose').click()
  await expect(page.locator('[data-state=n7] .state-code')).toHaveText('S6')
  await expect(issue(page, 'GL05')).toContainText('Removed S6')
  await expect(issue(page, 'GL01')).toHaveCount(0)
  await button(page, 'Undo').click()
  await expect(issue(page, 'GL05')).toContainText('following sources changed')
  await expect(issue(page, 'GL01')).toHaveCount(0)
  await page.locator('input[type=file]').setInputFiles({
    name: 'Independent.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(design())),
  })
  await button(page.getByRole('dialog'), 'Import project').click()
  await expect(ready(page)).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('.lint-overlay')).toHaveCount(0)
  await ready(page).click()
  await expect(issue(page, 'GL05')).toHaveCount(0)
  await expect(issue(page, 'EN02')).toBeVisible()
})
