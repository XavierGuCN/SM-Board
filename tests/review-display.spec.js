import { test, expect } from '@playwright/test'
import { parseProject } from '../src/files.js'
import { blank } from '../src/model.js'

const key = 'stateflow.editor.project.v1'
const sample = () => ({
  ...blank('Signal visibility'),
  initial: 'a',
  signals: ['ready', 'busy', 'enable'].map((name) => ({
    id: name,
    name,
    width: 1,
    defaultValue: '0',
    description: '',
  })),
  visible: ['ready', 'enable'],
  states: ['a', 'b'].map((id, i) => ({
    id,
    code: 'S' + i,
    name: 'STEP_' + i,
    x: 0,
    y: i * 200,
    shape: 'rect',
    tint: '#aabbcc',
    note: '',
    values: { ready: '1', busy: '0', enable: '1' },
  })),
  transitions: [{ id: 'forward', from: 'a', to: 'b', label: 'go' }],
})

test('Old projects keep their signal values and tints, using only the global visibility list', () => {
  const source = sample()
  for (const retired of ['capsule', 'circle', 'doubleCircle', 'ellipse', 'diamond', 'hexagon']) {
    Object.assign(source.states[0], { shape: retired, hiddenSignals: ['ready', 'enable'] })
    const loaded = parseProject(JSON.stringify(source))
    expect(loaded.visible).toEqual(['ready', 'enable'])
    expect(loaded.states[0]).not.toHaveProperty('hiddenSignals')
    expect(loaded.states[0]).toMatchObject({ shape: 'rect', values: source.states[0].values, tint: '#aabbcc' })
  }
  source.states[0].shape = 'unknown'
  expect(() => parseProject(JSON.stringify(source))).toThrow(/invalid shape/)
})

test('Quick add follows global visibility, and rounding a side state leaves the trunk and its ports fixed', async ({
  page,
}) => {
  const doc = sample()
  doc.states[1].hiddenSignals = ['ready']
  await page.addInitScript(
    ({ key, doc }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
    },
    { key, doc },
  )
  await page.goto('/')
  const side = page.locator('[data-state]:not([data-state="a"]):not([data-state="b"])')
  const trunk = page.locator('[data-edge="forward"] .edge-line')
  const all = page.locator('[data-state]')
  const visible = async (ids) => {
    for (const state of await all.all()) {
      expect(await state.locator('.output').evaluateAll((els) => els.map((el) => el.dataset.signal))).toEqual(
        ids,
      )
    }
  }
  await expect(all).toHaveCount(2)
  await visible(['ready', 'enable'])
  const path = await trunk.getAttribute('d')
  await page.locator('[data-state=b] .node-base').hover()
  await page.locator('[data-source=b][data-quick-add=left]').click()
  await expect(all).toHaveCount(3)
  await visible(['ready', 'enable'])
  await expect(side.locator('.node-base')).toHaveAttribute('stroke', '#aabbcc')
  const position = () => all.evaluateAll((states) => states.map((state) => state.getAttribute('transform')))
  const before = await position()
  await side.locator('.node-base').click()
  await page.getByRole('button', { name: 'Rounded rectangle', exact: true }).click()
  await expect(side).toHaveAttribute('data-shape', 'rounded')
  expect(await position()).toEqual(before)
  expect(await trunk.getAttribute('d')).toEqual(path)
  await page.getByRole('button', { name: 'Back to display settings' }).click()
  await page.getByRole('checkbox', { name: 'ready', exact: true }).click()
  await visible(['enable'])
  await page.reload()
  await expect(all).toHaveCount(3)
  await visible(['enable'])
  await expect(side).toHaveAttribute('data-shape', 'rounded')
})
