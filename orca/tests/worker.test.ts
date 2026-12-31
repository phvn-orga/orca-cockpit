import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import type { MockHostOptions } from 'orca/testing'

import { actionsFrom, actionsPath, addressFrom, addressPath, baseUrl, headersFor, sessionPath } from '../src/api'
import type { PlaceFile, SessionPlace, SessionState } from '../src/api'
import { copyPath } from '../src/files'
import type { Live, Machine, PlacePr, PullDetails } from '../src/model'
import { EMPTY_LIVE } from '../src/model'
import { FRONT_MS } from '../src/sources/front'
import type { Todoist } from '../src/todoist'
import activate, { POST_MAX, SERIES_KEEP, SOURCES, deactivate, forPanel, withReading } from '../src/worker'
import { agent, checks, entry, place, pr, state, task, topic, unread, until, wait } from './worker-fixtures'

const MACHINE: Machine = { cpu: { usage: 12 }, memory: { total_mib: 100, available_mib: 40 }, gpus: [], disks: [], filesystems: [], network: { interfaces: [] } }
const HISTORY = { five_hour: [{ at: 1000, percent: 7 }] }
const DETAILS: PullDetails = { description: 'Splits the total.', commits: [], commitCount: 0, files: [], fileCount: 0, added: 1, removed: 0, errors: {} }
const COACH = { blocking: [], readAt: null, pausedUntil: null, isFree: false, block: '', except: '' }

/** The worker in a stand-in Orca with two workspaces, over sources that say only what the test has them say. */
const start = async (options: { folder?: string; agents?: Record<string, ReturnType<typeof agent>[]>; storage?: MockHostOptions['storage']; tasks?: ReturnType<typeof task>[] } = {}) => {
  // A home folder of its own: `os.homedir()` reads HOME, and USERPROFILE on Windows.
  const home = await mkdtemp(join(tmpdir(), 'orca-worker-'))
  const { HOME, USERPROFILE } = process.env
  Object.assign(process.env, { HOME: home, USERPROFILE: home })
  const agents = options.agents ?? { w1: [agent('a')], w2: [agent('b')] }
  const context = (id: string) => ({ workspaceId: id, branch: 'main', displayName: `Name of ${id}`, terminals: [] })
  const host = mockHost({
    storage: options.storage,
    results: {
      'workspace.readContext': context('w1'),
      'workspace.list': () => held.then(() => ({
        workspaces: ['w1', 'w2', 'asleep'].map(id => ({ id, kind: 'worktree', name: `Name of ${id}`, ...(id === 'w1' ? { project: 'shop' } : {}), path: options.folder ? join(options.folder, id) : `/w/${id}`, branch: 'main', hostId: null, status: { state: 'active', unread: false, terminalCount: id === 'asleep' ? 0 : 1, lastActivityAt: null } })),
        truncated: false,
      })),
      'agents.list': ({ workspaceId = 'w1' }: { workspaceId?: string } = {}) => ({ agents: agents[workspaceId] ?? [] }),
      'project.list': { projects: [], truncated: false },
      'terminal.sendText': { accepted: true },
      'terminal.focus': { focused: true },
      'workspace.open': { opened: true },
      'commands.run': { ran: true },
      'statusBar.update': { ok: true },
    },
  })
  const running = new Set<string>()
  const ran: string[][] = []
  let refusal: string | undefined
  let editorSays: string | null = null
  const unreadable = new Set<string>()
  const followed: { places: SessionPlace[]; awaited: unknown[]; work: string | null } = { places: [], awaited: [], work: null }
  const emits = {} as { machine: (m: Machine) => void; processes: (p: any) => void; forge: () => void }
  let failed: string | null = null
  const prs: Record<string, PlacePr> = {}
  let held = Promise.resolve()
  let inFront: string | null = null
  let onWrite = () => {}
  const begin = (name: string) => (running.add(name), () => void running.delete(name))
  const sources: typeof SOURCES = {
    startMachine: emit => ((emits.machine = emit), begin('machine')),
    startProcesses: emit => ((emits.processes = emit), begin('processes')),
    createForge: onChange => {
      emits.forge = onChange
      return {
        follow: (places, awaited) => void Object.assign(followed, { places, awaited }),
        place: p => {
          const found = prs[p.branch ?? '']
          return { ...unread(p), ...(found && { forge: 'github', repo: 'acme/shop', pr: found, status: 'ok' }), checks: p.branch === failed ? checks({ state: 'failed', jobs: [{ name: 'test', state: 'failed', startedAt: 1, finishedAt: 2, id: '7' }] }) : null }
        },
        awaited: () => ({}),
        stop: begin('forge'),
      }
    },
    createDetails: () => ({
      read: async p => (p.pr.number === 13 ? 'unreachable' : DETAILS),
      log: async (_, job) => (job === '7' ? { text: 'The log', step: 'Test' } : null),
    }),
    createWork: () => ({ follow: id => void (followed.work = id), stop: begin('work') }),
    createTodoist: deps => {
      onWrite = deps!.onWrite!
      return { read: async () => ({ tasks: options.tasks ?? [task({ id: 't1' })], projects: [], sections: [], labels: [] }), closeTask: async () => (onWrite(), true) } as unknown as Todoist
    },
    runCli: async (command, args) => {
      ran.push([command, ...args])
      if (refusal) return { code: null, stdout: '', stderr: refusal, isMissing: false, refusal }
      if (args[0] === 'file' && editorSays) return { code: 1, stdout: '', stderr: editorSays, isMissing: false }
      if (args[0] === 'terminal' && inFront) {
        const panes = { type: 'terminal', handle: inFront, leafId: 'l' }
        const root = { type: 'group', activeTabId: 't', tabs: [{ tabId: 't', activeLeafId: 'l', panes }] }
        return { code: 0, stdout: JSON.stringify({ ok: true, result: { visualLayouts: [{ root }] } }), stderr: '', isMissing: false }
      }
      const plugins = [
        { pluginKey: 'local.cockpit', status: 'pending' },
        { pluginKey: 'acme.cockpit', status: 'running' },
      ]
      return { code: 0, stdout: args[0] === 'plugin' && args[1] === 'list' ? JSON.stringify({ ok: true, result: { plugins } }) : '', stderr: '', isMissing: false }
    },
    orcaCli: () => 'orca',
    isReadable: async path => !unreadable.has(path),
  }
  const worker = await mountWorker({ default: orca => activate(orca, sources), deactivate }, { host })
  const file = addressPath(home)
  let address: ReturnType<typeof addressFrom> = null
  await until(() => (void readFile(file, 'utf8').then(text => (address = addressFrom(text)), () => {}), address !== null), 'the address file')
  const at = address!
  await until(() => followed.work === 'w1', 'the first reading of the workspaces')
  const post = async (sessionId: string, over: Partial<SessionState>) =>
    assert.equal((await fetch(baseUrl(at) + sessionPath(sessionId), { method: 'POST', headers: headersFor(at), body: JSON.stringify(state(over)) })).status, 204)
  const poll = async (sessionId: string) => actionsFrom(await (await fetch(baseUrl(at) + actionsPath(sessionId), { headers: headersFor(at) })).text())
  return {
    worker,
    host,
    agents,
    emits,
    followed,
    ran,
    running,
    file,
    post,
    poll,
    context,
    end: (sessionId: string) => fetch(baseUrl(at) + sessionPath(sessionId), { method: 'DELETE', headers: headersFor(at) }),
    /** The person goes to a terminal. */
    goTo: (terminalId: string) => void (inFront = terminalId),
    asked: () => ran.filter(r => r[1] === 'terminal').length,
    /** No command runs any more, for this reason. */
    refuse: (reason: string) => void (refusal = reason),
    /** Orca's editor opens nothing any more, and prints this. */
    refuseFiles: (says: string) => void (editorSays = says),
    lose: (path: string) => void unreadable.add(path),
    /** Orca lists its workspaces only once `until` is over. */
    hold: (until: Promise<void>) => void (held = until),
    fail: (branch: string) => void (failed = branch),
    /** The pull requests the forge knows, by branch. */
    prs,
    live: () => worker.request('state'),
    states: () => worker.posts.filter(p => p.event === 'state').map(p => p.payload as Live),
    /** What the status bar shows: its text, or null while hidden. */
    status: () => {
      const last = host.callsOf('statusBar.update').at(-1) as { id: string; text?: string; visible?: boolean }
      return last.visible ? last.text : null
    },
    async done() {
      await deactivate()
      for (const [name, value] of Object.entries({ HOME, USERPROFILE })) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
      await rm(home, { recursive: true, force: true })
      assert.deepEqual(worker.refusals, [])
    },
  }
}

