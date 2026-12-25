// What the engine says of the session, as the posted state carries it.

import { expect, test } from 'claude-code/testing'

import { focusAfter, questionOf } from '../hooks/session'
import { NOW, START, draws, step, world } from './world'

const usage = (input_tokens: number, output_tokens: number) => ({
  input_tokens,
  output_tokens,
  cache_creation_input_tokens: 10,
  cache_read_input_tokens: 100,
  model: 'claude-opus-5-6',
})

test("the main thread's turn, its tool, its question and its effort follow the events", async ($, on) => {
  const w = world(on, { decision: 'ask' })
  await $.session.start(START)
  await $.turn.start({ text: 'hello', turnId: 't' })
  await step($, 'high')
  await $.tool.check({ tool: 'Bash', input: { command: 'npm test' }, tool_use_id: 'u1' } as never)
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  await draws($, 'u1', 'Bash', { command: 'npm test' })
  const asking = await w.state()
  expect(asking.turn).toEqual({ isRunning: true, startedAt: NOW, tool: 'Bash' })
  expect(asking.question).toEqual({ text: 'Allow Bash: npm test?', at: NOW })
  expect(asking.effort).toBe('high')
  await $.session.state({ status: 'busy' })
  expect([(await w.state()).turn?.tool, (await w.state()).question]).toEqual(['Bash', null])
  await step($, 'low')
  const thinking = await w.state()
  expect([thinking.turn?.tool, thinking.effort]).toEqual([null, 'low'])
  await $.turn.complete({ answer: '', durationMs: 5, isAborted: false, turnId: 't', reason: 'answer' })
  expect((await w.state()).turn).toEqual({ isRunning: false, startedAt: null, tool: null })
})

test('the question is the one of the dialog on screen, whatever else is checked meanwhile', async ($, on) => {
  const w = world(on, { decision: 'ask' })
  const text = async () => (await w.state()).question?.text
  await $.session.start(START)
  await $.turn.start({ text: 'hello', turnId: 't' })
  // Two calls checked at once: the second waits behind the dialog of the first.
  await $.tool.check({ tool: 'WebFetch', input: { url: 'https://example.com/' }, tool_use_id: 'u1' } as never)
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  await draws($, 'u1', 'WebFetch', { url: 'https://example.com/' })
  await $.tool.check({ tool: 'WebFetch', input: { url: 'https://example.org/' }, tool_use_id: 'u2', agentId: 'a1' } as never)
  expect(await text()).toBe('Allow WebFetch: https://example.com/?')
  // Answered: the engine goes on waiting, on the next dialog.
  await draws($, 'u2', 'WebFetch', { url: 'https://example.org/' })
  expect(await text()).toBe('Allow WebFetch: https://example.org/?')
  await $.session.state({ status: 'busy' })
  expect(await text()).toBeUndefined()
})

test('a call that auto mode settled is not what a later dialog asks', async ($, on) => {
  const w = world(on, { decision: 'ask' })
  await $.session.start(START)
  await $.tool.check({ tool: 'Bash', input: { command: 'npm test' }, tool_use_id: 'u1', agentId: 'a1' } as never)
  await $.session.state({ status: 'waiting', waitingFor: 'dialog open' })
  expect((await w.state()).question).toBeNull()
  await $.session.state({ status: 'waiting', waitingFor: 'goal proposal' })
  expect((await w.state()).question?.text).toBe('goal proposal')
})

test('a question put to the person and a plan to approve are told, and a dialog no surface draws goes by the words of the engine', async ($, on) => {
  const w = world(on, { decision: 'ask' })
  const text = async () => (await w.state()).question?.text
  await $.session.start(START)
  await $.session.state({ status: 'waiting', waitingFor: 'input needed' })
  await draws($, 'u1', 'AskUserQuestion', { questions: [{ question: 'Tea or coffee?', header: 'Drink', options: [{ label: 'Tea', description: '' }, { label: 'Coffee', description: '' }], multiSelect: false }] })
  expect(await text()).toBe('Tea or coffee?')
  await $.session.state({ status: 'busy' })
  await $.tool.check({ tool: 'ExitPlanMode', input: { plan: '# Plan' }, tool_use_id: 'u2' } as never)
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  expect(await text()).toBe('Approve the plan?')
  await $.session.state({ status: 'idle' })
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  expect(await text()).toBe('permission prompt')
})

test("a subagent's calls, requests and turns leave the main thread's as they are", async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await $.turn.start({ text: 'hello', turnId: 't' })
  await step($, 'high')
  await $.tool.check({ tool: 'Edit', input: {}, tool_use_id: 'u1' } as never)
  await $.turn.start({ text: 'search', turnId: 'a', agentId: 'a1' })
  await $.tool.check({ tool: 'Bash', input: {}, tool_use_id: 'u2', agentId: 'a1' } as never)
  await step($, 'low', 'a1')
  await $.turn.complete({ answer: '', durationMs: 5, isAborted: false, turnId: 'a', reason: 'answer', agentId: 'a1' })
  const state = await w.state()
  expect(state.turn).toEqual({ isRunning: true, startedAt: NOW, tool: 'Edit' })
  expect(state.effort).toBe('high')
})

test('a menu the person opened asks nothing; a dialog without a request says what the engine calls it', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await $.session.state({ status: 'waiting', waitingFor: 'dialog open' })
  expect((await w.state()).question).toBeNull()
  await $.session.state({ status: 'waiting', waitingFor: 'goal proposal' })
  expect((await w.state()).question?.text).toBe('goal proposal')
})

