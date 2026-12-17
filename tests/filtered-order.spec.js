import { test, expect } from '@playwright/test'
import { moveVisibleSignal } from '../src/order.js'
import { fixture } from './fixtures.js'

test('筛选后调整顺序仅调换可见信号，隐藏项位置、输出值和画布显隐保持不变', () => {
  const visible = fixture.signals.filter((_, i) => [1, 3, 6].includes(i))
  const draft = moveVisibleSignal(fixture, visible, 'sig_6', 0)
  expect(draft.signals).toEqual([0, 6, 2, 1, 4, 5, 3, 7].map((i) => fixture.signals[i]))
  expect(draft.states).toBe(fixture.states)
  expect(draft.visible).toBe(fixture.visible)
  const reordered = draft.signals.filter((s) => visible.includes(s))
  expect(moveVisibleSignal(draft, reordered, 'sig_6', 2)).toEqual(fixture)
})

test('保留草稿中的最新信号属性，拒绝移动已隐藏信号或越界操作', () => {
  const visible = fixture.signals.slice(2, 4)
  const signals = fixture.signals.slice()
  signals[2] = { ...signals[2], name: 'changed' }
  const draft = { ...fixture, signals }
  expect(moveVisibleSignal(draft, visible, 'sig_2', 1).signals[3]).toBe(signals[2])
  expect(moveVisibleSignal(draft, visible, 'sig_0', 1)).toBe(draft)
  expect(moveVisibleSignal(draft, visible, 'sig_2', 2)).toBe(draft)
  expect(moveVisibleSignal(draft, visible, 'sig_2', 0)).toBe(draft)
})
