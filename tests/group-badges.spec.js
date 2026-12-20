import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

test('The first grouped state keeps global badges above its right corner unless the title overlaps', async ({
  page,
}) => {
  const texts = [1, 2, 3, 4, 5].map((i) => ({
    id: 'g' + i,
    role: 'global',
    x: -510,
    y: (i - 4) * 90,
    text: 'reset_' + i,
    sourceIds: i === 4 ? [] : ['s5', 's6'],
  }))
  const doc = {
    ...blank(),
    initial: 's4',
    states: ['STATE_4', 'STATE_WAKEUP_NP', 'STATE_WAKEUP_POS'].map((name, i) => ({
      id: 's' + (i + 4),
      code: 'S' + (i + 4),
      name,
      x: 0,
      y: i * 125,
      note: '',
      values: {},
    })),
    groups: [{ id: 'group3', name: 'Group 3', ids: ['s5', 's6'] }],
    texts,
    transitions: [
      { id: 'start', from: 's4', to: 's5', label: '' },
      { id: 'next', from: 's5', to: 's6', label: "i_cmp_vth_pos_deb == 1'b0" },
      ...texts.map((t) => ({ id: 'e' + t.id, from: t.id, to: 's4', label: '' })),
    ],
  }
  await page.addInitScript(
    (doc) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc)),
    doc,
  )
  await page.goto('/')
  const checkCorners = async () => {
    for (const id of ['s5', 's6']) {
      const badges = page.locator('[data-global-state=' + id + ']')
      await expect(badges.locator('text')).toHaveText(['G1', 'G2', 'G3', 'G5'])
      const last = await badges.locator('rect').last().boundingBox()
      const state = await page.locator('[data-state=' + id + '] .node-base').boundingBox()
      expect(Math.abs(last.x + last.width - state.x - state.width)).toBeLessThan(2)
      expect(last.y + last.height).toBeLessThan(state.y)
    }
  }
  await checkCorners()
  const title = page.locator('[data-group=group3] [data-field=name]')
  await title.click()
  const name = page.getByLabel('Group name', { exact: true })
  await name.fill('Wakeup and threshold processing')
  const heading = await title.boundingBox()
  const row = await page.locator('[data-global-state=s5]').boundingBox()
  expect(row.x > heading.x + heading.width || row.y > heading.y + heading.height).toBe(true)
  await name.fill('Group 3')
  await name.blur()
  await checkCorners()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /SVG/ }).click()
  await page.setContent(await readFile(await (await pending).path(), 'utf8'))
  await checkCorners()
})