/** A test over a running worker, stopped at its end whatever happened. */
const onWorker = (name: string, body: (w: Awaited<ReturnType<typeof start>>) => Promise<void>, options: Parameters<typeof start>[0] = {}) =>
  test(name, async () => {
    const w = await start(options)
    try {
      await body(w)
    } finally {
      await w.done()
    }
  })

onWorker('the machine is read from the first panel on, and the panel then gets what changes', async w => {
  assert.deepEqual([w.running.has('machine'), w.running.has('processes'), w.states()], [false, false, []])
  const first = await w.live()
  assert.deepEqual([first.machine, first.sessions.map(s => [s.sessionId, s.project, s.workspace]), first.session!.sessionId], [null, [['a', 'shop', 'Name of w1'], ['b', null, 'Name of w2']], 'a'])
  await w.live()
  assert.deepEqual([w.running.has('machine'), w.running.has('processes')], [true, true])
  for (let i = 0; i < 5; i++) w.emits.machine(MACHINE)
  await until(() => w.states().length > 0, 'a post')
  // Readings that come together make one post.
  assert.deepEqual([w.states().length, w.states()[0]!.machine, w.states()[0]!.series.ram], [1, MACHINE, [60, 60, 60, 60, 60]])
})

onWorker('once stopped, no source runs and no session can find it', async w => {
  await w.live()
  assert.deepEqual([...w.running].sort(), ['forge', 'machine', 'processes', 'work'])
  await deactivate()
  assert.deepEqual([...w.running], [])
  await assert.rejects(stat(w.file))
})

onWorker('a session of a workspace asleep is not asked for', async w => {
  assert.deepEqual([...new Set(w.host.callsOf('agents.list').map(p => (p as any).workspaceId))].sort(), ['w1', 'w2'])
})

onWorker("a session's posts reach the panel, with the account's newest quotas and reports, and are kept for the next run", async w => {
  const quotas = (at: number, percent: number) => ({ at, windows: [{ name: 'five_hour', percent, resetsAt: null }] })
  const now = Date.now()
  await w.post('a', { title: 'Sow', quotas: quotas(now, 20), reads: { at: 5, reports: [{ week: '1', url: '', headline: '', articles: [] }] } })
  await w.post('b', { quotas: quotas(now - 1000, 10), reads: { at: 4, reports: [] } })
  const live = await w.live()
  assert.deepEqual([live.quotas, live.reads!.at, live.session!.title], [quotas(now, 20), 5, 'Sow'])
  // The account's, not the session's: they go to the panel once.
  assert.deepEqual([live.session!.state!.quotas, live.session!.state!.reads], [null, null])
  assert.deepEqual([(w.host.data().storage.quotaHistory as any).five_hour.at(-1), (w.host.data().storage.reads as any).at], [{ at: now, percent: 20 }, 5])
})

