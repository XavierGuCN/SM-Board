import { test, expect } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { blank } from '../src/model.js'

test.use({ viewport: { width: 1440, height: 900 } })

const button = (page, name) => page.getByRole('button', { name, exact: true })
const save = (page) => button(page.locator('header.top'), 'Save')
const dot = (page) => page.locator('.save-project .save-dot')
const addState = (page) => button(page.locator('.empty-board'), 'Add state').click()
const choose = async (page, name) => {
  await button(page, 'Project menu').click()
  await page.getByRole('menuitem', { name }).click()
}

async function expectSaveDot(page) {
  await expect(dot(page)).toBeVisible()
  const marker = await dot(page).boundingBox()
  const box = await save(page).boundingBox()
  expect(Math.abs(marker.x + marker.width / 2 - box.x - box.width)).toBeLessThan(10)
  expect(Math.abs(marker.y + marker.height / 2 - box.y)).toBeLessThan(10)
}

test('Without file pickers, browser autosave and Ctrl S downloads leave the original JSON untouched', async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => {
    delete window.showOpenFilePicker
    delete window.showSaveFilePicker
  })
  const original = JSON.stringify(blank('Controller'))
  const file = testInfo.outputPath('Controller.json')
  await writeFile(file, original)
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(file)
  await expect(page.getByRole('dialog')).toContainText(/original JSON file won['’]t change/i, {
    useInnerText: true,
  })
  await button(page.getByRole('dialog'), 'Import project').click()
  await addState(page)
  await expect(page.locator('.state-code')).toHaveText('S0')
  const status = page.locator('.save-status')
  await expect(status).toBeVisible()
  await expect(status).toContainText('Autosaved in browser', { useInnerText: true })
  await page.reload()
  await expect(page.locator('.state-code')).toHaveText('S0')
  await expect(save(page)).toBeVisible()
  await button(page, 'Project menu').click()
  await expect(page.getByRole('menuitem', { name: /Import project.*JSON/i })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /Save as/i })).toBeVisible()
  await button(page, 'Export').click()
  await expect(page.getByRole('menuitem', { name: /PNG/ })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /JSON/ })).toHaveCount(0)
  await button(page, 'Export').click()
  const pending = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await pending
  expect(JSON.parse(await readFile(await download.path(), 'utf8'))).toMatchObject({
    name: 'Controller',
    states: [{ code: 'S0' }],
  })
  expect(await readFile(file, 'utf8')).toBe(original)
  await expect(dot(page)).toBeVisible()
})

// Stub just the browser pickers. Reads, writable streams and atomic closes use
// real files inside the isolated Playwright browser context.
async function withPickers(page) {
  await page.addInitScript(() => {
    window.savePicks = 0
    window.openName = 'source.json'
    window.showOpenFilePicker = async () => {
      const dir = await navigator.storage.getDirectory()
      return [await dir.getFileHandle(window.openName)]
    }
    window.showSaveFilePicker = async () => {
      const dir = await navigator.storage.getDirectory()
      return dir.getFileHandle('copy-' + ++window.savePicks + '.json', { create: true })
    }
  })
  await page.goto('/')
  await page.evaluate(
    async (files) => {
      const dir = await navigator.storage.getDirectory()
      for (const [name, content] of Object.entries(files)) {
        const handle = await dir.getFileHandle(name, { create: true })
        const stream = await handle.createWritable()
        await stream.write(content)
        await stream.close()
      }
    },
    {
      'source.json': JSON.stringify(blank('Controller')),
      'other.json': JSON.stringify(blank('Other')),
      'broken.json': '{',
    },
  )
}

const read = (page, name) =>
  page.evaluate(async (name) => {
    const dir = await navigator.storage.getDirectory()
    try {
      const handle = await dir.getFileHandle(name)
      return (await handle.getFile()).text()
    } catch (error) {
      if (error.name === 'NotFoundError') return null
      throw error
    }
  }, name)

