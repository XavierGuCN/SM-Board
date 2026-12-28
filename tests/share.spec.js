import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fixture } from './fixtures.js'
import { parseProject } from '../src/files.js'
import { validateProject } from '../cloudflare/validate-project.mjs'

test.skip(
  process.env.SM_BOARD_SHARE_LOCAL !== '1' ||
    new URL(process.env.TEST_URL || 'http://localhost').hostname !== '127.0.0.1',
  'Isolated local Worker only',
)
test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 5000 })
const key = 'stateflow.editor.project.v1'
const button = (p, name) => p.getByRole('button', { name, exact: true })
const stored = (p, k = key) => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), k)
const title = (p) => p.locator('header .project-title')
const load = async (p, doc) => {
  await p.addInitScript(
    ({ key, doc }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
    },
    { key, doc },
  )
  await p.goto('/')
  await expect(title(p)).toHaveText(doc.name)
}
const rename = async (p, name) => {
  await button(p, 'Project menu').click()
  await p.getByRole('menuitem', { name: 'Rename' }).click()
  await p.getByLabel('Project name', { exact: true }).fill(name)
  await p.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(title(p)).toHaveText(name)
}
const open = async (p) => {
  await button(p, 'Share').click()
  await expect(p.locator('#share-expiry')).toHaveValue('30')
}
const create = async (p) => {
  await open(p)
  await button(p, 'Create link').click()
  const link = p.getByLabel('Share link', { exact: true })
  await expect(link).toBeVisible()
  return link.inputValue()
}
const gone = 'This shared project has expired or is no longer available.'
const design = () => {
  const doc = structuredClone(fixture)
  doc.projectId = 'local-source'
  doc.encoding = {
    mode: 'custom',
    width: 4,
    customByStateId: Object.fromEntries(doc.states.map((s, i) => [s.id, String(i + 1)])),
  }
  doc.lintIgnores = [{ rule: 'RT06', fingerprint: 'a'.repeat(32) }]
  doc.states[0].note = '备注 «中» & Ω'
  doc.states[0].rich = {
    note: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: doc.states[0].note, marks: [{ type: 'italic' }, { type: 'bold' }] }],
        },
      ],
    },
  }
  doc.transitions[0].label = "count < 5 &&\nready == 1'b1"
  doc.groups = [{ id: 'g', name: 'Group 1', ids: ['n0', 'n1'], border: 'dashed' }]
  return doc
}
test('owner and independent recipient, browser draft and history, update, renew, revoke and isolated copy', async ({
  page,
  browser,
  baseURL,
}) => {
  const calls = []
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.url().includes('/api/shares')) calls.push(r.method())
  })
  const doc = design()
  await load(page, doc)
  await rename(page, 'Design 01')
  expect(calls).toEqual([])
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const source = await stored(page)
  const url = await create(page)
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/s\/[\w-]{22}$/)
  const api = url.replace('/s/', '/api/shares/')
  const owner = await stored(page, 'smboard.shares.v1.' + source.projectId)
  expect(owner.token).toHaveLength(43)
  await button(page, 'Copy link').click()
  await expect(button(page, 'Copied')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url)
  await page.keyboard.press('Escape')
  const context = await browser.newContext({ baseURL })
  const viewer = await context.newPage()
  viewer.on('pageerror', (e) => errors.push(e.message))
  try {
    await load(viewer, {
      ...fixture,
      name: 'Unfinished draft',
      projectId: 'recipient-work',
      _jsonDirty: true,
    })
    await button(viewer, 'Version history').click()
    await viewer.getByLabel('Version name', { exact: true }).fill('Keep my version')
    await button(viewer, 'Save version').click()
    await expect(button(viewer, 'View version Keep my version')).toBeVisible()
    const draft = await stored(viewer)
    const snapshot = await (await context.request.get(api)).json()
    expect(snapshot.projectId).toBeUndefined()
    expect(JSON.stringify(snapshot)).not.toContain(owner.token)
    expect(snapshot.states[0].rich).toEqual(doc.states[0].rich)
    expect(snapshot.transitions[0].label).toEqual(doc.transitions[0].label)
    expect(snapshot.signals).toEqual(source.signals)
    expect(snapshot.encoding).toEqual(doc.encoding)
    expect(snapshot.lintIgnores).toEqual(doc.lintIgnores)
    expect(snapshot.groups).toHaveLength(1)
    const saved = await viewer.evaluate(() => JSON.stringify(localStorage))
    await viewer.goto(url)
    await expect(viewer.getByText('View only', { exact: true })).toBeVisible()
    await expect(title(viewer)).toHaveText('Design 01')
    await expect(viewer.locator('.lint-summary,.lint-panel,.lint-overlay')).toHaveCount(0)
    await expect(button(viewer, 'State Encoding')).toHaveCount(0)
    await expect(viewer.locator('[data-group]')).toHaveCount(1)
    await button(viewer, 'Dark theme').click()
    await button(viewer, 'Display options').click()
    await viewer.getByLabel('Show conditions', { exact: true }).click()
    await button(viewer, 'Light theme').click()
    expect(await viewer.evaluate(() => JSON.stringify(localStorage))).toEqual(saved)
    await rename(page, 'Design 02')
    expect(calls).toEqual(['GET', 'POST'])
    await viewer.reload()
    await expect(title(viewer)).toHaveText('Design 01')
    await open(page)
    await page.route(api, (r) => r.fulfill({ status: 503 }), { times: 1 })
    await button(page, 'Update shared project').click()
    await expect(page.locator('.share-panel [role=alert]')).toContainText('temporarily unavailable')
    await viewer.reload()
    await expect(title(viewer)).toHaveText('Design 01')
    await button(page, 'Update shared project').click()
    await expect(page.getByText('Shared project updated.')).toBeVisible()
    await expect(page.getByLabel('Share link', { exact: true })).toHaveValue(url)
    expect((await stored(page, 'smboard.shares.v1.' + source.projectId)).expiresAt).toBe(owner.expiresAt)
    await page.locator('#share-expiry').selectOption('90')
    await button(page, 'Renew').click()
    await expect(page.getByText('Link renewed.')).toBeVisible()
    await viewer.reload()
    await expect(title(viewer)).toHaveText('Design 02')
    await button(viewer, 'Display options').click()
    await viewer.getByLabel('Show conditions', { exact: true }).click()
    await button(viewer, 'Edit a copy').click()
    await expect(title(viewer)).toHaveText('Design 02 (Copy)')
    const id = new URL(viewer.url()).searchParams.get('copy')
    expect(id).not.toBe(source.projectId)
    const copy = await stored(viewer, 'stateflow.editor.copy.v1.' + id)
    expect(copy.projectId).toBe(id)
    expect(copy._jsonDirty).toBeTruthy()
    expect(copy._activeVersionId).toBeUndefined()
    expect(copy._fileToken).toBeUndefined()
    for (const k of [
      'states',
      'groups',
      'texts',
      'signals',
      'visible',
      'transitions',
      'showLabels',
      'encoding',
      'lintIgnores',
    ])
      expect(copy[k]).toEqual(snapshot[k])
    expect(await stored(viewer)).toEqual(draft)
    expect(
      await viewer.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('smboard.shares.'))),
    ).toEqual([])
    await button(viewer, 'Version history').click()
    await expect(viewer.getByText('No saved versions')).toBeVisible()
    await expect(button(viewer, 'View version Keep my version')).toHaveCount(0)
    await viewer.keyboard.press('Escape')
    await rename(viewer, 'My branch')
    await viewer.reload()
    await expect(title(viewer)).toHaveText('My branch')
    const newUrl = await create(viewer)
    expect(newUrl).not.toEqual(url)
    expect((await (await context.request.get(api)).json()).name).toBe('Design 02')
    await viewer.goBack()
    await expect(title(viewer)).toHaveText('Design 02')
    await viewer.goForward()
    await expect(title(viewer)).toHaveText('My branch')
    await button(page, 'Revoke link').click()
    await expect(page.getByText('Link revoked.')).toBeVisible()
    await viewer.goBack()
    await expect(viewer.getByText(gone)).toBeVisible()
    await viewer.reload()
    await expect(viewer.getByText(gone)).toBeVisible()
    await viewer.getByRole('link', { name: 'Open SM-Board' }).click()
    await expect(title(viewer)).toHaveText('Unfinished draft')
    expect(await stored(viewer)).toEqual(draft)
    await button(viewer, 'Version history').click()
    await expect(button(viewer, 'View version Keep my version')).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    await context.close()
  }
})