onWorker(
  'the history and the reports of the last run show before any session posts',
  async w => {
    const { quotas, quotaHistory, reads } = await w.live()
    assert.deepEqual([quotas, quotaHistory, reads], [null, HISTORY, { at: 5, reports: [] }])
  },
  { storage: { quotaHistory: HISTORY, reads: { at: 5, reports: [] } } },
)

onWorker('the status bar counts what needs the person in every workspace, and hides at zero', async w => {
  assert.equal(w.status(), null)
  await w.post('b', { question: { text: 'Go on?', at: 1 } })
  await until(() => w.status() === '1 needs you')
  await w.post('a', { topics: [topic({ state: 'awaiting' })], places: [place({ branch: 'broken' })] })
  await until(() => w.status() === '2 need you')
  w.fail('broken')
  w.emits.forge()
  assert.equal(w.status(), '3 need you')
  assert.deepEqual((await w.live()).attention.map(a => [a.kind, a.sessionId]), [['question', 'b'], ['checks', 'a'], ['topic', 'a']])
  await w.post('a', {})
  await w.post('b', {})
  assert.equal(w.status(), null)
})

onWorker(
  'the status bar counts the late tasks as one, as the panel does',
  async w => {
    await until(() => w.status() === '1 needs you')
    await w.post('b', { question: { text: 'Go on?', at: 1 } })
    await until(() => w.status() === '2 need you')
  },
  { tasks: [task({ id: 't1', due: '2020-01-01' }), task({ id: 't2', due: '2020-01-02' })] },
)

onWorker("the forge follows the work of every session, and what the shown one only read", async w => {
  const read = (branch: string) => place({ branch, isCurrent: false, isWritten: false })
  await w.post('a', { places: [place({ branch: 'a1' }), read('a2')], topics: [topic({ state: 'waiting', wait: { kind: 'review', repo: 'acme/shop', pr: 3 } })] })
  await w.post('b', { places: [place({ branch: 'b1' }), read('b2')] })
  assert.deepEqual([w.followed.places.map(p => p.branch), w.followed.awaited, w.followed.work], [['a1', 'a2', 'b1'], [{ repo: 'acme/shop', pr: 3 }], 'w1'])
})

onWorker('the panel follows the focused workspace, and keeps a session that ended', async w => {
  await w.worker.emit('workspace.changed', { context: w.context('w2') })
  assert.deepEqual([(await w.live()).session!.sessionId, w.followed.work], ['b', 'w2'])
  await w.post('b', { title: 'Kept' })
  await w.end('b')
  const { session, sessions } = await w.live()
  assert.deepEqual([session!.title, session!.isEnded, sessions.map(s => s.sessionId)], ['Kept', true, ['a']])
})

onWorker('a workspace gone to while every workspace is read stays the one in focus', async w => {
  let give = () => {}
  w.hold(new Promise<void>(done => (give = done)))
  const synced = w.worker.request('session.sync')
  await wait(20)
  void w.worker.emit('workspace.changed', { context: w.context('w2') })
  await until(() => w.followed.work === 'w2')
  give()
  await synced
  assert.deepEqual([w.followed.work, (await w.live()).session!.sessionId], ['w2', 'b'])
})

onWorker('a session silent for days, still open, goes on waiting for the person', async w => {
  await w.post('a', { topics: [topic({ state: 'awaiting' })] })
  assert.equal(w.status(), '1 needs you')
  const now = Date.now
  Date.now = () => now() + 3 * 24 * 3600_000
  try {
    await w.post('b', {})
  } finally {
    Date.now = now
  }
  assert.equal(w.status(), '1 needs you')
})

onWorker("an agent's change has its workspace alone read again", async w => {
  const asked = () => w.host.callsOf('agents.list').map(p => (p as { workspaceId: string }).workspaceId)
  // The start reads more than once: this waits until nothing more is asked.
  let before = -1
  while (before !== asked().length) {
    before = asked().length
    await wait(100)
  }
  w.agents.w2 = [agent('b', { state: 'blocked' }), agent('c')]
  await w.worker.emit('agent.status.changed', { workspaceId: 'raw', workspaceListId: 'w2', paneKey: 'p', state: 'blocked', receivedAt: 1 })
  await until(() => w.status() === '1 needs you')
  assert.deepEqual([asked().slice(before), (await w.live()).sessions.map(s => s.sessionId).sort()], [['w2'], ['a', 'b', 'c']])
})

onWorker('a session Orca did not list yet is looked for when it posts', async w => {
  assert.equal((await w.live()).session, null)
  w.agents.w1 = [agent('new')]
  await w.post('new', {})
  await until(() => w.states().at(-1)?.session?.sessionId === 'new', 'the new session')
}, { agents: { w1: [], w2: [] } })

onWorker("an agent's processes bear its session, and say what the session uses", async w => {
  await w.live()
  const usage = { cpu: 5, memoryMib: 100, processes: 3 }
  w.emits.processes({
    rows: [
      { name: 'x', kind: 'agent', sessionId: null, terminalId: 'term-b', cpu: 5, memoryMib: 100, count: 3, pids: [7, 8, 9], parts: [{ name: 'claude', cpu: 5, memoryMib: 100, count: 3, pids: [7, 8, 9] }] },
      { name: 'browser', kind: 'app', sessionId: null, cpu: 1, memoryMib: 1, count: 1, pids: [5], parts: [] },
    ],
    byTerminal: { 'term-a': usage },
  })
  const live = await w.live()
  assert.deepEqual(live.processes, [
    { name: 'Agent b', kind: 'agent', sessionId: 'b', terminalId: 'term-b', cpu: 5, memoryMib: 100, count: 3, parts: [{ name: 'claude', cpu: 5, memoryMib: 100, count: 3 }] },
    { name: 'browser', kind: 'app', sessionId: null, cpu: 1, memoryMib: 1, count: 1, parts: [] },
  ])
  assert.deepEqual(live.session!.resources, usage)
})

