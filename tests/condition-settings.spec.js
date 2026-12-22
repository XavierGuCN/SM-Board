import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { parseProject } from '../src/files.js'
import { blank } from '../src/model.js'
import { diffProjects } from '../src/versionDiff.js'
import { saveProjectJSON } from './fixtures.js'

test.use({ viewport: { width: 1440, height: 900 } })

const button = (page, name) => page.getByRole('button', { name, exact: true })
const background = (page) => page.getByRole('checkbox', { name: 'Condition background', exact: true })
const border = (page) => page.getByRole('checkbox', { name: 'Condition border', exact: true })

async function open(page) {
  const doc = {
    ...blank(),
    initial: 's1',
    states: [1, 2].map((i) => ({
      id: 's' + i,
      code: 'S' + i,
      name: 'STATE_' + i,
      x: 0,
      y: 150 * i,
      note: '',
      values: {},
    })),
    transitions: [{ id: 'wire', from: 's1', to: 's2', label: 'ready' }],
  }
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, doc)
  await page.goto('/')
  return page.locator('[data-edge=wire] .edge-bg')
}

async function download(page, name) {
  await button(page, 'Export').click()
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name }).click()
  return readFile(await (await pending).path(), 'utf8')
}

test('Condition background and border toggle independently and a transparent label stays clickable', async ({
  page,
}) => {
  const label = await open(page)
  await expect(background(page)).toBeChecked()
  await expect(border(page)).not.toBeChecked()
  await expect(button(page, 'Auto')).toHaveAttribute('aria-pressed', 'true')
  await expect(label).toHaveCSS('fill', /^rgb/)
  await expect(label).toHaveCSS('stroke', 'none')
  await border(page).check()
  await expect(label).toHaveCSS('stroke', /^rgb/)
  await expect(label).toHaveCSS('fill', /^rgb/)
  await background(page).uncheck()
  await expect(label).toHaveCSS('fill', 'none')
  await expect(label).toHaveCSS('stroke', /^rgb/)
  await border(page).uncheck()
  // Aim for the empty padding, away from both the text and the wire.
  const position = { x: 4, y: 12 }
  await label.hover({ position })
  await expect(label).toHaveCSS('fill', 'none')
  await expect(label).toHaveCSS('stroke', 'none')
  await label.click({ position })
  await expect(page.getByLabel('Transition condition', { exact: true })).toHaveValue('ready')
})

test('Label appearance and priority mode survive autosave, reload and JSON round-trip', async ({ page }) => {
  const label = await open(page)
  await background(page).uncheck()
  await border(page).check()
  await button(page, 'Always').click()
  const project = await saveProjectJSON(page)
  expect(JSON.parse(project)).toMatchObject({
    labelBackground: false,
    labelBorder: true,
    priorityMode: 'always',
  })
  const verify = async () => {
    await expect(background(page)).not.toBeChecked()
    await expect(border(page)).toBeChecked()
    await expect(button(page, 'Always')).toHaveAttribute('aria-pressed', 'true')
    await expect(label).toHaveCSS('fill', 'none')
    await expect(label).toHaveCSS('stroke', /^rgb/)
    await expect(page.locator('.edge-priority')).toHaveText('P1')
  }
  await page.reload()
  await verify()
  await background(page).check()
  await border(page).uncheck()
  await button(page, 'Off').click()
  await expect(page.locator('.edge-priority')).toHaveCount(0)
  await page.locator('input[type=file]').setInputFiles({
    name: 'conditions.json',
    mimeType: 'application/json',
    buffer: Buffer.from(project),
  })
  await button(page.getByRole('dialog'), 'Import project').click()
  await verify()
})

test('Background always matches the canvas, including hover and selection in both themes', async ({ page }) => {
  const label = await open(page)
  for (const name of ['Dark theme', 'Light theme']) {
    await button(page, name).click()
    const canvas = await page.locator('.workspace').evaluate((el) => getComputedStyle(el).backgroundColor)
    await expect(label).toHaveCSS('fill', canvas)
    await label.hover()
    await expect(label).toHaveCSS('fill', canvas)
    await label.click({ position: { x: 3, y: 12 } })
    await expect(page.locator('.edge-label.active')).toBeVisible()
    await expect(label).toHaveCSS('fill', canvas)
    await expect(label).toHaveCSS('stroke', 'none')
    await button(page, 'Back to display settings').click()
  }
})

test('Standalone SVG uses the selected theme and honors disabled label paint', async ({ page }) => {
  await open(page)
  const paint = async () =>
    page.evaluate(
      (svg) => {
        const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
        const label = doc.querySelector('.edge-bg')
        return [label.getAttribute('fill'), label.getAttribute('stroke')]
      },
      await download(page, /SVG/),
    )
  for (const name of ['Light theme', 'Dark theme']) {
    await button(page, name).click()
    const [fill, stroke] = await page.evaluate(() => {
      const styles = getComputedStyle(document.documentElement)
      return ['--canvas', '--labelLine'].map((key) => styles.getPropertyValue(key).trim())
    })
    expect(await paint()).toEqual([fill, 'none'])
    await background(page).uncheck()
    await border(page).check()
    expect(await paint()).toEqual(['none', stroke])
    await background(page).check()
    await border(page).uncheck()
  }
})

test('Legacy priority flags migrate without changing visibility and invalid settings are rejected', () => {
  const legacy = blank()
  delete legacy.priorityMode
  delete legacy.labelBackground
  delete legacy.labelBorder
  const read = (patch) => parseProject(JSON.stringify({ ...legacy, ...patch }))
  expect(read({})).toMatchObject({ priorityMode: 'always', labelBackground: true, labelBorder: false })
  expect(read({ showPriorities: true }).priorityMode).toBe('always')
  expect(read({ showPriorities: false }).priorityMode).toBe('off')
  for (const patch of [{ priorityMode: 'sometimes' }, { labelBackground: 'false' }, { labelBorder: 1 }]) {
    expect(() => read(patch)).toThrow()
  }
  const edited = read({ priorityMode: 'auto', labelBackground: false, labelBorder: true })
  const changes = diffProjects(read({ showPriorities: true }), edited)
  expect(changes).toHaveLength(1)
  expect(changes[0].section).toBe('Project')
  expect(changes[0].fields).toEqual([
    { label: 'Condition background', before: 'On', after: 'Off' },
    { label: 'Condition border', before: 'Off', after: 'On' },
    { label: 'Transition priority', before: 'Always', after: 'Auto' },
  ])
})