test('size check, cancellation and storage failures stop creation before the upload', async ({ page }) => {
  await load(page, design())
  const writes = []
  page.on('request', (req) => {
    if (req.method() !== 'GET') writes.push(req.method())
  })
  await page.route(
    '**/api/shares/config',
    async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), maxBytes: 1024 } })
    },
    { times: 1 },
  )
  await open(page)
  await button(page, 'Create link').click()
  await expect(page.locator('.share-error')).toContainText('sharing limit')
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    window.turnstile.render = (_, options) => {
      window.proof = options.callback
      return 1
    }
  })
  await open(page)
  await button(page, 'Create link').click()
  await expect(button(page, 'Creating…')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.evaluate(() => window.proof('local-token'))
  await page.reload()
  await open(page)
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  await button(page, 'Create link').click()
  await expect(page.locator('.share-error')).toContainText('browser storage')
  expect(writes).toEqual([])
})

test('invalid links, expiry on screen and full browser storage fail safely', async ({ page }) => {
  await page.goto('/s/not-an-id')
  await expect(page.getByText(gone)).toBeVisible()
  await load(page, design())
  const url = await create(page)
  await page.goto(url)
  await expect(page.locator('.share-viewer')).toBeVisible()
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  await button(page, 'Edit a copy').click()
  await expect(page.locator('[role=alert]')).toContainText('Could not create')
  await expect(page).toHaveURL(url)
  await page.route('**/api/shares/*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'x-share-expires': String(Date.now() + 900) },
    })
  })
  await page.reload()
  await expect(page.locator('.share-viewer')).toBeVisible()
  await expect(page.getByText(gone)).toBeVisible()
  await expect(page.locator('.share-viewer')).toHaveCount(0)
})
// Compare rendered order, priorities, destinations, conditions, notes and every
// coverage cell without printing private fixture values into test output.
const tableRows = (p) =>
  p.locator('dialog .td-state, dialog .td-transition').evaluateAll((rows) =>
    rows.map((row) => {
      const text = (selector) => row.querySelector(selector)?.textContent || ''
      const field = (selector) => {
        const node = row.querySelector(selector)
        return node?.querySelector('.td-placeholder') ? '' : node?.textContent || ''
      }
      return row.dataset.stateId
        ? [row.dataset.stateId, field('[data-field=name]'), field('.td-state-note [data-field=note]')]
        : [
            row.dataset.edgeId,
            text('.td-main th'),
            text('.td-destination'),
            field('[data-field=text]'),
            field('[data-field=label]'),
            field('.td-note [data-field=note]'),
            text('.td-sources'),
          ]
    }),
  )
