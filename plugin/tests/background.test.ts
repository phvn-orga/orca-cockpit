// The background tasks followed from the calls and the notifications, as the
// posted state carries them. The notifications are the engine's own words.

import { expect, test } from 'claude-code/testing'

import { endedIn, taskFrom } from '../hooks/background'
import { START, world } from './world'

const notification = (id: string, end: string) => `<task-notification>\n<task-id>${id}</task-id>\n${end}\n</task-notification>`

test('a call that left a task running names it by what it said it does, else by its command', () => {
  expect(taskFrom('Bash', { command: 'npm run dev', description: 'Local web server' }, { backgroundTaskId: 'b1' }, 5)).toEqual({ id: 'b1', name: 'Local web server', endsAt: null })
  expect(taskFrom('PowerShell', { command: 'cd app\nnpm run dev' }, { backgroundTaskId: 'b1' }, 5)?.name).toBe('cd app npm run dev')
  expect(taskFrom('Bash', { command: 'ls' }, { stdout: '' }, 5)).toBeNull()
  expect(taskFrom('Bash', { command: 'ls' }, undefined, 5)).toBeNull()
})

test('a watch ends at its deadline, a persistent one does not', () => {
  const watch = (result: object) => taskFrom('Monitor', { command: 'tail -f log', description: 'Log watch' }, { taskId: 'm1', ...result }, 100)?.endsAt
  expect(watch({ timeoutMs: 50, persistent: false })).toBe(150)
  expect(watch({ timeoutMs: 0, persistent: true })).toBeNull()
})

test('a notification with a status ends its task, an event on the way does not', () => {
  const text = [notification('b1', '<status>killed</status>'), notification('m1', '<event>tick</event>'), notification('b2', '<status>completed</status>')].join('\n')
  expect(endedIn(text)).toEqual(['b1', 'b2'])
  // What the engine says as it ends a watch itself.
  expect(endedIn(notification('m1', '<event>[Monitor stopped — too much output (90 events suppressed over 30s). Restart with a more selective source.]</event>'))).toEqual(['m1'])
  expect(endedIn(notification('m1', '<event>[Monitor expired after 12s with 1 event delivered. Re-arm it if you still need the watch.]</event>'))).toEqual(['m1'])
})

test('the tasks are told once nothing else runs, until each one ends', async ($, on) => {
  const w = world(on)
  const run = async (tool: string, input: object, answer: object, agentId?: string) => {
    w.now.result = answer
    await $.tool.run({ tool, tool_use_id: 'u', ...input, ...(agentId ? { agentId } : {}) } as never)
  }
  const queued = (text: string) => $.session.append({ door: 'queue', origin: { kind: 'engine' }, uuid: 'r', message: { type: 'user', role: 'user', content: [{ type: 'text', text }] } } as never)
  const told = async () => (await w.state()).background

  await $.session.start(START)
  await $.session.state({ status: 'busy' })
  await run('Bash', { command: 'npm run dev', description: 'Local web server' }, { backgroundTaskId: 'b1' })
  await run('Bash', { command: 'npm run docs', description: 'Preview' }, { backgroundTaskId: 'b2' })
  await run('Monitor', { command: 'tail -f log', description: 'Log watch' }, { taskId: 'm1', timeoutMs: 60_000, persistent: false })
  await run('Bash', { command: 'sleep 9', description: "A subagent's" }, { backgroundTaskId: 'b3' }, 'a1')
  expect(await told()).toEqual([])
  await $.session.state({ status: 'idle' })
  expect(await told()).toEqual(['Local web server', 'Preview', 'Log watch'])

  // Stopped from the terminal: no turn follows, nor a change of state.
  await queued(notification('b1', '<status>killed</status>'))
  expect(await told()).toEqual(['Preview', 'Log watch'])
  await run('TaskStop', { task_id: 'b2' }, { task_id: 'b2' })
  expect(await told()).toEqual(['Log watch'])
  // The deadline of a watch starts a turn, whose end tells it.
  await w.clock.advance(60_000)
  await $.session.state({ status: 'idle' })
  expect(await told()).toEqual([])
})

const queue = (id: string) => ({ door: 'queue', origin: { kind: 'engine' }, uuid: 'r', message: { type: 'user', role: 'user', content: [{ type: 'text', text: notification(id, '<status>failed</status>') }] } }) as never
const serve = (id: string) => ({ tool: 'Bash', tool_use_id: 'u', command: 'npm run dev', description: id }) as never

test('a command whose end is heard before its call is not listed', async ($, on) => {
  const w = world(on, { result: { backgroundTaskId: 'early' } })
  await $.session.start(START)
  await $.session.append(queue('early'))
  await $.tool.run(serve('early'))
  expect((await w.state()).background).toEqual([])
})

test('a dialog over a turn or a subagent does not pass for the end of the work', async ($, on) => {
  const w = world(on, { result: { backgroundTaskId: 'b9' } })
  const dialog = { status: 'waiting', waitingFor: 'dialog open' } as const
  const told = async () => {
    const { background, idleAt } = await w.state()
    return [background, idleAt]
  }
  await $.session.start(START)
  await $.turn.start({ text: 'hello', turnId: 't' })
  await $.tool.run(serve('Local web server'))
  await $.session.state(dialog)
  expect(await told()).toEqual([[], null])
  w.now.agents = [{ id: 'a1', description: 'Scan', type: 'Explore', status: 'running', startTime: 1, tokenCount: 0 }]
  const endedAt = w.clock.now()
  await $.turn.complete({ answer: '', durationMs: 5, isAborted: false, turnId: 't', reason: 'answer' })
  expect(await told()).toEqual([[], endedAt])
  w.now.agents = []
  await $.session.state({ status: 'idle' })
  await $.session.state(dialog)
  expect(await told()).toEqual([['Local web server'], endedAt])
})
