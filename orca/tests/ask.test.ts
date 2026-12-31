import { assert, test } from 'orca/testing'

import { askPrompt, createAsk, systemOf } from '../src/ask'
import type { AskOptions, Reading } from '../src/ask'
import { metricsOf } from '../src/metrics'
import type { Inquiry, Machine, Subject } from '../src/model'
import type { SendTo } from '../src/protocol'
import type { Landing, Message } from '../src/send'
import type { Program } from '../src/sources/processes'
import { machine, series } from './sample'
import { agent, roster, state, wait } from './worker-fixtures'

const NOW = Date.now()
const BROWSER: Program = {
  name: 'Browser', kind: 'app', sessionId: null, cpu: 5.4, memoryMib: 6210, count: 45, pids: Array.from({ length: 45 }, (_, i) => 100 + i),
  parts: [
    { name: 'pages', cpu: 3.9, memoryMib: 4880, count: 43, pids: Array.from({ length: 43 }, (_, i) => 100 + i) },
    { name: 'graphics', cpu: 1.5, memoryMib: 1330, count: 2, pids: [143, 144] },
  ],
}
const AGENT: Program = { name: 'Fix\nthe "login"', kind: 'agent', sessionId: 's2', terminalId: 't2', cpu: 0.3, memoryMib: 620, count: 1, pids: [77], parts: [] }

const LINUX = systemOf('linux', '7.0.0-56-generic', '#56 SMP PREEMPT_DYNAMIC', 'x64')
const WINDOWS = systemOf('win32', '10.0.26100', 'Windows 11 Pro', 'x64')
/** What Windows gives: no pressure, no load, a page file, letters for the disks. */
const ON_WINDOWS: Machine = {
  ...machine(0.5),
  cpu: { usage: 24, cores: [20, 28] },
  memory: { total_mib: 32_768, available_mib: 4096, swap_total_mib: 8192, swap_used_mib: 8000 },
  filesystems: [{ mount: 'C:', total_mib: 476_000, available_mib: 20_000 }],
  pressure: undefined,
}
const reading = (m = machine(0.5), system = LINUX): Reading => ({ now: NOW, system, metrics: metricsOf(m, series(NOW), NOW), series: series(NOW), programs: [BROWSER, AGENT], gone: null })
const prompt = (subject: Subject, r = reading(), isUnderWay = false) => askPrompt(subject, 'Why is the swap full?\n', r, isUnderWay)!

for (const [name, r, swap, disk] of [
  ['linux', reading(), 'Swap 920 MiB of 8 GiB (11%).', '/ 473 of 946 GiB (50%)'],
  ['windows', reading(ON_WINDOWS, WINDOWS), 'Swap 7.8 of 8 GiB (98%).', 'C: 445 of 465 GiB (96%)'],
] as const)
  test(`${name}: the prompt holds the question, the figures of the swap, their curve and the rest of the machine`, () => {
    const text = prompt({ domain: 'mem', measure: 'Swap' }, r)
    const [question, where, figures, rest, how] = text.split('\n\n')
    assert.equal(question, 'Why is the swap full?')
    assert.match(where!, /^This is about the machine you run on\. I am looking at Memory > Swap in a monitoring panel, which read this at \d\d:\d\d:$/)
    const [first, memory, curve] = figures!.split('\n')
    assert.equal(first, swap)
    assert.ok(memory!.startsWith('Memory: ') && !memory!.includes('Swap'))
    // No reading of the swap is kept: the curve is named after what it shows.
    assert.match(curve!, /^Memory used on the machine, %, over the last 9m 55s, oldest first: (\d+, ){14}\d+\. Lowest 60, highest 62\.$/)
    assert.ok(rest!.includes(`- System: ${r.system}.`) && rest!.includes(disk) && rest!.includes('First programs by memory: "Browser" 6.1 GiB, "Fix the "login"" 620 MiB.'))
    assert.ok(!rest!.includes('- Memory'))
    assert.match(how!, /investigate on the machine[^]*Stop no program and change no setting unless I ask for it here\.$/)
  })

test('the system is named with its version', () => {
  assert.deepEqual([LINUX, WINDOWS], ['Linux 7.0.0-56-generic, x64', 'Windows 11 Pro (10.0.26100), x64'])
})

test('a domain comes with its alerts and all its measures', () => {
  const figures = prompt({ domain: 'disk' }, reading(machine(0.96))).split('\n\n')[2]!
  assert.match(figures, /^Disk: 96%, 37\.8 GiB free\. Alert: \/ is 96% full\. \/ 908 of 946 GiB \(96%\)\. \/data 1\.1 of 3\.6 TiB \(31%\)\. Read 1\.8 MiB\/s\. Write 6\.2 MiB\/s\.\nReads and writes of all the disks, KiB\/s,/)
  // Nothing answered for a while.
  assert.match(prompt({ domain: 'net' }).split('\n\n')[2]!, /Round trip to the internet, ms, [^:]*: (\d+, ){5}(\d+|no answer), /)
})