const coverage = (p) =>
  p
    .locator('dialog .tt-matrix td[data-to]')
    .evaluateAll((cells) =>
      cells.map((cell) => [cell.parentElement.dataset.from, cell.dataset.to, cell.getAttribute('aria-label')]),
    )
for (const name of ['A', 'B'])
  test('local private ' + name + ' across Worker, graph and tables', async ({ page, browser }) => {
    test.skip(!process.env.SM_BOARD_FIXTURE_DIR, 'Optional private input')
    const doc = parseProject(await readFile(join(process.env.SM_BOARD_FIXTURE_DIR, name + '.json'), 'utf8'))
    await load(page, doc)
    const url = await create(page)
    const viewer = await browser.newPage()
    try {
      const raw = await stored(page)
      delete raw._jsonDirty
      delete raw._activeVersionId
      const canonical = validateProject(JSON.stringify(raw))
      const result = await viewer.request.get(url.replace('/s/', '/api/shares/'))
      expect((await result.text()) === canonical).toBe(true)
      await viewer.goto(url)
      await expect(viewer.locator('[data-state]')).toHaveCount(doc.states.length)
      await expect(viewer.locator('[data-edge]')).toHaveCount(doc.transitions.length)
      await expect(viewer.locator('[data-group]')).toHaveCount(doc.groups.length)
      await page.keyboard.press('Escape')
      await button(page, 'Transition table').click()
      await button(viewer, 'Transition table').click()
      await expect(viewer.locator('.td-state')).toHaveCount(doc.states.length)
      expect(JSON.stringify(await tableRows(viewer)) === JSON.stringify(await tableRows(page))).toBe(true)
      await button(page, 'Close').click()
      await button(viewer, 'Close').click()
      await button(page, 'Transition coverage').click()
      await button(viewer, 'Transition coverage').click()
      await expect(viewer.locator('.tt-connected').first()).toBeVisible()
      const cells = await coverage(viewer)
      expect(cells).toHaveLength(doc.states.length ** 2)
      expect(JSON.stringify(cells) === JSON.stringify(await coverage(page))).toBe(true)
      await button(viewer, 'Close').click()
      await button(viewer, 'Output signals').click()
      await expect(viewer.locator('.sm-static-value')).toHaveCount(doc.states.length * doc.signals.length)
    } finally {
      await viewer.close()
    }
  })

test('async Turnstile script uses the SDK callback, loads on demand and retries network failure', async ({
  page,
}) => {
  await load(page, design())
  await page.evaluate(() => {
    delete window.turnstile
  })
  let loads = 0
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js*', async (route) => {
    const url = new URL(route.request().url())
    if (++loads === 1) return route.abort()
    expect(url.searchParams.get('render')).toBe('explicit')
    expect(url.searchParams.get('onload')).toBeTruthy()
    await route.fulfill({
      contentType: 'text/javascript',
      body: `
      window.turnstile = {
        ready() { throw Error('Do not call ready on an asynchronous script') },
        render(host, options) { options.callback('local-token'); return 1 },
        remove() {}
      }
      window[${JSON.stringify(url.searchParams.get('onload'))}]()
    `,
    })
  })
  await open(page)
  expect(loads).toBe(0)
  await button(page, 'Create link').click()
  await expect(page.locator('.share-error')).toContainText('Could not load verification')
  await button(page, 'Create link').click()
  await expect(button(page, 'Revoke link')).toBeVisible()
  expect(loads).toBe(2)
})
