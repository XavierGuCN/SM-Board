import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sections } from '../src/helpTopics.js'

test('Help topics are addressable and every task is available in both languages', () => {
  const ids = new Set()
  function checkEntry(entry) {
    assert.match(entry.id, /^[a-z][a-z0-9-]*$/)
    assert(!ids.has(entry.id), 'Duplicate Help id ' + entry.id)
    ids.add(entry.id)
    checkPair(entry.title)
  }
  function checkPair(row) {
    assert.equal(row.length, 2)
    for (const value of row) assert(value.trim().length > 0)
    assert.match(row[1], /\p{Script=Han}/u)
  }
  for (const group of sections) {
    checkEntry(group)
    assert(group.topics.length > 0)
    for (const topic of group.topics) {
      checkEntry(topic)
      assert(topic.steps?.length || topic.keys?.length, topic.id)
      for (const pair of topic.steps || []) checkPair(pair)
      for (const row of topic.keys || []) {
        checkPair(row.slice(0, 2))
        assert(row[2].trim().length)
      }
      if (topic.tip) checkPair(topic.tip)
    }
  }
})

test('README translations link to each other, the app, requirements and the same screenshots', () => {
  const pages = ['README.md', 'README.en.md']
  const screenshots = pages.map((name, index) => {
    const page = readFileSync(new URL('../' + name, import.meta.url), 'utf8')
    assert(page.includes('(' + pages[1 - index] + ')'))
    assert(page.includes('(docs/requirements.md)'))
    assert(page.includes('(https://sm-board.xaviergu-cn.workers.dev/)'))
    const images = [...page.matchAll(/!\[([^\]]+)\]\((docs\/images\/[^)]+)\)/g)].map((m) => m[2])
    assert(images.length > 0)
    for (const path of images) {
      const image = readFileSync(new URL('../' + path, import.meta.url))
      assert(image.length > 0)
    }
    return images.sort()
  })
  assert.deepEqual(screenshots[0], screenshots[1])
})