onWorker('a question about a program goes with its processes, even once it left the list, and its agent is followed', async w => {
  await w.live()
  const subject = { program: 'app:Browser' }
  const ask = () => w.worker.request('machine.ask', { subject, question: 'Why so much?', to: { kind: 'agent', terminalId: 'term-a' } })
  assert.equal((await ask()).ok, false, 'the machine was not read yet')
  w.emits.machine(MACHINE)
  w.emits.processes({ rows: [{ name: 'Browser', kind: 'app', sessionId: null, cpu: 1, memoryMib: 2048, count: 2, pids: [41, 42], parts: [] }], byTerminal: {} })
  assert.deepEqual(await ask(), { ok: true, reason: null })
  w.emits.processes({ rows: [], byTerminal: {} })
  assert.deepEqual(await ask(), { ok: true, reason: null })
  const [listed, gone] = w.host.callsOf('terminal.sendText').map(c => (c as { text: string }).text)
  // Several lines: one paste, or each would be a prompt.
  assert.ok(listed!.startsWith('\x1b[200~Why so much?\n\n') && listed!.endsWith('\x1b[201~') && listed!.includes('process ids 41, 42') && listed!.includes('This is a side question'))
  assert.ok(gone!.includes('process ids 41, 42') && gone!.includes('no longer tells it apart'))
  // Its agent works, then answers.
  const state = async () => (await w.live()).inquiries.map(q => q.state)
  await w.worker.request('session.sync')
  assert.deepEqual(await state(), ['working'])
  assert.deepEqual([await w.worker.request('machine.showAgent', { subject }), w.host.callsOf('terminal.focus')], [{ ok: true }, [{ terminalId: 'term-a' }]])
  w.agents.w1 = [agent('a', { state: 'done' })]
  await w.worker.request('session.sync')
  assert.deepEqual(await state(), ['working'], 'its turn has just ended')
})

onWorker('a session picked in another workspace shows, its terminal in front when asked', async w => {
  assert.deepEqual(await w.worker.request('session.pick', { sessionId: 'nobody' }), { ok: false })
  assert.deepEqual(await w.worker.request('session.pick', { sessionId: 'b' }), { ok: true })
  assert.deepEqual([(await w.live()).session!.sessionId, (await w.live()).session!.isManual, w.host.callsOf('terminal.focus')], ['b', true, []])
  await w.worker.request('session.pick', { sessionId: 'a', isFocused: true })
  assert.deepEqual([(await w.live()).session!.sessionId, w.host.callsOf('terminal.focus')], ['a', [{ terminalId: 'term-a' }]])
})

onWorker(
  'the panel follows the tab in front, whether its session says its focus or not, and a pick holds until the next one',
  async w => {
    const shows = (id: string) => until(() => w.states().at(-1)?.session?.sessionId === id, `the panel shows ${id}`)
    await w.post('a', { focus: 'focused', focusedAt: 1000 })
    w.goTo('term-a')
    assert.equal((await w.live()).session!.sessionId, 'a')
    // Its activity is no visit.
    w.agents.w1 = [agent('a'), agent('c', { stateStartedAt: Date.now() }), agent('d')]
    await w.worker.emit('agent.status.changed', { workspaceId: 'raw', workspaceListId: 'w1', paneKey: 'p', state: 'working', receivedAt: 1 })
    await w.post('a', { focus: 'blurred', focusedAt: 1000 })
    assert.equal((await w.live()).session!.sessionId, 'a')
    w.goTo('term-c')
    await shows('c')
    w.goTo('term-d')
    await shows('d')
    await w.worker.request('session.pick', { sessionId: 'a' })
    await wait(FRONT_MS + 200)
    assert.deepEqual([(await w.live()).session!.sessionId, (await w.live()).session!.isManual], ['a', true])
    w.goTo('term-c')
    await shows('c')
  },
  { agents: { w1: [agent('a'), agent('c'), agent('d')], w2: [agent('b')] } },
)

onWorker(
  'Orca is not asked what is in front when every session says its focus, or one is alone',
  async w => {
    await w.post('a', { focus: 'focused', focusedAt: 2 })
    await w.post('c', { focus: 'blurred', focusedAt: 1 })
    await w.live()
    await w.worker.emit('workspace.changed', { context: w.context('w2') })
    await wait(FRONT_MS + 200)
    assert.equal(w.asked(), 0)
  },
  { agents: { w1: [agent('a'), agent('c')], w2: [agent('b')] } },
)

onWorker('an action reaches a session that listens, and no other', async w => {
  await w.post('a', {})
  const act = () => w.worker.request('session.action', { sessionId: 'a', action: { type: 'askAgain' } })
  assert.deepEqual(await act(), { ok: false })
  const poll = w.poll('a')
  let sent = { ok: false }
  await until(() => (void act().then(r => (sent = r.ok ? r : sent)), sent.ok), 'the poll')
  assert.deepEqual((await poll)[0], { type: 'askAgain' })
  assert.deepEqual(await w.worker.request('session.action', { sessionId: 'a', action: { type: 'unheard of' } as any }), { ok: false })
  const answer = { step: 'Choose', question: 'Which one?', text: ' ' }
  for (const answers of [[], [answer]]) assert.deepEqual(await w.worker.request('session.action', { sessionId: 'a', action: { type: 'reply', topic: 'One', answers } }), { ok: false })
})

