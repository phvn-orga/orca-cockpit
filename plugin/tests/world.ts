// A fake world beneath the companion: the engine's answers, the worker's API
// and, as plugins of their own, the mods whose data it sends. A stand-in
// plugin runs apart from the test and names nothing of it: its command
// `<mod>-says` writes the state it is given.

import type { On } from 'claude-code'
import { type Engine, type MockClock, type Plugin, mock } from 'claude-code/testing'

import { API_VERSION, proofOf } from '../hooks/api'
import type { Action, SessionState } from '../hooks/api'

export const NOW = 1_800_000_000_000
export const ADDRESS_FILE = '/home/me/.cache/orca-cockpit/api.json'
export const ADDRESS = { version: API_VERSION, port: 41234, token: 'secret' }
export const BASE = 'http://127.0.0.1:41234/v1/sessions'
export const START = { cwd: '/work/app', surface: 'terminal', isInteractive: true } as const

export type Request = { method: string; url: string; headers: Record<string, string>; redirect: string | undefined; state: SessionState }

export type World = {
  clock: MockClock
  /** What a test sets, read at each call. */
  now: {
    session: string
    workspace: string | undefined
    address: object | null
    /** What listens at the address knows the token, as the worker does. */
    isWorker: boolean
    /** What the worker answers a post and an end with. */
    status: number
    /** The turns the conversation held as the session started. */
    turns: number
    /** The engine's verdict on a call. */
    decision: 'allow' | 'ask'
    /** What a tool answers. */
    result: object
    /** What the engine answers, whole. */
    usage: object
    agents: object[]
    /** `/config`, by key. */
    config: Record<string, string>
    /** The title registered for the running session, and where it comes from. */
    title: { name: string; nameSource: string } | null
    /** What git answers for each folder; it fails for one left out, and to tell a null status. `short` is the status that does not look into new folders, `moves` the log of `HEAD`. */
    git: Record<string, { branch: string; remote: string | null; status: string | null; short?: string; moves?: string }>
    /** What the artifacts server answers, by tool, a refusal of its own among them; throws when absent. */
    artifacts: ((tool: string, args: Record<string, unknown>) => string | { refusal: string }) | null
  }
  /** What the worker was sent, but for the question that comes first. */
  requests: Request[]
  /** The requests that ask the worker who it is. */
  hellos: Request[]
  /** Every call that reads or sends something, by name: none is made outside Orca. */
  calls: string[]
  /** The commands asked of other mods. */
  commands: string[]
  /** The states posted. */
  posts: () => SessionState[]
  /** The state last posted, once the changes under way are. */
  state: () => Promise<SessionState>
  /** Answers the poll held open. */
  ask: (...actions: (Action | { type: string })[]) => Promise<void>
  /** Breaks the poll held open, as a worker that stops does. */
  stop: () => Promise<void>
}

const RESULT = { isStdoutTruncated: false, isStderrTruncated: false, stderr: '' }

