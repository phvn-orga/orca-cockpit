import { assert, hostError, test } from 'orca/testing'

import type { SentTask } from '../src/model'
import { createSend, nameFor, promptFor, typesFrom } from '../src/send'
import type { SendOptions } from '../src/send'
import { sessionsOf } from '../src/sessions'
import { agent, roster, state, wait } from './worker-fixtures'

const INSTALLED = JSON.stringify({ ok: true, result: { agents: [{ id: 'codex', name: 'Codex', default: false }, { id: 'claude', name: 'Claude', default: true }] } })
const AGENTS = [agent('a'), agent('b', { state: 'blocked' }), agent('c', { state: 'done' }), agent('d', { terminalId: null })]
const PROJECTS = [
  { id: 'p1', name: 'shop', kind: 'git', hostId: 'local', path: '/w/shop' },
  { id: 'p2', name: 'notes', kind: 'folder', hostId: 'local', path: '/w/notes' },
  { id: 'p3', name: 'old', kind: 'git', hostId: 'local', path: '/w/old', hidden: true },
]

/** A sender over an Orca that only remembers what it was asked. */
const sender = async (over: { answers?: Record<string, unknown>; kept?: unknown; stdout?: string } & Partial<SendOptions> = {}) => {
  const answers: Record<string, unknown> = {
    'agents.list': { agents: AGENTS },
    'project.list': { projects: PROJECTS },
    'workspace.readContext': { workspaceId: 'w1' },
    'terminal.sendText': { accepted: true },
    'agent.launch': { terminalId: 'term-new' },
    'workspace.create': { workspaceId: 'w9', terminalId: 'term-w9' },
    ...over.answers,
  }
  const calls: [string, any][] = []
  const stored: Record<string, unknown> = { sent: over.kept }
  const orca = {
    host: {
      call: async (method: string, params: unknown) => {
        calls.push([method, params])
        const answer = answers[method]
        return typeof answer === 'function' ? await answer(params) : answer
      },
    },
    storage: { get: async (key: string) => stored[key], set: async (key: string, value: unknown) => void (stored[key] = value) },
  } as unknown as SendOptions['orca']
  const notices: string[] = []
  let changes = 0
  const send = createSend({
    orca,
    run: async () => ({ code: 0, stdout: over.stdout ?? INSTALLED, stderr: '', isMissing: false }),
    cli: () => 'orca',
    about: id => ({ title: id === 'c' ? 'Its own title' : null, isAsking: id === 'asks' }),
    onChange: () => changes++,
    notice: text => notices.push(text),
    ...over,
  })
  await wait()
  /** The calls that act, reads left out. */
  const acts = () => calls.filter(([m]) => !['agents.list', 'project.list', 'workspace.readContext'].includes(m))
  return { send, acts, stored, notices, changes: () => changes }
}

const PROMPT = promptFor('t1', 'Sow the beans')
const input = { id: 't1', content: 'Sow the beans' }

test('the menu offers the agents with a terminal, the installed types, the Git projects shown', async () => {
  const { send } = await sender()
  const targets = await send.targets()
  assert.deepEqual(targets.agents.map(a => [a.terminalId, a.title, a.state]), [['term-a', 'Agent a', 'working'], ['term-b', 'Agent b', 'blocked'], ['term-c', 'Its own title', 'done']])
  assert.deepEqual(targets.types, [{ id: 'claude', name: 'Claude' }, { id: 'codex', name: 'Codex' }])
  assert.deepEqual(targets.projects, [{ id: 'p1', name: 'shop' }])
})

test('the menu says of a session that only keeps background tasks what the session tab says', async () => {
  const { send } = await sender({ about: id => ({ title: null, isAsking: false, said: id === 'a' ? state({ background: ['Local web server'], idleAt: 900 }) : undefined }) })
  assert.deepEqual((await send.targets()).agents.map(a => [a.state, a.stateStartedAt]), [['done', 900], ['blocked', 100], ['done', 100]])
})

test('a part Orca does not give leaves the others', async () => {
  const fail = () => Promise.reject(hostError('unavailable'))
  const { send } = await sender({ answers: { 'agents.list': fail, 'project.list': fail }, stdout: 'not json' })
  assert.deepEqual(await send.targets(), { agents: [], types: [], projects: [] })
  assert.deepEqual(typesFrom(''), [])
})

test('the prompt names the task on one line, by its title and its link, and says what to read first', () => {
  assert.equal(promptFor('t/1', 'Sow\n the  beans'), 'Work on the Todoist task "Sow the beans" (https://app.todoist.com/app/task/t%2F1). Read its description and its comments first.')
})

test("a workspace is named after the task, without its links and without what would nest its branch", () => {
  assert.equal(nameFor('Fix [the login](https://example.com/a) and/or **signup** https://example.com/b'), 'Fix the login and or signup')
  assert.equal(nameFor('Sow the beans in the greenhouse before the end of the month'), 'Sow the beans in the greenhouse before the end of')
  assert.equal(nameFor('x'.repeat(80)).length, 50)
  assert.equal(nameFor('https://example.com'), '')
})

