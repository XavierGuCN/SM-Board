import { test, expect } from '@playwright/test'
import { parseProject } from '../src/files.js'
import { diffProjects } from '../src/versionDiff.js'
import { readProjectFile } from '../src/versionStore.js'
import { fixture } from './fixtures.js'

function withSources(sourceIds) {
  const doc = structuredClone(fixture)
  doc.texts[0].sourceIds = sourceIds
  return doc
}

const roundTrip = (doc) => parseProject(JSON.stringify(doc))

function conditionChanges(a, b) {
  return diffProjects(a, b)
    .filter((row) => row.section === 'Global condition')
    .flatMap((row) => row.fields)
}

function activation(enabled) {
  const condition = fixture.texts[0].text
  return {
    key: 'active',
    label: 'Global condition',
    before: enabled ? null : condition,
    after: enabled ? condition : null,
    detail: enabled ? 'Enabled' : 'Disabled',
  }
}

function following() {
  const doc = structuredClone(fixture)
  doc.texts[0].sourceMode = 'following'
  return doc
}

test('Following rules survive project and history imports without freezing the sources', async () => {
  const project = following()
  const snapshot = following()
  snapshot.states.reverse()
  const backup = {
    format: 'StateFlow.history.v1',
    project,
    versions: [{ doc: snapshot, name: 'V01', time: 1, starred: false }],
  }
  const { next, versions } = await readProjectFile(new Blob([JSON.stringify(backup)]))
  for (const doc of [roundTrip(project), next, versions[0].doc]) {
    expect(doc.texts[0].sourceMode).toBe('following')
    expect(doc.texts[0]).not.toHaveProperty('sourceIds')
  }
})

test('Reject unknown source modes, conflicting fixed lists and rules on notes', () => {
  for (const patch of [
    { sourceMode: null },
    { sourceMode: 'unknown' },
    { sourceIds: [] },
    { sourceIds: ['n1'] },
    { role: 'note' },
  ]) {
    const doc = following()
    Object.assign(doc.texts[0], patch)
    expect(() => roundTrip(doc)).toThrow(/source mode/)
  }
})

test('Version diff compares following rules by mode independently of state order', () => {
  const dynamic = following()
  const reordered = following()
  reordered.states.reverse()
  // The target moves from last to first. The rule stays unchanged but now has sources.
  expect(conditionChanges(dynamic, reordered)).toEqual([activation(true)])
  for (const [before, label, effects] of [
    [fixture, 'All states', [activation(false)]],
    [withSources([]), 'No sources', []],
    [withSources(['n2']), 'S2 STATE_2', [activation(false)]],
  ]) {
    expect(conditionChanges(before, dynamic)).toEqual([
      { label: 'Sources', before: label, after: 'From all following states' },
      ...effects,
    ])
  }
})

test('条件来源在项目与版本备份中区分全部、指定集合和空集合，兼容无类型的旧条件', async () => {
  const old = structuredClone(fixture)
  delete old.texts[0].role
  expect(roundTrip(old).texts[0]).not.toHaveProperty('sourceIds')
  old.texts[0].sourceIds = ['n2']
  expect(roundTrip(old).texts[0].sourceIds).toEqual(['n2'])

  const project = withSources(['n1', 'n3'])
  expect(roundTrip(project).texts[0].sourceIds).toEqual(['n1', 'n3'])
  const backup = {
    format: 'StateFlow.history.v1',
    project,
    versions: [fixture, withSources([])].map((doc, i) => ({ doc, name: 'V' + i, time: i, starred: false })),
  }
  const { next, versions } = await readProjectFile(new Blob([JSON.stringify(backup)]))
  expect(next.texts[0].sourceIds).toEqual(['n1', 'n3'])
  expect(versions[0].doc.texts[0]).not.toHaveProperty('sourceIds')
  expect(versions[1].doc.texts[0].sourceIds).toEqual([])
})

test('拒绝格式错误、重复或引用不存在状态的条件来源', () => {
  for (const ids of [null, 'n1', ['n1', 'n1'], ['missing'], ['global0'], [1]]) {
    expect(() => roundTrip(withSources(ids))).toThrow(/source states/)
  }
})

test('版本对比列出来源编号与名称，改名和顺序变更不影响来源集合', () => {
  const before = withSources(['n1', 'n3'])
  const after = withSources(['n3', 'n1'])
  after.states.reverse()
  after.states[4].name = 'NEW_NAME'
  expect(conditionChanges(before, after)).toEqual([])
  expect(conditionChanges(fixture, before)).toEqual([
    { label: 'Sources', before: 'All states', after: 'S1 STATE_1\nS3 STATE_3' },
  ])
  expect(conditionChanges(before, withSources([]))).toEqual([
    { label: 'Sources', before: 'S1 STATE_1\nS3 STATE_3', after: 'No sources' },
    activation(false),
  ])
})

test('删除最后一个来源保留空集合，撤销恢复来源，重做并刷新不扩大为全部状态', async ({ page }) => {
  const project = withSources(['n1'])
  project.texts[0].anchor = null
  await page.addInitScript((doc) => {
    const key = 'stateflow.editor.project.v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(doc))
  }, project)
  const sources = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('stateflow.editor.project.v1')).texts[0].sourceIds)
  await page.goto('/')
  await page.locator('svg.drawing [data-state="n1"] .node-base').click()
  await page.getByRole('button', { name: 'Delete state', exact: true }).click()
  await expect.poll(sources).toEqual([])
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(sources).toEqual(['n1'])
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect.poll(sources).toEqual([])
  await page.reload()
  await expect(page.locator('svg.drawing [data-text="global0"]')).toBeVisible()
  await expect.poll(sources).toEqual([])
})