export function world(on: On, given: Partial<World['now']> = {}): World {
  const clock = mock.clock(on, { now: NOW })
  const now: World['now'] = {
    session: 's1',
    workspace: 'ws1',
    address: ADDRESS,
    isWorker: true,
    status: 204,
    turns: 0,
    decision: 'allow',
    result: {},
    usage: { startedAt: NOW, context: { window: 200_000 }, rateLimits: [] },
    agents: [],
    config: { 'coach.block': 'timed', 'coach.except': '' },
    title: null,
    git: {},
    artifacts: null,
    ...given,
  }
  const requests: Request[] = []
  const hellos: Request[] = []
  const calls: string[] = []
  const commands: string[] = []
  let answerPoll: ((text: string) => void) | null = null
  let breakPoll: (() => void) | null = null
  /** The worker was greeted and nothing was sent to it yet: the mod is still checking its proof. */
  let isGreeting = false
  const called = (name: string) => void calls.push(name)

  on('env.get', (_, e) => ({ value: { ORCA_WORKSPACE_ID: now.workspace, HOME: '/home/me', USERPROFILE: '/home/me' }[e.name] }))
  on('fs.read', (_, e) => {
    called('fs.read')
    // Windows spells an absolute path with its drive.
    const path = e.path.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')
    if (path === ADDRESS_FILE && now.address) return { value: JSON.stringify(now.address) } as never
    if (path === '/home/me/.claude/sessions/77.json' && now.title) return { value: JSON.stringify({ ...now.title, sessionId: now.session }) } as never
    throw new Error('ENOENT')
  })
  on('process.hookEnv', () => ({ value: { CLAUDE_PID: '77' } }))
  on('http.fetch', async (_, e) => {
    called('http.fetch')
    const { method = 'GET', headers = {}, body, redirect } = e.init ?? {}
    const nonce = /\/v1\/hello\?nonce=([0-9a-f]{32})$/.exec(e.url)?.[1]
    if (nonce !== undefined) {
      hellos.push({ method, url: e.url, headers, redirect, state: body as never })
      isGreeting = now.isWorker
      const proof = await proofOf(now.isWorker ? ADDRESS.token : 'another', nonce)
      return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ proof }) } } as never
    }
    isGreeting = false
    // `$.http.stream` is asked here too, whole: the poll, held open.
    if (method === 'GET') {
      requests.push({ method, url: e.url, headers, redirect, state: undefined as never })
      return new Promise((resolve, reject) => {
        breakPoll = () => reject(new Error('ECONNRESET'))
        answerPoll = text => resolve({ value: { status: 200, ok: true, headers: {}, text } } as never)
      })
    }
    requests.push({ method, url: e.url, headers, redirect, state: body ? JSON.parse(String(body)) : undefined })
    return { value: { status: now.status, ok: now.status < 300, headers: {}, text: '' } } as never
  })
  on('session.id', () => ({ value: now.session }))
  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('session.turns', () => ({ value: now.turns }))
  on('session.info', () => ({ value: { transcriptPath: '', state: { status: 'idle' } } }) as never)
  on('session.usage', () => (called('session.usage'), { value: now.usage }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.state', (_, e) => ({ status: e.status }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('tool.check', () => ({ decision: now.decision }) as never)
  on('tool.run', () => ({ result: now.result }) as never)
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } as never
  })
  on('agent.list', () => ({ value: now.agents }) as never)
  on('config.list', () => ({ value: Object.entries(now.config).map(([key, value]) => ({ key, value })) }) as never)
  on('config.set', (_, e) => {
    if (e.value === 'nonsense') return { deny: 'no line reads' }
    now.config[e.key] = String(e.value)
    return { value: e.value }
  })
  on('command.run', (_, e) => {
    commands.push(`/${e.command} ${e.args}`)
    return { text: 'Unknown command' }
  })
  on('vcs.detect', (_, e) => {
    called('vcs.detect')
    const repo = now.git[plain(e.path)]
    return repo ? { vcs: 'git', root: e.path, mainRoot: null, revision: null, defaultBranch: null, branch: repo.branch, remote: repo.remote } : null
  })
  on('process.run', (_, e) => {
    called(`${e.argv.join(' ')} @ ${plain(e.init?.cwd ?? '')}`)
    const repo = now.git[plain(e.init?.cwd ?? '')]
    if (e.argv.includes('-g')) return { value: { ...RESULT, exitCode: repo?.moves === undefined ? 128 : 0, stdout: repo?.moves ?? '' } } as never
    const status = (e.argv.includes('--untracked-files=all') ? undefined : repo?.short) ?? repo?.status ?? null
    return { value: { ...RESULT, exitCode: status === null ? 128 : 0, stdout: status ?? '' } } as never
  })
  on('mcp.call', (_, e) => {
    called(`mcp.call ${e.tool}`)
    if (now.artifacts === null) throw new Error('not connected')
    const answer = now.artifacts(e.tool, (e.args ?? {}) as Record<string, unknown>)
    const isError = typeof answer !== 'string'
    return { value: { content: [{ type: 'text', text: isError ? answer.refusal : answer }], isError } } as never
  })

  const posts = () => requests.filter(r => r.method === 'POST').map(r => r.state)
  const settled = async () => {
    // What is due now first, then a change posted after a delay, and one read beside the post after another.
    for (const ms of [0, 2_000, 2_000, 2_000]) {
      await clock.advance(ms)
      await clock.settle()
      // A proof is computed off the clock: as many are computed here meanwhile, more while the mod still checks its own.
      for (let j = 0; j < 3 || (isGreeting && j < 500); j++) {
        await proofOf(ADDRESS.token, 'ab')
        await clock.settle()
      }
    }
  }
  return {
    clock,
    now,
    requests,
    hellos,
    calls,
    commands,
    posts,
    state: async () => {
      await settled()
      return posts().at(-1)!
    },
    ask: async (...actions) => {
      await settled()
      answerPoll?.(JSON.stringify({ actions }))
      await settled()
    },
    stop: async () => {
      await settled()
      breakPoll?.()
      await settled()
    },
  }
}