test('to an open agent: the prompt is typed in its terminal, and where it went is kept', async () => {
  const { send, acts, stored, changes } = await sender()
  assert.deepEqual(await send.send({ ...input, to: { kind: 'agent', terminalId: 'term-c' } }), { ok: true, reason: null })
  assert.deepEqual(acts(), [['terminal.sendText', { terminalId: 'term-c', text: PROMPT, enter: true }]])
  const [sent] = send.view()
  assert.deepEqual({ ...sent, at: 0 }, { taskId: 't1', at: 0, title: 'Its own title', workspaceId: 'w1', terminalId: 'term-c', sessionId: 'c' })
  assert.deepEqual([stored.sent, changes()], [[sent], 1])
})

test('an agent that asks something, or is gone, is not sent the task', async () => {
  const { send, acts, notices } = await sender({ answers: { 'agents.list': { agents: [...AGENTS, agent('asks')] } } })
  const to = (terminalId: string) => send.send({ ...input, to: { kind: 'agent', terminalId } })
  const asks = { ok: false, reason: 'This agent asks something: answer it first' }
  // By Orca's status, and by the session's own word.
  assert.deepEqual([await to('term-b'), await to('term-asks'), await to('term-z')], [asks, asks, { ok: false, reason: 'This agent is gone' }])
  assert.deepEqual([acts(), send.view(), notices], [[], [], []])
})

test('to a new agent: Orca starts it in the focused workspace with the prompt', async () => {
  const { send, acts } = await sender()
  assert.deepEqual(await send.send({ ...input, to: { kind: 'newAgent', type: 'codex' } }), { ok: true, reason: null })
  assert.deepEqual(acts(), [['agent.launch', { workspaceId: 'w1', agent: 'codex', prompt: PROMPT }]])
  assert.deepEqual(send.view().map(s => [s.title, s.workspaceId, s.terminalId, s.sessionId]), [['New Codex agent', 'w1', 'term-new', null]])
  const none = await sender({ answers: { 'workspace.readContext': null } })
  assert.deepEqual(await none.send.send({ ...input, to: { kind: 'newAgent', type: 'codex' } }), { ok: false, reason: 'No workspace is open' })
})

test('to a new workspace: Orca creates it on the project, named after the task', async () => {
  const { send, acts } = await sender()
  assert.deepEqual(await send.send({ ...input, to: { kind: 'newWorkspace', type: 'claude', projectId: 'p1' } }), { ok: true, reason: null })
  assert.deepEqual(acts(), [['workspace.create', { projectId: 'p1', hostId: 'local', name: 'Sow the beans', agent: 'claude', prompt: PROMPT }]])
  assert.deepEqual(send.view().map(s => [s.title, s.workspaceId, s.terminalId]), [['Sow the beans', 'w9', 'term-w9']])
  assert.equal((await send.send({ ...input, to: { kind: 'newWorkspace', type: 'claude', projectId: 'gone' } })).ok, false)
})

test("Orca's refusal is the reason given; one that comes after the answer is a notice", async () => {
  const to = { kind: 'newWorkspace', type: 'claude', projectId: 'p1' } as const
  const refuse = async () => {
    await wait(20)
    throw hostError('failed', 'The setup script needs a decision')
  }
  const quick = await sender({ answers: { 'workspace.create': refuse } })
  assert.deepEqual([await quick.send.send({ ...input, to }), quick.notices], [{ ok: false, reason: 'The setup script needs a decision' }, []])
  const slow = await sender({ answers: { 'workspace.create': refuse }, answerMs: 5 })
  assert.deepEqual(await slow.send.send({ ...input, to }), { ok: true, reason: null })
  await wait(30)
  assert.deepEqual([slow.notices, slow.send.view()], [['The task was not sent: The setup script needs a decision'], []])
})

test('a task sent is kept from one run to the next, until it is done', async () => {
  const kept: SentTask[] = ['t1', 't2'].map(taskId => ({ taskId, at: 1, title: 'x', workspaceId: 'w1', terminalId: `term-${taskId}`, sessionId: null }))
  const { send, stored } = await sender({ kept: [...kept, { nothing: true }] })
  assert.deepEqual(send.view(), kept)
  send.keep(new Set(['t1', 't2', 't3']))
  assert.equal(send.view().length, 2)
  send.keep(new Set(['t2']))
  assert.deepEqual([send.view(), stored.sent], [[kept[1]], [kept[1]]])
  send.forget('t2')
  assert.deepEqual(stored.sent, [])
})

test("a new agent's session is named once Orca lists it, and stays named", async () => {
  const { send, changes } = await sender()
  await send.send({ ...input, to: { kind: 'newAgent', type: 'claude' } })
  const before = changes()
  const list = (id: string) => sessionsOf(roster({ w1: [agent(id, { terminalId: 'term-new' })] }), 'w1', new Map())
  send.resolve([])
  assert.deepEqual([send.view()[0]!.sessionId, changes()], [null, before])
  send.resolve(list('s1'))
  send.resolve(list('s2'))
  assert.deepEqual([send.view()[0]!.sessionId, changes()], ['s1', before + 1])
})

test('a task sent again is kept once, where it went last', async () => {
  const { send } = await sender()
  await send.send({ ...input, to: { kind: 'agent', terminalId: 'term-a' } })
  await send.send({ ...input, to: { kind: 'agent', terminalId: 'term-c' } })
  assert.deepEqual(send.view().map(s => s.terminalId), ['term-c'])
})