test("the working time counts the main thread's turns, the tokens every loop's", async ($, on) => {
  const w = world(on, { usage: { startedAt: NOW, context: { window: 200_000, tokens: 50_000, percent: 25 }, rateLimits: [], cost: { usd: 0.5 } } })
  await $.session.start(START)
  await $.turn.complete({ answer: '', durationMs: 60_000, isAborted: false, turnId: 't', reason: 'answer', usage: usage(1, 2) })
  await $.turn.complete({ answer: '', durationMs: 9_000, isAborted: false, turnId: 'a', reason: 'answer', agentId: 'a1', usage: usage(10, 20) })
  const state = await w.state()
  expect(state.workMs).toBe(60_000)
  expect(state.usage).toEqual({ tokens: { input: 11, output: 22, cacheWrite: 20, cacheRead: 200 }, usd: 0.5 })
  expect(state.context).toEqual({ percent: 25, tokens: 50_000, window: 200_000, categories: [] })
})

test('the tokens stay unknown in a conversation that had turns before the companion', async ($, on) => {
  const w = world(on, { turns: 3, usage: { startedAt: NOW, context: { window: 200_000 }, rateLimits: [], cost: { usd: 0.5 } } })
  await $.session.start(START)
  await $.turn.complete({ answer: '', durationMs: 60_000, isAborted: false, turnId: 't', reason: 'answer', usage: usage(1, 2) })
  const state = await w.state()
  expect([state.usage, state.workMs]).toEqual([{ tokens: null, usd: 0.5 }, 60_000])
})

test("the account's windows are dated by the last answer, not by the reading", async ($, on) => {
  const resetsAt = new Date(NOW + 3_600_000).toISOString()
  const w = world(on, {
    usage: {
      startedAt: NOW,
      context: { window: 200_000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 37.5, resetsAt }, { kind: 'spend_limit', percentUsed: 4 }],
      promptCache: { isWarm: true, ttl: '1h', expiresAt: NOW + 3_000_000 },
    },
  })
  await $.session.start(START)
  expect((await w.state()).quotas).toEqual({
    at: NOW - 600_000,
    windows: [
      { name: 'five_hour', percent: 37.5, resetsAt: NOW + 3_600_000 },
      { name: 'spend_limit', percent: 4, resetsAt: null },
    ],
  })
})

test("before the first answer, the account's windows are dated by when they were first read", async ($, on) => {
  const w = world(on, { usage: { startedAt: NOW, context: { window: 200_000 }, rateLimits: [{ kind: 'five_hour', percentUsed: 12 }] } })
  await $.session.start(START)
  expect((await w.state()).quotas?.at).toBe(NOW)
  await $.turn.start({ text: 'hello', turnId: 't' })
  expect((await w.state()).quotas?.at).toBe(NOW)
})

test("a name the engine derived from the folder's is no title", async ($, on) => {
  const w = world(on, { title: { name: 'app-61', nameSource: 'derived' } })
  await $.session.start(START)
  expect((await w.state()).title).toBeNull()
})

for (const [focus, focusedAt] of [['focused', NOW], ['blurred', null], [undefined, null]] as const) {
  test(`a terminal found ${focus ?? 'silent on its focus'} as the session starts is dated ${focusedAt === null ? 'nothing' : 'from then'}, and a new conversation keeps it`, async ($, on) => {
    const w = world(on)
    on('state.get', { plugin: 'engine', key: 'focus' }, () => ({ value: { value: focus, version: 1 } }) as never)
    await $.session.start(START)
    const first = await w.state()
    expect([first.focus, first.focusedAt]).toEqual([focus ?? 'unknown', focusedAt])
    w.now.session = 's2'
    await $.session.start(START)
    const second = await w.state()
    expect([second.focus, second.focusedAt]).toEqual([focus ?? 'unknown', focusedAt])
  })
}

// The kit cannot change the engine's own values: what the hook does with one is held here.
test('gaining the focus is dated, losing it keeps the date', () => {
  const start = { focus: 'unknown' as const, focusedAt: null }
  const gained = focusAfter(start, 'focused', 10)
  expect(gained).toEqual({ focus: 'focused', focusedAt: 10 })
  expect(focusAfter(gained, 'focused', 20)).toEqual(gained)
  expect(focusAfter(gained, 'blurred', 20)).toEqual({ focus: 'blurred', focusedAt: 10 })
  // The first thing heard is a loss: the terminal had the focus until then.
  expect(focusAfter(start, 'blurred', 20)).toEqual({ focus: 'blurred', focusedAt: 20 })
  expect(focusAfter(gained, undefined, 20)).toEqual({ focus: 'unknown', focusedAt: 10 })
})

test('a question quotes what the dialog asks', () => {
  expect(questionOf('AskUserQuestion', { questions: [{ question: 'Which one?' }, { question: 'And when?' }] })).toBe('Which one?\nAnd when?')
  expect(questionOf('ExitPlanMode', { plan: '# Plan' })).toBe('Approve the plan?')
  expect(questionOf('Edit', { file_path: '/work/app/a.ts' })).toBe('Allow Edit: /work/app/a.ts?')
  expect(questionOf('mcp__board__move', { id: 3 })).toBe('Allow mcp__board__move?')
  expect(questionOf('Bash', { command: 'x'.repeat(300) })).toBe(`Allow Bash: ${'x'.repeat(200)}…?`)
})