onWorker('a change in Todoist has one coach read its tasks again', async w => {
  await w.post('a', {})
  await w.post('b', { coach: COACH })
  const polls = { a: null as unknown, b: null as unknown }
  void w.poll('a').then(got => (polls.a = got))
  const told = w.poll('b')
  await until(() => {
    void w.worker.request('task.close', { id: 't1' })
    void told.then(got => (polls.b = got))
    return polls.b !== null
  }, 'the refresh')
  assert.deepEqual([polls.b, polls.a], [[{ type: 'coachRefresh' }], null])
})

onWorker('a task sent is told to the panel, and forgotten once checked off', async w => {
  assert.deepEqual(await w.worker.request('task.send', { id: 't1', content: 'Sow', to: { kind: 'agent', terminalId: 'term-a' } }), { ok: true, reason: null })
  assert.deepEqual((await w.live()).sent.map(s => [s.taskId, s.sessionId]), [['t1', 'a']])
  await w.worker.request('task.close', { id: 't1' })
  assert.deepEqual((await w.live()).sent, [])
})

onWorker("a press on the status bar's item shows this plugin's panel", async w => {
  await w.worker.command('open')
  // The key of the one that runs, not of a copy that waits for approval.
  assert.deepEqual(w.ran.at(-1), ['orca', 'plugin', 'open', 'acme.cockpit'])
})

onWorker('opens a page in the focused workspace, and nothing that is not one', async w => {
  assert.deepEqual([await w.worker.request('open', { url: 'https://example.com/a' }), await w.worker.request('open', { url: 'file:///etc/hosts' })], [{ ok: true }, { ok: false }])
  assert.deepEqual(w.ran, [['orca', 'tab', 'create', '--url', 'https://example.com/a', '--focus', '--worktree', 'w1']])
  w.refuse('Not this one')
  assert.deepEqual(await w.worker.request('open', { url: 'https://example.com/a' }), { ok: false, reason: 'Not this one' })
})

test('what goes to the panel fits what Orca posts', () => {
  const report = (week: string) => ({ week, url: '', headline: 'x'.repeat(50_000), articles: [] })
  const decision = { at: 1, size: 'small', wanted: 'haiku', kept: 'haiku', heldReason: null, effort: 'low', modelReason: 'y'.repeat(3000), effortReason: '', source: 'auto' } as const
  const autoModel = { pin: null, isPicking: false, pick: null, applied: null, held: null, history: Array(100).fill(decision), agents: [], spent: { calls: 0, failures: 0, usd: 0 } }
  const session = { ...EMPTY_LIVE.session!, state: entry({ autoModel }).state, places: [], pulls: [], awaited: {} }
  const sent = forPanel({ ...EMPTY_LIVE, reads: { at: 1, reports: ['2026-50', '2026-52', '2026-51'].map(report) }, session })
  assert.ok(Buffer.byteLength(JSON.stringify(sent)) <= POST_MAX)
  assert.deepEqual([sent.reads!.reports.map(r => r.week), sent.session!.state!.autoModel!.history.length], [['2026-52'], 20])
  const compactions = Array.from({ length: 80 }, (_, at) => ({ at, by: 'agent' as const, mod: null, tokensBefore: null, tokensAfter: null, modelBefore: null, modelAfter: null, asked: null, note: 'x'.repeat(8000), next: null, files: [] }))
  const noted = forPanel({ ...EMPTY_LIVE, session: { ...session, state: entry({ compactions }).state } })
  assert.ok(Buffer.byteLength(JSON.stringify(noted)) <= POST_MAX)
  assert.deepEqual(noted.session!.state!.compactions!.map(c => c.at), Array.from({ length: 20 }, (_, i) => 60 + i))
  // The oldest merged pull requests go, not one that is open.
  const jobs = Array.from({ length: 20 }, (_, i) => ({ name: `${'j'.repeat(200)}${i}`, state: 'passed' as const, startedAt: 1, finishedAt: 2 }))
  const merged = Array.from({ length: 60 }, (_, i) => ({ key: `k${i}`, name: 'shop', repo: 'acme/shop', forge: 'github' as const, branch: 'b', pr: pr({ number: i, title: 't'.repeat(4500), state: i ? 'merged' : 'open' }), checks: checks({ jobs }), status: 'ok' as const, hasWorkspace: false }))
  const pulled = forPanel({ ...EMPTY_LIVE, session: { ...session, state: entry().state, pulls: merged } })
  assert.ok(Buffer.byteLength(JSON.stringify(pulled)) <= POST_MAX)
  assert.deepEqual(pulled.session!.pulls.map(p => [p.key, !!p.checks]).slice(0, 2), [['k0', true], ['k1', false]])
  const light = { ...EMPTY_LIVE, session: { ...session, state: entry().state } }
  assert.deepEqual(forPanel(light), light)
})

test('the charts keep the last readings', () => {
  let series = EMPTY_LIVE.series
  for (let i = 0; i < SERIES_KEEP + 5; i++) series = withReading(series, { ...MACHINE, disks: [{ name: 'd', read_kib_s: 2, write_kib_s: 3 }], network: { interfaces: [], probes: { internet: { rtt_ms: 9, loss: i % 2 ? 0 : 100 } } } }, i)
  assert.deepEqual([series.at.length, series.at[0], series.cpu.at(-1), series.ram.at(-1), series.disk.at(-1), series.ping.slice(-2)], [SERIES_KEEP, 5, 12, 60, 5, [9, null]])
})

