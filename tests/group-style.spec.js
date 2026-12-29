import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { parseProject } from '../src/files.js'
import { blank } from '../src/model.js'
import { diffProjects } from '../src/versionDiff.js'
import { readProjectFile } from '../src/versionStore.js'
import { saveProjectJSON } from './fixtures.js'

test.use({ viewport: { width: 1440, height: 900 } })

const custom = { border: 'dotted', borderColor: '#4c7392', fill: '#ab7254' }
function project(style = {}) {
  return {
    ...blank(),
    initial: 's1',
    states: [1, 2, 3, 4].map((i) => ({
      id: 's' + i,
      code: 'S' + i,
      name: 'STATE_' + i,
      x: i > 2 ? 400 : 0,
      y: i % 2 ? 0 : 180,
      values: {},
      note: '',
      shape: 'rect',
    })),
    groups: [
      { id: 'g1', ids: ['s1', 's2'], name: 'First', ...style },
      { id: 'g2', ids: ['s3', 's4'], name: 'Second' },
    ],
  }
}

test('Project history preserves frame styles and compares defaults with explicit changes', async () => {
  const backup = {
    format: 'StateFlow.history.v1',
    project: project(custom),
    versions: [
      { doc: project({ border: 'none', fill: 'none' }), name: 'V02', time: 2, starred: false },
      { doc: project(), name: 'V01', time: 1, starred: false },
    ],
  }
  const { next, versions } = await readProjectFile(new Blob([JSON.stringify(backup)]))
  expect(next.groups).toEqual(backup.project.groups)
  for (const [i, version] of versions.entries())
    expect(version.doc.groups).toEqual(backup.versions[i].doc.groups)
  expect(diffProjects(versions[1].doc, project({ border: 'dashed' }))).toEqual([])
  expect(diffProjects(versions[1].doc, next)).toEqual([
    {
      category: 'document',
      type: 'group',
      id: 'g1',
      key: JSON.stringify(['group', 'g1']),
      beforeId: 'g1',
      afterId: 'g1',
      section: 'State group',
      title: 'First',
      kind: 'changed',
      fields: [
        { label: 'Border', before: 'Dashed', after: 'Dotted' },
        { label: 'Border color', before: 'Default', after: custom.borderColor },
        { label: 'Fill', before: 'Default', after: custom.fill },
      ],
    },
  ])
  expect(diffProjects(versions[0].doc, next)[0].fields.at(-1).before).toBe('None')
})

test('Group imports validate line styles and colors before rendering', () => {
  for (const invalid of [
    { border: 'unknown' },
    { border: null },
    { borderColor: 'none' },
    { borderColor: [] },
    { fill: '#00000000' },
    { fill: 'url(#pattern)' },
  ]) {
    expect(() => parseProject(JSON.stringify(project(invalid)))).toThrow(/State group 1.*invalid/)
  }
})

async function open(page, doc) {
  await page.addInitScript((board) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(board))
  }, doc)
  await page.goto('/')
  await page.locator('[data-group=g1] [data-field=name]').click()
}

const frame = (page) => page.locator('[data-group=g1] > rect:first-of-type')
const border = (page, name) =>
  page.getByRole('radiogroup', { name: 'Group border' }).getByRole('radio', { name, exact: true })

async function exported(page, name) {
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name }).click()
  return readFile(await (await pending).path(), 'utf8')
}

test('Frame styles apply per group, persist after reload and export with no visible count', async ({
  page,
}) => {
  await open(page, project())
  await expect(page.locator('[data-group=g1]')).not.toContainText('2 states')
  await expect(border(page, 'Dashed')).toBeChecked()
  await border(page, 'Solid').check()
  await expect(frame(page)).not.toHaveAttribute('stroke-dasharray')
  await border(page, 'Dotted').check()
  await page.getByLabel('Group border color', { exact: true }).fill(custom.borderColor)
  await page.getByLabel('Group fill color', { exact: true }).fill(custom.fill)
  await expect(frame(page)).toHaveAttribute('fill', custom.fill)
  await page.reload()
  await expect(frame(page)).toHaveAttribute('stroke', custom.borderColor)
  await expect(frame(page)).toHaveAttribute('stroke-dasharray', '1 5')
  await expect(frame(page)).toHaveAttribute('fill', custom.fill)
  expect(parseProject(await saveProjectJSON(page)).groups).toEqual(project(custom).groups)
  const svg = await exported(page, /SVG/)
  await page.setContent(svg)
  await expect(page.locator('[data-group=g1]')).not.toContainText('2 states')
  await expect(frame(page)).toHaveAttribute('stroke', custom.borderColor)
  await expect(frame(page)).toHaveAttribute('stroke-dasharray', '1 5')
  await expect(frame(page)).toHaveAttribute('fill', custom.fill)
  await expect(page.locator('[data-group=g2] > rect')).toHaveAttribute('stroke-dasharray', '7 5')
})

test('A frame with no border or fill remains selectable and reset is undoable', async ({ page }) => {
  await open(page, project(custom))
  await border(page, 'None').check()
  await page.getByRole('checkbox', { name: 'Group fill', exact: true }).uncheck()
  await page.reload()
  await expect(frame(page)).toHaveAttribute('stroke', 'none')
  await expect(frame(page)).toHaveAttribute('fill', 'none')
  await page.locator('[data-group=g1] [data-field=name]').click()
  await page.getByRole('button', { name: 'Reset group style' }).click()
  await expect(border(page, 'Dashed')).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Group fill', exact: true })).toBeChecked()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(frame(page)).toHaveAttribute('stroke', 'none')
  await expect(frame(page)).toHaveAttribute('fill', 'none')
})
