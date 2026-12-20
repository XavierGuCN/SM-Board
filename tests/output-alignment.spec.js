import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blank } from '../src/model.js'

for (const count of [1, 3])
  test(`${count} visible signal rows are centered on the canvas and in SVG`, async ({ page }) => {
    const signals = ['en_mos', 'mask', 'ack'].map((name) => ({
      id: name,
      name,
      width: 1,
      defaultValue: '0',
      description: '',
    }))
    const doc = {
      ...blank(),
      initial: 's8',
      signals,
      visible: signals.slice(0, count).map((s) => s.id),
      states: ['STATE_WAKEUP', 'STATE_ACTIVE'].map((name, i) => ({
        id: 's' + (8 + i),
        code: 'S' + (8 + i),
        name,
        x: 0,
        y: i * 240,
        note: '',
        values: { en_mos: '0', mask: 'mask_q\n& valid', ack: '1' },
      })),
    }
    await page.addInitScript(
      (doc) => localStorage.setItem('stateflow.editor.project.v1', JSON.stringify(doc)),
      doc,
    )
    await page.goto('/')
    const check = async () => {
      if (count > 1)
        await expect(page.locator('[data-state=s9] [data-signal=mask] [data-field=value] tspan')).toHaveCount(2)
      for (const id of ['s8', 's9']) {
        const state = page.locator('[data-state=' + id + ']')
        await expect(state.locator('.output')).toHaveCount(count)
        // Compare the painted elements in SVG units, independent of canvas zoom or page margins.
        const { rows, middle } = await state.evaluate((node) => {
          const center = (el) => {
            const { top, height } = el.getBoundingClientRect()
            return (top + height / 2) / node.getScreenCTM().a
          }
          const divider = node.querySelector('[clip-path] path').getBoundingClientRect().top
          const bottom = node.querySelector('.node-base').getBoundingClientRect().bottom
          const rows = [...node.querySelectorAll('.output')].map((row) => ({
            chip: center(row.querySelector('rect')),
            name: center(row.querySelector('[data-field=name]')),
            value: center(row.querySelector('[data-field=value]')),
          }))
          return { rows, middle: (divider + bottom) / 2 / node.getScreenCTM().a }
        })
        expect(Math.abs((rows[0].chip + rows.at(-1).chip) / 2 - middle)).toBeLessThan(1)
        for (const { chip, name, value } of rows) {
          expect(Math.abs(chip - name)).toBeLessThan(1.6)
          expect(Math.abs(chip - value)).toBeLessThan(1.6)
        }
      }
    }
    await check()
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    const pending = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: /SVG/ }).click()
    await page.setContent(await readFile(await (await pending).path(), 'utf8'))
    await check()
  })
