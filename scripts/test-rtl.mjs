// End-to-end synthesis input smoke test. Serve only the built app and
// synthetic designs to an isolated browser, with no outside network access.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { blank } from '../src/model.js'
import { generateFsmCode } from '../src/fsmCode.js'
import { saveProjectJSON } from '../tests/fixtures.js'

const btn = (page, name) => page.getByRole('button', { name, exact: true })
const ports = 'reg i_clk_int = 0, i_rstn_sync = 1;'
async function simulate(code, declarations, tests) {
  const cwd = await mkdtemp(join(tmpdir(), 'sm-board-rtl-'))
  try {
    const source = ['module tb;', ports, declarations, code, tests, 'endmodule'].join('\n')
    await writeFile(join(cwd, 'tb.sv'), source)
    execFileSync('iverilog', ['-g2012', '-Wall', '-s', 'tb', '-o', 'tb', 'tb.sv'], { cwd, timeout: 10000 })
    execFileSync('vvp', ['tb'], { cwd, timeout: 10000, stdio: 'inherit' })
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}

async function download(page) {
  await btn(page, 'Generate FSM code').click()
  const dialog = page.getByRole('dialog')
  const text = await dialog.locator('pre').textContent()
  const file = page.waitForEvent('download')
  await btn(dialog, 'Download .sv').click()
  const code = await readFile(await (await file).path(), 'utf8')
  assert.equal(code, text)
  await btn(dialog, 'Close').click()
  return code
}

async function twoStates() {
  const browser = await chromium.launch({
    executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined,
  })
  try {
    const html = await readFile('dist/index.html', 'utf8')
    const page = await browser.newPage({ viewport: { width: 1520, height: 920 } })
    const origin = 'https://sm-board.test/'
    await page.route('**/*', (r) =>
      r.request().url() === origin ? r.fulfill({ contentType: 'text/html', body: html }) : r.abort(),
    )
    await page.goto(origin)
    await btn(page, 'Add state').click()
    await page.locator('svg.drawing [data-state] .node-base').hover()
    await page.locator('[data-quick-add="bottom"]').click()
    const flag = page.locator('.clock-flag')
    await expect(flag).toBeVisible()
    const before = await download(page)
    await flag.dblclick()
    await expect(flag).toHaveCount(0)
    const saved = JSON.parse(await saveProjectJSON(page))
    assert.equal(saved.texts.length, 1)
    assert.equal(saved.texts[0].text, "i_rstn_sync == 1'b0")
    assert.equal(saved.transitions.find((e) => e.from === saved.texts[0].id).to, saved.initial)
    assert.equal(saved.transitions.find((e) => e.from === saved.initial).oneClockConfirmed, true)
    await page.reload()
    await expect(page.locator('svg.drawing [data-state]')).toHaveCount(2)
    await expect(flag).toHaveCount(0)
    const confirmed = await download(page)
    assert.equal(confirmed, before)
    assert.equal(confirmed.match(/i_rstn_sync == 1'b0/g)?.length, 1)
    assert.doesNotMatch(confirmed, /if\s*\(\s*One Clock/)
    await simulate(
      confirmed,
      '',
      `
      initial begin
        #1 i_rstn_sync = 0; #1;
        if (cur_state !== STATE_0) $fatal(1, "Reset");
        i_rstn_sync = 1; #1 i_clk_int = 1; #1;
        if (cur_state !== STATE_1) $fatal(1, "Unconditional transition");
        $display("PASS: canvas to compiled One Clock");
      end`,
    )
  } finally {
    await browser.close()
  }
}

// Three encodings leave 2'b11 unused. The highest global holds RUN,
// a second global and two local branches compete to choose its next state.
const doc = {
  ...blank(),
  initial: 'IDLE',
  states: ['IDLE', 'RUN', 'DONE'].map((id, i) => ({ id, name: id, code: 'S' + i })),
  texts: [
    { id: 'g1', role: 'global', text: 'hold_run', sourceIds: ['RUN'] },
    { id: 'g2', role: 'global', text: 'abort_run', sourceIds: ['RUN'] },
  ],
  transitions: [
    { id: 'p1', from: 'RUN', to: 'DONE', label: 'advance' },
    { id: 'p2', from: 'RUN', to: 'IDLE', label: 'cancel_run' },
    { id: 'hold', from: 'g1', to: 'RUN', label: '' },
    { id: 'abort', from: 'g2', to: 'IDLE', label: '' },
  ],
}
await twoStates()
for (const beginEnd of [true, false]) {
  const { code, error } = generateFsmCode(doc, { beginEnd })
  assert.equal(error, '')
  await simulate(
    code,
    'reg hold_run, abort_run, advance, cancel_run;',
    `
    task step(input [1:0] start, input [3:0] flags, input [1:0] expected);
      begin
        cur_state = start;
        {hold_run, abort_run, advance, cancel_run} = flags;
        #2 i_clk_int = 1; #1;
        if (cur_state !== expected) $fatal(1, "start %b flags %b got %b expected %b", start, flags, cur_state, expected);
        i_clk_int = 0; #1;
      end
    endtask
    initial begin
      step(RUN, 4'b0000, RUN);
      step(RUN, 4'b0010, DONE);
      step(RUN, 4'b1000, RUN);
      step(RUN, 4'b1010, RUN);
      step(RUN, 4'b1111, RUN);
      step(RUN, 4'b0111, IDLE);
      step(RUN, 4'b0011, DONE);
      step(RUN, 4'b0001, IDLE);
      step(DONE, 4'b1111, DONE);
      step(2'b11, 4'b1111, IDLE);
      $display("PASS: global hold, G/P order, source scope and recovery, beginEnd=${beginEnd}");
    end`,
  )
}

// Pin the fault condition to RUN, send it to IDLE. It must not block a
// transition out of IDLE, and must preempt the local transition out of RUN.
for (const mode of ['binary', 'one-hot']) {
  const { code, error } = generateFsmCode({
    ...doc,
    encoding: { mode },
    texts: [
      {
        id: 'g',
        role: 'global',
        text: 'fault',
        sourceMode: 'following',
        anchor: { id: 'RUN', ax: -1, ay: 0, dx: 0, dy: 0 },
      },
    ],
    transitions: [
      { id: 'g0', from: 'g', to: 'IDLE', label: '' },
      { id: 'p0', from: 'IDLE', to: 'RUN', label: 'One Clock' },
      { id: 'p1', from: 'RUN', to: 'DONE', label: 'One Clock' },
    ],
  })
  assert.equal(error, '')
  assert.match(code, /\(fault\) && \(cur_state >= RUN\)/)
  await simulate(
    code,
    'reg fault = 1;',
    `
    initial begin
      #1 i_rstn_sync = 0; #1 i_rstn_sync = 1;
      #1 i_clk_int = 1; #1 i_clk_int = 0;
      if (cur_state !== RUN) $fatal(1, "Before anchor");
      #1 i_clk_int = 1; #1 i_clk_int = 0;
      if (cur_state !== IDLE) $fatal(1, "At anchor");
      fault = 0;
      repeat (2) begin #1 i_clk_int = 1; #1 i_clk_int = 0; end
      if (cur_state !== DONE) $fatal(1, "Inactive condition");
      fault = 1;
      #1 i_clk_int = 1; #1;
      if (cur_state !== IDLE) $fatal(1, "After anchor");
      $display("PASS: ${mode} inclusive anchor independent of destination");
    end`,
  )
}

// A09. C follows B in the list but has a lower manual ID. Binary and One-hot
// compare against B's code, Gray and Custom enumerate B and C explicitly.
for (const [encoding, width, unused] of [
  [{ mode: 'binary' }, 3, [1, 3, 4, 5, 6]],
  [{ mode: 'gray' }, 2, [2]],
  [{ mode: 'one-hot' }, 8, [0, 2, 3, 5, 129, 132, 255]],
  [{ mode: 'custom', width: 3, customByStateId: { A: '6', B: '1', C: '5' } }, 3, [0, 2, 3, 4, 7]],
]) {
  const { code, error } = generateFsmCode({
    ...blank(),
    encoding,
    initial: 'B',
    states: ['A', 'B', 'C'].map((id, i) => ({ id, name: id, code: ['S0', 'S7', 'S2'][i] })),
    texts: [
      { id: 'unused', role: 'global', text: "1'b1", sourceIds: [] },
      { id: 'first', role: 'global', text: 'retry', sourceIds: ['A', 'B'] },
      { id: 'second', role: 'global', text: 'fault', sourceMode: 'following' },
      { id: 'all', role: 'global', text: 'restart' },
    ],
    transitions: [
      { id: 'e0', from: 'unused', to: 'C', label: '' },
      { id: 'e1', from: 'first', to: 'A', label: 'enabled' },
      { id: 'e2', from: 'second', to: 'B', label: 'skip' },
      { id: 'e3', from: 'second', to: 'A', label: 'One Clock' },
      { id: 'e4', from: 'all', to: 'C', label: '' },
    ],
  })
  assert.equal(error, '')
  await simulate(
    code,
    'reg retry, enabled, fault, skip, restart;',
    `
    task step(input [${width - 1}:0] start, input [4:0] flags, input [${width - 1}:0] expected);
      begin
        cur_state = start;
        {retry, enabled, fault, skip, restart} = flags;
        #2 i_clk_int = 1; #1;
        if (cur_state !== expected) $fatal(1, "start %b flags %b got %b expected %b", start, flags, cur_state, expected);
        i_clk_int = 0; #1;
      end
    endtask
    initial begin
      step(A, 5'b11001, A);
      step(B, 5'b11000, A);
      step(C, 5'b11000, C);
      step(B, 5'b10000, B);
      step(C, 5'b00110, ${encoding.mode === 'binary' || encoding.mode === 'one-hot' ? 'A' : 'B'});
      step(B, 5'b00110, B);
      step(B, 5'b00100, A);
      step(C, 5'b00100, A);
      step(A, 5'b00111, A);
      step(A, 5'b00001, C);
      ${unused.map((n) => 'step(' + n + ", 5'b11000, B);").join('\n      ')}
      ${unused.map((n) => 'step(' + n + ", 5'b11001, C);").join('\n      ')}
      i_rstn_sync = 0; #1;
      step(A, 5'b11111, B);
      $display("PASS: ${encoding.mode} sparse sources, per-target following, nonzero reset and unused codes");
    end`,
  )
}

// Part 3 samples the current state before the register advances. Check the
// counter at wraparound and let a transition depend on its registered value.
for (const beginEnd of [true, false]) {
  const { code, error, diagnostics } = generateFsmCode(
    {
      ...blank(),
      initial: 'IDLE',
      signals: [
        {
          id: 'c',
          name: 'watchdogtimer',
          kind: 'counter',
          width: 3,
          defaultValue: '6',
          resetCondition: 'reset_counter',
        },
        { id: 'e', name: 'o_ena', width: 1, defaultValue: '0' },
      ],
      states: ['IDLE', 'COUNT', 'PAUSE', 'FAULT', 'CLEAR'].map((name, i) => ({
        id: name,
        name,
        code: 'S' + i,
        values: {
          c: ['Hold', 'Increment', 'Unused', 'Complex Behav', 'Reset'][i],
          e: ['1', 'hold', 'hold', 'Complex Behav', '0'][i],
        },
        ...(name === 'FAULT' && {
          outputNotes: { c: 'Handle fault\nwatchdogtimer <= 0;', e: '用户处理\ro_ena <= 0;' },
        }),
      })),
      transitions: [
        { id: 'a', from: 'IDLE', to: 'COUNT', label: 'One Clock' },
        { id: 'b', from: 'COUNT', to: 'PAUSE', label: "watchdogtimer == 3'd0" },
        { id: 'pause', from: 'PAUSE', to: 'FAULT', label: 'One Clock' },
        { id: 'c', from: 'FAULT', to: 'CLEAR', label: 'One Clock' },
        { id: 'd', from: 'CLEAR', to: 'IDLE', label: 'One Clock' },
      ],
    },
    { beginEnd },
  )
  assert.equal(error, '')
  assert.equal(diagnostics.length, 2)
  await simulate(
    code,
    'reg reset_counter = 0;',
    `
    task tick(input [2:0] state_q, input [2:0] count_q, input enable_q);
      begin
        #1 i_clk_int = 1; #1;
        if (cur_state !== state_q || watchdogtimer !== count_q || o_ena !== enable_q)
          $fatal(1, "state %d count %d enable %d", cur_state, watchdogtimer, o_ena);
        i_clk_int = 0;
      end
    endtask
    initial begin
      #1 i_rstn_sync = 0; #1;
      if (cur_state !== IDLE || watchdogtimer !== 6 || o_ena !== 0) $fatal(1, "Output reset");
      i_rstn_sync = 1;
      tick(COUNT, 6, 1);
      tick(COUNT, 7, 1);
      reset_counter = 1;
      tick(COUNT, 6, 1);
      reset_counter = 0;
      tick(COUNT, 7, 1);
      tick(COUNT, 0, 1);
      tick(PAUSE, 1, 1);
      // PAUSE uses the Unused preset. The live count stays at 1.
      tick(FAULT, 1, 1);
      tick(CLEAR, 1, 1);
      tick(IDLE, 6, 0);
      $display("PASS: counter priority, wrap, Unused, output hold, complex TODO, beginEnd=${beginEnd}");
    end`,
  )
}

// Follow real transitions, including a Hold path and the two different values
// on entry to MERGE. The G rule introduces the only high entry to BYPASS.
for (const beginEnd of [true, false]) {
  const names = [
    'IDLE',
    'ONE_A',
    'BYPASS',
    'HOLD_WAIT',
    'MERGE',
    'ON_AGAIN',
    'DISABLE_STAGE_A',
    'ONE_B',
    'DISABLE_STAGE_B',
  ]
  const { code, error, parts, diagnostics } = generateFsmCode(
    {
      ...blank(),
      initial: 'IDLE',
      signals: [{ id: 'e', name: 'o_ena', width: 1, defaultValue: '0' }],
      states: names.map((name, i) => ({
        id: name,
        name,
        code: 'S' + i,
        values: { e: ['0', '1', '0', 'Hold', '1', '1', '0', '1', '0'][i] },
      })),
      texts: [{ id: 'g', role: 'global', text: 'restart', sourceIds: ['ON_AGAIN'] }],
      transitions: [
        ['IDLE', 'ONE_A', 'choose_high'],
        ['IDLE', 'BYPASS'],
        ['ONE_A', 'HOLD_WAIT'],
        ['HOLD_WAIT', 'MERGE'],
        ['BYPASS', 'MERGE'],
        ['MERGE', 'ON_AGAIN'],
        ['ON_AGAIN', 'DISABLE_STAGE_A'],
        ['DISABLE_STAGE_A', 'ONE_B'],
        ['ONE_B', 'DISABLE_STAGE_B'],
        ['DISABLE_STAGE_B', 'IDLE'],
        ['g', 'BYPASS'],
      ].map(([from, to, label = 'One Clock'], i) => ({ id: 't' + i, from, to, label })),
    },
    { beginEnd },
  )
  assert.equal(error, '')
  assert.deepEqual(diagnostics, [])
  assert.match(parts[3], /\|\|\n +\(cur_state == DISABLE_STAGE_B\)/)
  assert.equal(parts[3].match(/o_ena <= 1'b1;/g).length, 1)
  assert.equal(parts[3].match(/o_ena <= 1'b0;/g).length, 2)
  assert.doesNotMatch(parts[3], /cur_state == (?:IDLE|ON_AGAIN|HOLD_WAIT)|o_ena <= o_ena/)
  await simulate(
    code,
    'reg choose_high = 1, restart = 0;',
    `
    task tick(input [3:0] want_state, input want_q);
      begin
        #1 i_clk_int = 1; #1;
        if (cur_state !== want_state || o_ena !== want_q)
          $fatal(1, "expected state %d value %d got %d, %d", want_state, want_q, cur_state, o_ena);
        i_clk_int = 0;
      end
    endtask
    initial begin
      #1 i_rstn_sync = 0; #1;
      if (cur_state !== IDLE || o_ena !== 0) $fatal(1, "Output reset");
      i_rstn_sync = 1;
      tick(ONE_A, 0);
      tick(HOLD_WAIT, 1);
      tick(MERGE, 1);
      tick(ON_AGAIN, 1);
      tick(DISABLE_STAGE_A, 1);
      tick(ONE_B, 0);
      tick(DISABLE_STAGE_B, 1);
      tick(IDLE, 0);
      choose_high = 0;
      tick(BYPASS, 0);
      tick(MERGE, 0);
      tick(ON_AGAIN, 1);
      restart = 1;
      tick(BYPASS, 1);
      restart = 0;
      tick(MERGE, 0);
      tick(ON_AGAIN, 1);
      $display("PASS: grouped set, implicit keep, Hold, G and P joins, beginEnd=${beginEnd}");
    end`,
  )
}