test('a program comes with its processes, by part, and a part is pointed at', () => {
  const figures = prompt({ program: 'app:Browser', part: 'graphics' }).split('\n\n')
  assert.ok(figures[1]!.includes('I am looking at "graphics", a part of the program "Browser" in'))
  const [whole, pages, graphics] = figures[2]!.split('\n')
  assert.equal(whole, '"Browser": 6.1 GiB of memory, 5.4% of the CPU, 45 processes. It is made of:')
  assert.match(pages!, /^- "pages": 4\.8 GiB of memory, 3\.9% of the CPU, 43 processes, process ids 100, 101, .*, 139 and 3 more$/)
  assert.equal(graphics, '- "graphics": 1.3 GiB of memory, 1.5% of the CPU, 2 processes, process ids 143, 144 (the one I ask about)')
  assert.ok(figures[2]!.includes('Memory used on the machine') && figures[2]!.includes('CPU use of the machine'))
})

test('an agent is named by its session, on one line', () => {
  const [, where, figures] = prompt({ program: 'agent:t2' }).split('\n\n')
  assert.ok(where!.includes('the agent "Fix the "login"", with what runs in its terminal'))
  assert.ok(figures!.startsWith('"Fix the "login"": 620 MiB of memory, 0.3% of the CPU, 1 process, process id 77.\n'))
})

test('a program that left the list is told as it was, and what nothing is known of is not asked about', () => {
  const gone = { ...reading(), programs: [AGENT], gone: { program: BROWSER, at: NOW - 60_000 } }
  assert.match(prompt({ program: 'app:Browser' }, gone), /no longer among the first programs of the panel\. As it was at \d\d:\d\d:\n"Browser": 6\.1 GiB/)
  assert.deepEqual([{ program: 'app:Other' }, { domain: 'mem', measure: 'Other' }].map(s => askPrompt(s as Subject, 'Why?', gone, false)), [null, null])
})

test('only an agent with work of its own is told that the question is beside it', () => {
  assert.deepEqual([true, false].map(isUnderWay => prompt({ domain: 'cpu' }, reading(), isUnderWay).includes('This is a side question')), [true, false])
})

// ---- The questions asked ----

const SWAP: Subject = { domain: 'mem', measure: 'Swap' }
const TO: SendTo = { kind: 'newAgent', type: 'claude' }

/** The questions over a sender that lands them in the terminal `term-new` of `w1`, or refuses them. */
const asker = async (over: { kept?: unknown; land?: () => Promise<Landing>; read?: AskOptions['read'] } = {}) => {
  const sent: [SendTo, Message][] = []
  const calls: [string, any][] = []
  const stored: Record<string, unknown> = { inquiries: over.kept }
  let changes = 0
  const ask = createAsk({
    host: { call: async (method: string, params: unknown) => void calls.push([method, params]) } as unknown as AskOptions['host'],
    storage: { get: async (key: string) => stored[key], set: async (key: string, value: unknown) => void (stored[key] = value) } as unknown as AskOptions['storage'],
    sender: {
      targets: async () => ({ agents: [], types: [], projects: [], isHere: true }),
      send: async (to, message, _what, onSent, onRefused) => {
        sent.push([to, message])
        try {
          onSent(await (over.land ?? (async () => ({ title: '', workspaceId: 'w1', terminalId: 'term-new', sessionId: null })))())
          return { ok: true, reason: null }
        } catch (e) {
          onRefused?.()
          return { ok: false, reason: (e as Error).message }
        }
      },
    },
    read: over.read ?? (() => reading()),
    onChange: () => changes++,
  })
  await wait()
  const follow = (over: Parameters<typeof agent>[1] | null, said?: Parameters<typeof state>[0]) =>
    ask.follow(roster({ w1: [agent('other'), ...(over ? [agent('new', over)] : [])] }), () => said && state(said))
  const states = () => ask.view().map(q => q.state)
  return { ask, sent, calls, stored, follow, states, changes: () => changes }
}