async function expectSaved(page, name, title, states) {
  // An open File snapshot becomes unreadable if close() replaces it mid-read.
  await expect(save(page)).toBeEnabled()
  await expect
    .poll(async () => JSON.parse((await read(page, name)) || 'null'))
    .toMatchObject({
      name: title,
      states: states.map((code) => ({ code })),
    })
}

async function openSource(page) {
  await withPickers(page)
  await button(page.locator('.empty-board'), 'Import project').click()
  await button(page.getByRole('dialog'), 'Import project').click()
  await expect(button(page, 'Project menu')).toContainText('Controller')
}

test('Save and Ctrl S write to the imported project, browser autosave does not', async ({ page }) => {
  await openSource(page)
  await expect(dot(page)).toBeHidden()
  await addState(page)
  await expect(dot(page)).toBeVisible()
  await button(page, 'Undo').click()
  await expect(dot(page)).toBeHidden()
  await button(page, 'Redo').click()
  await expect(dot(page)).toBeVisible()
  await expectSaved(page, 'source.json', 'Controller', [])
  await save(page).click()
  await expectSaved(page, 'source.json', 'Controller', ['S0'])
  await expect(dot(page)).toBeHidden()
  await button(page, 'Undo').click()
  await expect(dot(page)).toBeVisible()
  await page.keyboard.press('Control+s')
  await expectSaved(page, 'source.json', 'Controller', [])
  await expect(dot(page)).toBeHidden()
  expect(await page.evaluate(() => window.savePicks)).toBe(0)
})

test('First save asks for a path, subsequent saves reuse it until a new project is created', async ({
  page,
}) => {
  await withPickers(page)
  await expect(save(page)).toBeVisible()
  await expect(dot(page)).toBeHidden()
  await addState(page)
  await expectSaveDot(page)
  await save(page).click()
  await expectSaved(page, 'copy-1.json', 'Untitled project', ['S0'])
  await expect(dot(page)).toBeHidden()
  await button(page, 'Undo').click()
  await save(page).click()
  await expectSaved(page, 'copy-1.json', 'Untitled project', [])
  expect(await page.evaluate(() => window.savePicks)).toBe(1)
  await choose(page, 'New project')
  await page.getByLabel('Project name').fill('Second')
  await button(page, 'Create').click()
  await save(page).click()
  await expectSaved(page, 'copy-2.json', 'Second', [])
  await expectSaved(page, 'copy-1.json', 'Untitled project', [])
})

test('Save as changes the destination without altering the imported file', async ({ page }) => {
  await openSource(page)
  await addState(page)
  await choose(page, /Save as/i)
  await expectSaved(page, 'copy-1.json', 'Controller', ['S0'])
  await expect(dot(page)).toBeHidden()
  await expectSaved(page, 'source.json', 'Controller', [])
  await button(page, 'Undo').click()
  await save(page).click()
  await expectSaved(page, 'copy-1.json', 'Controller', [])
  expect(await page.evaluate(() => window.savePicks)).toBe(1)
})

test('A cancelled or invalid import does not redirect the next save', async ({ page }) => {
  await openSource(page)
  await page.evaluate(() => {
    window.openName = 'other.json'
  })
  await choose(page, /Import project/)
  await button(page.getByRole('dialog'), 'Cancel').click()
  await page.evaluate(() => {
    window.openName = 'broken.json'
  })
  await choose(page, /Import project/)
  await expect(page.locator('.toast')).toContainText(/invalid JSON/i)
  await addState(page)
  await save(page).click()
  await expectSaved(page, 'source.json', 'Controller', ['S0'])
  await expectSaved(page, 'other.json', 'Other', [])
  expect(await read(page, 'broken.json')).toBe('{')
})