onWorker("a request's link opens in the Orca of its session, a file in the editor, a page and an HTML file in the browser", async w => {
  const file = (path: string) => ({ kind: 'file' as const, path })
  const links = [file('/work/shop/notes.md'), file('C:\\work\\shop\\notes.md'), file('/work/my shop/é#1.html'), file('C:\\work\\my shop\\é#1.HTML'), { kind: 'url' as const, url: 'https://example.com/pr/4' }]
  const request = { id: 3, action: 'Merge it', target: 'acme/shop#4', reason: 'loss' as const, ifRefused: 'It stays open.', links, state: 'pending' as const, updatedAt: 20 }
  await w.post('a', entry({ approvals: [request] }).state)
  await w.post('b', entry({ approvals: [request] }).state)
  const open = (index: number, sessionId = 'a') => w.worker.request('openLink', { sessionId, id: 3, index })
  w.ran.length = 0
  for (const index of links.keys()) assert.deepEqual(await open(index), { ok: true })
  assert.deepEqual(await open(links.length), { ok: false })
  assert.deepEqual(w.ran.filter(r => r[1] === 'file' || r[1] === 'tab'), [
    ['orca', 'file', 'open', '/work/shop/notes.md', '--focus', '--worktree', 'w1'],
    ['orca', 'file', 'open', 'C:\\work\\shop\\notes.md', '--focus', '--worktree', 'w1'],
    ['orca', 'tab', 'create', '--url', 'file:///work/my%20shop/%C3%A9%231.html', '--focus', '--worktree', 'w1'],
    ['orca', 'tab', 'create', '--url', 'file:///C:/work/my%20shop/%C3%A9%231.HTML', '--focus', '--worktree', 'w1'],
    ['orca', 'tab', 'create', '--url', 'https://example.com/pr/4', '--focus', '--worktree', 'w1'],
  ])
  // Orca brings a file's workspace on screen by itself, not a tab's.
  assert.deepEqual(w.host.callsOf('workspace.open'), [])
  assert.deepEqual([await open(0, 'b'), await open(2, 'b')], [{ ok: true }, { ok: true }])
  assert.deepEqual(w.host.callsOf('workspace.open'), [{ workspaceId: 'w2' }])
})

onWorker("a request's file outside the workspace opens in the browser, and one that does not open says why", async w => {
  const outside = await mkdtemp(join(tmpdir(), 'orca-outside-'))
  const sheet = join(outside, 'sums.csv')
  await writeFile(sheet, 'a,é')
  await writeFile(join(outside, 'all.zip'), new Uint8Array([1, 0, 2]))
  const links = ['/tmp/draft é.md', 'C:\\Temp\\draft.md', '/tmp/gone.md', '/tmp/gone.html', sheet, join(outside, 'all.zip')].map(path => ({ kind: 'file' as const, path }))
  const request = { id: 3, action: 'Post it', target: 'acme/shop#4', reason: 'voice' as const, ifRefused: 'Nothing is posted.', links, state: 'pending' as const, updatedAt: 20 }
  await w.post('b', entry({ approvals: [request] }).state)
  const open = (index: number) => w.worker.request('openLink', { sessionId: 'b', id: 3, index })
  const tabs = () => w.ran.filter(r => r[1] === 'tab').map(r => r.slice(1).join(' '))
  w.refuseFiles('invalid_relative_path\n')
  w.lose('/tmp/gone.md')
  w.lose('/tmp/gone.html')
  assert.deepEqual([await open(0), await open(1)], [{ ok: true }, { ok: true }])
  assert.deepEqual(tabs(), ['tab create --url file:///tmp/draft%20%C3%A9.md --focus --worktree w2', 'tab create --url file:///C:/Temp/draft.md --focus --worktree w2'])
  // The tab's workspace is not the one on screen.
  assert.deepEqual(w.host.callsOf('workspace.open'), [{ workspaceId: 'w2' }, { workspaceId: 'w2' }])
  const unread = { ok: false, reason: 'This file cannot be read' }
  assert.deepEqual([await open(2), await open(3)], [unread, unread])
  // The browser would download these: a text shows as a copy, made again at each press.
  const copied = async () => (assert.deepEqual(await open(4), { ok: true }), readFile(new URL(w.ran.filter(r => r[1] === 'tab').at(-1)![4]!), 'utf8'))
  assert.equal(await copied(), '\ufeffa,é')
  await writeFile(sheet, 'b')
  assert.equal(await copied(), '\ufeffb')
  assert.deepEqual(await open(5), { ok: false, reason: 'Not a text file' })
  await rm(outside, { recursive: true, force: true })
  // Any other failure of the editor is not a file outside the workspace.
  w.refuseFiles('renderer_unavailable')
  assert.deepEqual(await open(0), { ok: false })
  assert.equal(tabs().length, 4)
})