const plain = (path: string) => path.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')

export const topics: Plugin = {
  name: 'topics',
  register(on) {
    on('engine.create', async (_, e, next) => ({ ...(await next(e)), topics: { reply: async () => false } }))
    on('topics.reply', async (_, e) => ({ value: e.topic === 'Fix the parser' && ('answers' in e ? e.answers.length > 0 : e.text !== '') }))
    on('command.run', { command: 'topics-says' }, async ($, e) => {
      await $.state.set({ plugin: 'topics', key: 'register' }, JSON.parse(e.args))
      return {}
    })
    on('command.run', { command: 'refused-says' }, async ($, e) => {
      await $.state.set({ plugin: 'topics', key: 'refusedReply' }, JSON.parse(e.args))
      return {}
    })
  },
}

export const autoModel: Plugin = {
  name: 'auto-model',
  register(on) {
    on('engine.create', async (_, e, next) => ({ ...(await next(e)), autoModel: { askAgain: async () => false } }))
    on('autoModel.askAgain', async () => ({ value: true }))
    on('command.run', { command: 'auto-model-says' }, async ($, e) => {
      await $.state.set({ plugin: 'auto-model', key: 'picker' }, { shape: 'auto-model-1', value: JSON.parse(e.args) })
      return {}
    })
    // `/auto-model fable` is refused, as an excluded model could be.
    on('command.run', { command: 'auto-model' }, async ($, e) => {
      const held = (await $.state.get({ plugin: 'auto-model', key: 'picker' })).value
      if (e.args === 'fable' || held === undefined) return { text: 'Fable is excluded' }
      const pin = e.args === 'auto' ? null : (e.args as 'sonnet')
      await $.state.set({ plugin: 'auto-model', key: 'picker' }, { shape: held.shape, value: { ...held.value, pin } })
      return { text: 'Done' }
    })
  },
}

export const cacheKeeper: Plugin = {
  name: 'cache-keeper',
  register(on) {
    on('engine.create', async (_, e, next) => ({ ...(await next(e)), cacheKeeper: { set: async () => ({ ok: true }) as const } }))
    on('cacheKeeper.set', async ($, e) => {
      if (e.limit === 'soon') return { value: { ok: false, error: '"soon" is not a limit' } }
      const limitMs = e.isOn ? 1_800_000 : null
      await $.state.set({ plugin: 'cache-keeper', key: 'keepWarm' }, { isOn: e.isOn, limitMs, stopsAt: null, cache: { expiresAt: 5, ttl: '1h' }, lastRefresh: null })
      return { value: { ok: true } }
    })
  },
}

export const sessionTrail: Plugin = {
  name: 'session-trail',
  register(on) {
    on('engine.create', async (_, e, next) => ({ ...(await next(e)), sessionTrail: { close: async () => false } }))
    on('sessionTrail.close', async (_, e) => ({ value: e.path === '/work/app' }))
    on('command.run', { command: 'trail-says' }, async ($, e) => {
      await $.state.set({ plugin: 'session-trail', key: 'trail' }, { session: 's1', entries: JSON.parse(e.args) })
      return {}
    })
  },
}