test('a question goes with its prompt to this machine only, and is kept', async () => {
  const { ask, sent, stored } = await asker()
  assert.deepEqual(await ask.ask({ subject: SWAP, question: ' Why? ', to: TO }), { ok: true, reason: null })
  const [[to, { prompt, title, isLocal }]] = sent as [[SendTo, Message]]
  assert.deepEqual([to, title, isLocal, prompt.includes('Swap 920 MiB of 8 GiB')], [TO, ' Why? ', true, true])
  const asked: Inquiry[] = [{ subject: SWAP, question: 'Why?', state: 'working' }]
  assert.deepEqual([ask.view(), (stored.inquiries as unknown[]).length], [asked, 1])
})

test('an agent that starts is idle for a moment: it has answered once it has worked', async () => {
  const { ask, follow, states } = await asker()
  await ask.ask({ subject: SWAP, question: 'Why?', to: TO })
  const seen: string[] = []
  for (const s of ['done', 'working', 'blocked', 'working', 'done', 'working'] as const) {
    follow({ state: s })
    seen.push(...states())
  }
  // What it does after its answer is another matter.
  assert.deepEqual(seen, ['working', 'working', 'blocked', 'working', 'answered', 'answered'])
  follow({ state: 'working' }, { question: { at: 1 } as never })
  assert.deepEqual(states(), ['answered'])
})

test('the mark of a question goes with its agent, not before Orca listed it', async () => {
  const { ask, follow, states, changes } = await asker()
  await ask.ask({ subject: SWAP, question: 'Why?', to: TO })
  ask.follow(new Map(), () => undefined)
  follow(null)
  assert.deepEqual(states(), ['working'])
  follow({ state: 'working' })
  const before = changes()
  follow({ state: 'working' })
  assert.equal(changes(), before)
  follow(null)
  assert.deepEqual(states(), [])
})

test('an agent that never shows is forgotten, and one idle for long has answered', async () => {
  const old = (phase: string, minutes: number) => ({ subject: SWAP, question: 'Why?', phase, at: Date.now() - minutes * 60_000, workspaceId: 'w1', terminalId: 'term-new' })
  const lost = await asker({ kept: [old('sent', 11), { nothing: true }] })
  assert.equal(lost.states().length, 1)
  lost.follow(null)
  assert.deepEqual(lost.states(), [])
  const missed = await asker({ kept: [old('starting', 1)] })
  missed.follow({ state: 'done' })
  assert.deepEqual(missed.states(), ['answered'])
})

test('a new workspace may get its terminal later: its agent is the one asked', async () => {
  const { ask, follow, calls } = await asker({ land: async () => ({ title: '', workspaceId: 'w1', terminalId: null, sessionId: null }) })
  await ask.ask({ subject: SWAP, question: 'Why?', to: { kind: 'newWorkspace', type: 'claude', projectId: 'p1' } })
  assert.deepEqual(await ask.show(SWAP), { ok: true })
  follow(null)
  assert.deepEqual(await ask.show(SWAP), { ok: true })
  assert.deepEqual(calls, [['workspace.open', { workspaceId: 'w1' }], ['terminal.focus', { terminalId: 'term-other' }]])
})

test('a question that could not leave gives back the one before it, and one asked meanwhile stays', async () => {
  let refuse = (_: Error) => {}
  const { ask, stored } = await asker({ land: () => (stored.isRefusing ? new Promise((_, no) => (refuse = no)) : Promise.resolve({ title: '', workspaceId: 'w1', terminalId: 'term-new', sessionId: null })) })
  await ask.ask({ subject: SWAP, question: 'First?', to: TO })
  stored.isRefusing = true
  const second = ask.ask({ subject: { measure: 'Swap', domain: 'mem' }, question: 'Second?', to: TO })
  await wait()
  assert.deepEqual([ask.view().map(q => q.question), await ask.show(SWAP)], [['Second?'], { ok: false, reason: 'Its agent is still starting' }])
  refuse(new Error('No'))
  assert.deepEqual([await second, ask.view().map(q => q.question)], [{ ok: false, reason: 'No' }, ['First?']])
  const third = ask.ask({ subject: SWAP, question: 'Third?', to: TO })
  await wait()
  const refuseThird = refuse
  stored.isRefusing = false
  await ask.ask({ subject: SWAP, question: 'Fourth?', to: TO })
  refuseThird(new Error('No'))
  await third
  assert.deepEqual(ask.view().map(q => q.question), ['Fourth?'])
})

test('nothing is asked without a reading, and nothing shown without an agent', async () => {
  const { ask, sent } = await asker({ read: () => null })
  assert.deepEqual(await ask.ask({ subject: SWAP, question: 'Why?', to: TO }), { ok: false, reason: 'The panel has no reading of it any more' })
  assert.deepEqual([sent, ask.view(), await ask.show(SWAP)], [[], [], { ok: false, reason: 'Its agent is closed' }])
})