onWorker('a file the panel names opens its diff or itself in the workspace that holds it, and one held by none in the browser', async w => {
  const outside = await mkdtemp(join(tmpdir(), 'orca-outside-'))
  await writeFile(join(outside, 'notes.sh'), 'kept')
  await writeFile(join(outside, 'mockup.html'), '<p>')
  const file = (path: string, change: PlaceFile['change'], isStaged = false): PlaceFile => ({ path, change, isStaged })
  await w.post('a', {
    places: [
      place({ path: '/w/w1', files: [file('a.ts', 'added', true), file('a.ts', 'modified'), file('new.ts', 'untracked')] }),
      place({ path: '/w/w2', isCurrent: false, files: [file('b.ts', 'modified')] }),
      place({ path: outside, branch: null, isCurrent: false, files: [file('notes.sh', 'written'), file('mockup.html', 'written'), file('gone.md', 'deleted')] }),
    ],
    temporary: { files: [join(outside, 'notes.sh')], folders: [] },
    compactions: [{ at: 1, by: 'agent', mod: null, tokensBefore: null, tokensAfter: null, modelBefore: null, modelAfter: null, asked: null, note: '', next: null, files: ['/w/w2/written.ts'] }],
  })
  const open = (at: string | null, path: string, isStaged = false) => w.worker.request('openFile', { sessionId: 'a', place: at, path, isStaged })
  w.ran.length = 0
  for (const [at, path, isStaged] of [['/w/w1', 'a.ts', true], ['/w/w1', 'a.ts', false], ['/w/w1', 'new.ts', false], ['/w/w2', 'b.ts', false]] as const) assert.deepEqual(await open(at, path, isStaged), { ok: true })
  const opened = () => w.ran.filter(r => r[1] === 'file' || r[1] === 'tab').map(r => r.slice(1).join(' '))
  assert.deepEqual(opened(), [
    'file diff /w/w1/a.ts --staged --focus --worktree w1',
    'file diff /w/w1/a.ts --focus --worktree w1',
    'file open /w/w1/new.ts --focus --worktree w1',
    'file diff /w/w2/b.ts --focus --worktree w2',
  ])
  // Written before a compaction: named by its whole path, and no other path opens.
  w.ran.length = 0
  assert.deepEqual([await open(null, '/w/w2/written.ts'), await open(null, '/w/w2/other.ts')], [{ ok: true }, { ok: false }])
  assert.deepEqual(opened(), ['file open /w/w2/written.ts --focus --worktree w2'])

  w.ran.length = 0
  assert.deepEqual([await open(outside, 'notes.sh'), await open(null, join(outside, 'notes.sh'))], [{ ok: true }, { ok: true }])
  const [command] = opened()
  assert.match(command!, /^tab create --url file:\S+notes\.sh\.txt --focus --worktree w1$/)
  assert.equal(await readFile(new URL(command!.split(' ')[3]!), 'utf8'), '\ufeffkept')
  assert.deepEqual(await open(outside, 'mockup.html'), { ok: true })
  assert.equal(opened().at(-1), `tab create --url ${pathToFileURL(join(outside, 'mockup.html')).href} --focus --worktree w1`)
  // The session is in w1; the person has gone to w2, where a tab shows.
  await w.worker.emit('workspace.changed', { context: w.context('w2') })
  assert.deepEqual(await open(outside, 'notes.sh'), { ok: true })
  assert.match(opened().at(-1)!, / --focus --worktree w2$/)

  w.ran.length = 0
  assert.deepEqual(await open(outside, 'gone.md'), { ok: false, reason: 'Deleted: there is nothing to show' })
  // What the state does not name is not opened.
  assert.deepEqual([await open('/w/w1', '../secret'), await open(null, '/etc/hosts'), await open('/w/w1', 'new.ts', true)], [{ ok: false }, { ok: false }, { ok: false }])
  assert.deepEqual(opened(), [])
  await rm(outside, { recursive: true, force: true })
})

const root = join(tmpdir(), `orca-roots-${process.pid}`)
onWorker('a Markdown file outside the workspace opens as a copy in the one of its session, and the panel says so first', async w => {
  const outside = await mkdtemp(join(tmpdir(), 'orca-outside-'))
  await Promise.all(['w1', 'w2'].map(id => mkdir(join(root, id), { recursive: true })))
  // The workspace by another name, through a link.
  await symlink(join(root, 'w1'), join(outside, 'linked'), 'junction')
  const [draft, own, linked] = [join(outside, 'draft é.md'), join(root, 'w1', 'own.md'), join(outside, 'linked', 'own.md')]
  await writeFile(draft, '# Draft')
  await writeFile(own, '# Own')
  const links = [own, draft, join(outside, 'page.html'), linked].map(path => ({ kind: 'file' as const, path }))
  const request = { id: 3, action: 'Post it', target: 'acme/shop#4', reason: 'voice' as const, ifRefused: 'Nothing is posted.', links, state: 'pending' as const, updatedAt: 20 }
  await w.post('a', entry({ approvals: [request], temporary: { files: [draft], folders: [] } }).state)
  assert.deepEqual((await w.live()).attention.find(a => a.kind === 'approval')?.copies, [1])
  assert.deepEqual((await w.live()).session?.copies, [draft])
  // The person is elsewhere: the copy still opens where the session gets the notes.
  await w.worker.emit('workspace.changed', { context: w.context('w2') })
  const copy = copyPath(draft, join(root, 'w1'))
  const opened = () => w.ran.filter(r => r[1] === 'file' || r[1] === 'tab').at(-1)
  assert.deepEqual(await w.worker.request('openFile', { sessionId: 'a', place: null, path: draft, isStaged: false }), { ok: true })
  assert.deepEqual(opened(), ['orca', 'file', 'open', copy, '--focus', '--worktree', 'w1'])
  assert.equal(await readFile(copy, 'utf8'), '# Draft')
  const link = (index: number) => w.worker.request('openLink', { sessionId: 'a', id: 3, index })
  assert.deepEqual([await link(1), opened()], [{ ok: true }, ['orca', 'file', 'open', copy, '--focus', '--worktree', 'w1']])
  assert.deepEqual([await link(0), opened()], [{ ok: true }, ['orca', 'file', 'open', own, '--focus', '--worktree', 'w1']])
  assert.deepEqual([await link(2), opened()?.[1]], [{ ok: true }, 'tab'])
  assert.deepEqual([await link(3), opened()], [{ ok: true }, ['orca', 'file', 'open', linked, '--focus', '--worktree', 'w1']])
  await rm(outside, { recursive: true, force: true })
  await rm(root, { recursive: true, force: true })
}, { folder: root })

// ---- Pull requests ----

const KEY = 'acme/shop@feature'
/** The worker with the pull request of the branch `feature` found, its worktree the workspace w1. */
const withPull = async (w: Awaited<ReturnType<typeof start>>) => {
  w.prs.feature = pr()
  w.fail('feature')
  await w.post('a', { places: [place({ path: '/w/w1', branches: ['feature'] })] })
  return { sessionId: 'a', key: KEY }
}