test('Write failure reports an error and leaves the source file intact', async ({ page }) => {
  await openSource(page)
  await addState(page)
  await page.evaluate(() => {
    FileSystemFileHandle.prototype.createWritable = async () => {
      throw new DOMException('File write denied', 'NotAllowedError')
    }
  })
  await save(page).click()
  await expect(page.locator('.toast')).toContainText(/fail|could not|unable|denied|error|couldn['’]t/i)
  await expect(dot(page)).toBeVisible()
  await expectSaved(page, 'source.json', 'Controller', [])
  await expect(page.locator('.state-code')).toHaveText('S0')
})

test('Cancelling Save as keeps the unsaved indicator and original file link', async ({ page }) => {
  await openSource(page)
  await addState(page)
  await page.evaluate(() => {
    window.showSaveFilePicker = async () => {
      throw new DOMException('Cancelled', 'AbortError')
    }
  })
  await choose(page, /Save as/i)
  await expect(save(page)).toBeEnabled()
  await expect(dot(page)).toBeVisible()
  await expect(save(page)).toHaveAttribute('title', /source\.json/)
  await expectSaved(page, 'source.json', 'Controller', [])
})

test('Save only marks its own snapshot clean when the file finishes writing', async ({ page }) => {
  await openSource(page)
  await addState(page)
  await page.evaluate(() => {
    const close = FileSystemWritableFileStream.prototype.close
    FileSystemWritableFileStream.prototype.close = async function () {
      await new Promise((resolve) => {
        window.finishClose = resolve
      })
      return close.call(this)
    }
  })
  await save(page).click()
  await page.waitForFunction(() => typeof window.finishClose === 'function')
  await expect(dot(page)).toBeVisible()
  await button(page, 'Undo').click()
  await expect(page.locator('.empty-board')).toBeVisible()
  await page.evaluate(() => window.finishClose())
  await expect(save(page)).toBeEnabled()
  await expectSaved(page, 'source.json', 'Controller', ['S0'])
  await expect(dot(page)).toBeVisible()
  await button(page, 'Redo').click()
  await expect(dot(page)).toBeHidden()
})

test('Small screens show where changes are saved and warn when browser storage fails', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')
  const status = page.locator('.save-status')
  await expect(status).toBeInViewport({ ratio: 1 })
  await expect(status).toContainText(/browser/i, { useInnerText: true })
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'stateflow.editor.project.v1') throw new DOMException('Storage full', 'QuotaExceededError')
      return setItem.call(this, key, value)
    }
  })
  await addState(page)
  await expect(status).toContainText('Unsaved', { useInnerText: true })
  await expect(status).toBeInViewport({ ratio: 1 })
  await expectSaveDot(page)
})

test('Fit and fullscreen no longer share near-identical corner icons', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Create canvas').click()
  const fit = button(page, 'Fit to view').locator('svg')
  await expect(fit).toBeVisible()
  if (!(await page.evaluate(() => document.fullscreenEnabled))) return
  const full = button(page, 'Toggle fullscreen').locator('svg')
  await expect(full).toBeVisible()
  expect(await fit.innerHTML()).not.toBe(await full.innerHTML())
  expect([await fit.getAttribute('class'), await full.getAttribute('class')]).not.toEqual([
    expect.stringMatching(/\blucide-scan\b(?!-)/),
    expect.stringMatching(/\blucide-maximize\b(?!-)/),
  ])
})

test('A browser draft resumes the linked file and Ctrl S includes the current inline edit', async ({
  page,
}) => {
  await openSource(page)
  await addState(page)
  await page.reload()
  await expect(save(page)).toHaveAttribute('title', /source\.json/)
  await expect(dot(page)).toBeVisible()
  await page.locator('.node .state-name').dblclick()
  await page.keyboard.insertText('READY')
  await page.keyboard.press('Control+s')
  await expect(dot(page)).toBeHidden()
  const doc = JSON.parse(await read(page, 'source.json'))
  expect(doc.states[0].name).toBe('READY')
  expect(doc).not.toHaveProperty('_fileToken')
  expect(await page.evaluate(() => window.savePicks)).toBe(0)
})