export const coach: Plugin = {
  name: 'coach',
  register(on) {
    on('engine.create', async (_, e, next) => ({ ...(await next(e)), coach: { refresh: async () => false } }))
    on('coach.refresh', async $ => {
      const task = { id: 't1', title: 'Water the plants', due: { day: '2027-01-15', time: null }, isRecurring: false, labels: [], project: null, priority: 4 as const }
      await $.state.set(
        { plugin: 'coach', key: 'gate' },
        { shape: 'gate-1', value: { blocking: [{ task, since: '08:00', rule: 'timed' }], readAt: 5, pausedUntil: null, isFree: false } },
      )
      return { value: true }
    })
    on('command.run', { command: 'coach' }, async ($, e) => {
      if (e.args === 'pause later') return { text: '"later" is not a pause' }
      const pausedUntil = e.args === 'resume' ? null : 9
      await $.state.set({ plugin: 'coach', key: 'gate' }, { shape: 'gate-1', value: { blocking: [], readAt: 5, pausedUntil, isFree: false } })
      return { text: 'Done' }
    })
  },
}

export const approvals: Plugin = {
  name: 'approvals',
  register(on) {
    on('engine.create', async (_, e, next) => ({ ...(await next(e)), approvals: { answer: async () => false } }))
    // Takes an answer to the request 3 as it was last read, as the mod would.
    on('approvals.answer', async (_, e) => ({ value: e.id === 3 && e.updatedAt === 20 }))
    on('command.run', { command: 'approvals-says' }, async ($, e) => {
      await $.state.set({ plugin: 'approvals', key: 'requests' }, JSON.parse(e.args))
      return {}
    })
  },
}

export const contextGuard: Plugin = {
  name: 'context-guard',
  register(on) {
    on('command.run', { command: 'context-guard-says' }, async ($, e) => {
      await $.state.set({ plugin: 'context-guard', key: 'compactions' }, JSON.parse(e.args))
      return {}
    })
  },
}

export const MODS = [approvals, topics, autoModel, cacheKeeper, sessionTrail, coach, contextGuard]

/** Asks the model again in a loop, the main one without `agentId`: the tools it had asked for have ended. */
export async function step($: Engine, effort: 'low' | 'high', agentId?: string): Promise<void> {
  const stream = $.turn.step({ turnId: 't', index: 1, model: 'm', messageCount: 1, effort, agentId } as never)
  for await (const _ of stream) {
  }
}

/** Has a stand-in mod write `value` in its state. */
export const says = ($: Engine, mod: 'approvals' | 'topics' | 'refused' | 'auto-model' | 'trail' | 'context-guard', value: unknown) =>
  $.command.run({ command: `${mod}-says`, args: JSON.stringify(value) } as never)

/** Has the terminal draw the dialog of a call, as the engine does when it opens. */
export const draws = ($: Engine, id: string, tool: string, input: object) =>
  $.ui.mount(
    tool === 'AskUserQuestion'
      ? { plugin: 'orca-cockpit', surface: 'terminal', component: tool, requestId: id, props: { tool, tool_use_id: id, ...input } as never }
      : { plugin: 'orca-cockpit', surface: 'terminal', component: 'Ask', requestId: `site:ask:${id}`, props: { tool, input, tool_use_id: id } as never },
  )

/** auto-model's state before the first prompt. */
export const PICKER = {
  session: 's1',
  pin: null,
  once: null,
  pick: null,
  applied: null,
  lastModel: null,
  isWhyOpen: false,
  isPicking: false,
  isCompacted: false,
  isPlanMode: false,
  lastAnswer: '',
  lastTurn: null,
  headRow: null,
  history: [],
  agents: [],
  declined: null,
  spent: { calls: 0, failures: 0, usd: 0 },
}