onWorker('a pull request stays after its worktree is gone, for the next run too', async w => {
  await withPull(w)
  assert.deepEqual((await w.live()).session!.pulls.map(p => [p.key, p.hasWorkspace]), [[KEY, true]])
  await w.post('a', { places: [] })
  assert.deepEqual((await w.live()).session!.pulls.map(p => [p.key, p.hasWorkspace]), [[KEY, false]])
  assert.deepEqual(w.followed.places.map(p => p.branch), ['feature'])
  const kept = w.host.callsOf('storage.set').filter((c: any) => c.key === 'pulls').at(-1) as any
  assert.deepEqual(kept.value.a.pulls, [{ path: '/w/w1', name: 'shop', remote: place().remote, branch: 'feature', isOver: false }])
})

onWorker('a place the person stops following takes its pull request with it', async w => {
  await withPull(w)
  assert.equal((await w.live()).attention.some(a => a.kind === 'checks'), true)
  const poll = w.poll('a')
  let isTaken = false
  await until(() => (void w.worker.request('session.action', { sessionId: 'a', action: { type: 'closePlace', path: '/w/w1' } }).then(r => (isTaken ||= r.ok)), isTaken), 'the poll')
  await poll
  const gone = async () => {
    const { session, attention } = await w.live()
    return [session!.pulls.length, attention.length]
  }
  // At once, and once the session says it too.
  assert.deepEqual(await gone(), [0, 0])
  await w.post('a', { places: [] })
  assert.deepEqual(await gone(), [0, 0])
  // Followed again, it is back.
  await w.post('a', { places: [place({ path: '/w/w1', branches: ['feature'] })] })
  assert.equal((await gone())[0], 1)
})

onWorker('a worktree inside another workspace is not reviewed there', async w => {
  w.prs.feature = pr()
  await w.post('a', { places: [place({ path: '/w/w1/.claude/worktrees/x', branches: ['feature'] })] })
  assert.deepEqual((await w.live()).session!.pulls.map(p => p.hasWorkspace), [false])
})

onWorker(
  'the pull requests of the last run are followed again, a merged one for the session on screen only',
  async w => {
    await w.post('a', { places: [] })
    await w.post('b', { places: [] })
    await until(() => w.followed.places.length === 3, 'the kept branches')
    assert.deepEqual(w.followed.places.map(p => p.branch), ['open-a', 'over-a', 'open-b'])
  },
  { storage: { pulls: Object.fromEntries(['a', 'b'].map(id => [id, { at: Date.now(), pulls: ['open', 'over'].map(b => ({ path: '/gone', name: 'shop', remote: 'https://github.com/acme/shop.git', branch: `${b}-${id}`, isOver: b === 'over' })) }])) } },
)

onWorker('a pull request opened is read, and its failed check gives the end of its log', async w => {
  const at = await withPull(w)
  assert.deepEqual(await w.worker.request('pull.read', at), { details: DETAILS, status: 'ok' })
  assert.deepEqual(await w.worker.request('pull.log', { ...at, job: '7' }), { log: { step: 'Test', lines: ['The log'], total: 1 } })
  // Only what the state names is read.
  assert.deepEqual(await w.worker.request('pull.log', { ...at, job: '8' }), { log: null })
  assert.deepEqual(await w.worker.request('pull.read', { ...at, key: 'acme/other@x' }), { details: null, status: 'not_found' })
  w.prs.feature = pr({ number: 13 })
  await w.post('a', { places: [place({ path: '/w/w1', branches: ['feature'] })] })
  assert.deepEqual(await w.worker.request('pull.read', at), { details: null, status: 'unreachable' })
})

onWorker('the full log opens as text', async w => {
  const at = await withPull(w)
  assert.deepEqual(await w.worker.request('pull.openLog', { ...at, job: '7' }), { ok: true })
  const url = w.ran.at(-1)![4]!
  assert.match(url, /^file:.*log-7\.txt$/)
  assert.equal(await readFile(new URL(url), 'utf8'), '\ufeffThe log')
  assert.equal((await w.worker.request('pull.openLog', { ...at, job: '8' })).ok, false)
})

onWorker('reviewing shows the workspace, then its Source Control, and says when it is gone', async w => {
  const at = await withPull(w)
  assert.deepEqual(await w.worker.request('pull.review', at), { ok: true })
  const calls = w.host.calls.map(c => c.method)
  assert.ok(calls.indexOf('workspace.open') >= 0 && calls.indexOf('workspace.open') < calls.indexOf('commands.run'))
  assert.deepEqual([w.host.callsOf('workspace.open').at(-1), w.host.callsOf('commands.run').at(-1)], [{ workspaceId: 'w1' }, { action: 'sidebar.sourceControl.toggle' }])
  // The worktree went to another branch: it no longer shows this one.
  await w.post('a', { places: [place({ path: '/w/w1', branch: 'other', branches: ['feature'] })] })
  assert.deepEqual(await w.worker.request('pull.review', at), { ok: false, reason: 'The workspace of this branch is gone' })
})

onWorker('an error opens its file at its line, never one outside the worktree', async w => {
  const at = await withPull(w)
  assert.deepEqual(await w.worker.request('pull.openFile', { ...at, path: 'src/a.ts', line: 4 }), { ok: true })
  assert.deepEqual(w.ran.at(-1), ['orca', 'file', 'open', '/w/w1/src/a.ts', '--line', '4', '--focus', '--worktree', 'w1'])
  const before = w.ran.length
  for (const path of ['../w2/secret', '/../../etc/passwd', 'src\\..\\..\\x']) assert.equal((await w.worker.request('pull.openFile', { ...at, path, line: null })).ok, false, path)
  w.lose('/w/w1/gone.ts')
  assert.deepEqual(await w.worker.request('pull.openFile', { ...at, path: 'gone.ts', line: 1 }), { ok: false, reason: 'gone.ts is not in the workspace' })
  assert.equal(w.ran.length, before)
})