test('An external modification cannot be overwritten by a stale browser draft', async ({ page }) => {
  await openSource(page)
  await addState(page)
  await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory()
    const handle = await dir.getFileHandle('source.json')
    const writer = await handle.createWritable()
    await writer.write('external changes')
    await writer.close()
  })
  await save(page).click()
  await expect(page.locator('.toast')).toContainText('changed on disk')
  await expect(dot(page)).toBeVisible()
  expect(await read(page, 'source.json')).toBe('external changes')
  await page.keyboard.press('Control+Shift+s')
  await expectSaved(page, 'copy-1.json', 'Controller', ['S0'])
  await expect(dot(page)).toBeHidden()
})

test('A history backup cannot become the destination of a normal Save', async ({ page }) => {
  await withPickers(page)
  const doc = blank('Backup')
  const backup = JSON.stringify({
    format: 'StateFlow.history.v1',
    project: doc,
    versions: [{ name: 'V01', starred: false, time: 1, doc }],
  })
  await page.evaluate(async (data) => {
    const dir = await navigator.storage.getDirectory()
    const handle = await dir.getFileHandle('source.json')
    const writer = await handle.createWritable()
    await writer.write(data)
    await writer.close()
  }, backup)
  await choose(page, /Import project/)
  await button(page.getByRole('dialog'), 'Import project').click()
  await addState(page)
  await save(page).click()
  await expectSaved(page, 'copy-1.json', 'Backup', ['S0'])
  expect(await read(page, 'source.json')).toBe(backup)
})

test('Project actions remain visible without covering the save status', async ({ page }) => {
  await page.goto('/')
  await expect(save(page)).toBeVisible()
  for (const width of [320, 375, 621, 704, 940, 991, 1091, 1201, 1251, 1366, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    const status = await page.locator('.save-status').boundingBox()
    const theme = await page.locator('.themes').boundingBox()
    expect(status.x + status.width).toBeLessThan(theme.x)
    await expect(button(page, 'Export')).toBeInViewport({ ratio: 1 })
    for (const action of ['Output signals', 'Transition coverage', 'Transition table']) {
      const control = button(page, action)
      await expect(control.locator('svg:visible,span:visible').first()).toBeVisible()
    }
  }
})

test('Uncommitted typing shows the dot, Escape removes it, and view changes do not affect it', async ({
  page,
}) => {
  await withPickers(page)
  await addState(page)
  await save(page).click()
  await expect(dot(page)).toBeHidden()
  await button(page, 'Zoom out').click()
  await button(page, 'Fit to view').click()
  await page.locator('.node .state-name').dblclick()
  await expect(dot(page)).toBeHidden()
  await page.keyboard.insertText('PENDING')
  await expect(dot(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dot(page)).toBeHidden()
  await expect(page.locator('.node .state-name')).toHaveText('STATE_0')
  await page.reload()
  await expect(save(page)).toHaveAttribute('title', /copy-1\.json/)
  await expect(dot(page)).toBeHidden()
  expect(JSON.parse(await read(page, 'copy-1.json'))).not.toHaveProperty('_jsonDirty')
})

test('The dot follows the active canvas, even after a reload and a version switch', async ({ page }) => {
  await openSource(page)
  // Start with the same saved contents so only a later edit marks this tab as dirty.
  await page.getByRole('tab', { name: 'Working draft', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click()
  const version = page.getByRole('tab', { name: /^V01/ })
  await expect(version).toHaveAttribute('aria-selected', 'true')
  await expect(dot(page)).toBeHidden()
  await addState(page)
  await expect(dot(page)).toBeVisible()
  await page.reload()
  await expect(version).toHaveAttribute('aria-selected', 'true')
  await expect(dot(page)).toBeVisible()
  await page.getByRole('tab', { name: 'Working draft' }).click()
  await expect(page.locator('.empty-board')).toBeVisible()
  await expect(dot(page)).toBeHidden()
  await version.click()
  await expect(dot(page)).toBeVisible()
  await save(page).click()
  await expect(dot(page)).toBeHidden()
})
