import { assert, test } from 'orca/testing'

import { createAskPanel } from '../src/ask-panel'
import { metricsOf } from '../src/metrics'
import type { Live, SendTargets, Subject } from '../src/model'
import { subjectKey, targetOf } from '../src/subject'
import { askBox, askButton } from '../src/view/ask'
import { destinationOf, sendMenu } from '../src/view/send'
import { scene } from './sample'
import { wait } from './worker-fixtures'

const NOW = Date.now()
const { live: SAMPLE, answers } = scene('busy', NOW)
const LIVE: Live = { ...SAMPLE, inquiries: [] }
const TARGETS = answers['task.targets'] as SendTargets
const metrics = metricsOf(LIVE.machine!, LIVE.series, NOW)
const SWAP: Subject = { domain: 'mem', measure: 'Swap' }
const BROWSER: Subject = { program: 'app:Browser' }
const look = (s: Subject, by: 'cpu' | 'mem' = 'mem', live = LIVE) => targetOf(s, metrics, live.processes!, by, live.session!.sessionId)

test('each target has its name, its value and a question made ready', () => {
  const said = (s: Subject, by?: 'cpu') => Object.values(look(s, by)!).slice(1)
  assert.deepEqual(said(SWAP), ['Swap', '920 MiB of 8 GiB', 'Why is the swap full, and can it be emptied?'])
  assert.deepEqual(said({ domain: 'net' }), ['Network', '14 ms', 'Is the network healthy, and what limits it?'])
  assert.deepEqual(said({ domain: 'disk', measure: '/data' }), ['/data', '1.1 of 3.6 TiB', 'What fills “/data”, and what can go?'])
  // The question follows what the programs are sorted by.
  assert.deepEqual(said(BROWSER), ['Browser', '6.1 GiB', 'Why does “Browser” use so much memory, and what can I do about it?'])
  assert.deepEqual(said({ ...BROWSER, part: 'Renderer' }, 'cpu'), ['Renderer, Browser', '3.9%', 'What does “Renderer” do in “Browser”, and why does it use this much CPU?'])
  // “This session” would be another one for the agent that reads it.
  assert.deepEqual(said({ program: 'agent:t1' }), ['This session', '434 MiB', 'Why does the agent “Pay in three parts” use so much memory, and what can I do about it?'])
  assert.deepEqual([look({ program: 'app:Gone' }), look({ ...BROWSER, part: 'Gone' }), look({ domain: 'mem', measure: 'Gone' })], [null, null, null])
})

test('the button of a target stays once an agent was asked, and says where it stands', () => {
  const button = (state?: 'working' | 'blocked' | 'answered') => askButton(SWAP, 'Swap', { open: null, asked: new Map(state ? [[subjectKey(SWAP), { subject: SWAP, question: 'Is <it> full?', state }]] : []) }, 'in-bar')
  assert.match(button(), /class="akb in-bar"[^>]*aria-label="Ask an agent about Swap" data-tip="Ask an agent"/)
  assert.match(button('working'), /class="akb in-bar on working"[^>]*aria-label="Working: agent asked about Swap" data-tip="Working: Is &#60;it&#62; full\?"/)
  assert.match(button('blocked'), /aria-label="Needs you: /)
  assert.match(button('answered'), /aria-label="Answered: /)
})

test('a question chooses where it goes, on this machine only', () => {
  const menu = (targets: SendTargets, type: string | null = null) => sendMenu(targets, type, NOW, { to: { kind: 'agent', terminalId: 't1' } })
  const options = (html: string) => [...html.matchAll(/data-a="([^"]*)"(?: data-v="([^"]*)")?([^>]*)>/g)].map(m => [m[1], m[2] ?? '', /aria-current="true"/.test(m[3]!), /disabled/.test(m[3]!)])
  assert.deepEqual(options(menu(TARGETS)).slice(0, 3), [['question', '', false, false], ['send-agent', 't1', true, false], ['send-agent', 't2', false, false]])
  // A workspace elsewhere: its agents would look at their own machine.
  assert.deepEqual(options(menu({ ...TARGETS, isHere: false })).filter(o => o[3]).map(o => o[1]), ['t1', 't2', 't3', 'claude'])
  assert.deepEqual(options(menu(TARGETS, 'claude')).slice(-2), [['send-workspace', 'p1', false, false], ['send-workspace', 'p2', false, true]])
  assert.match(menu(TARGETS, 'claude'), /docs-site<small>On another machine/)
  assert.deepEqual([destinationOf('send-workspace', 'p1', null), destinationOf('where', '', 'claude')], [null, null])
})

test('the question can be sent once it has words and a destination', () => {
  const box = (over: object) => askBox({ target: look(SWAP)!, text: 'Why?', targets: TARGETS, to: { kind: 'newAgent', type: 'claude' }, asked: undefined, ...over })
  const isOff = (html: string) => /data-a="start"[^>]*disabled/.test(html)
  assert.deepEqual([box({}), box({ text: ' ' }), box({ to: null }), box({ to: null, targets: null })].map(isOff), [false, true, true, false])
  assert.ok(box({}).includes('New Claude agent') && box({ to: null }).includes('Choose an agent'))
  assert.ok(box({ to: { kind: 'newWorkspace', type: 'claude', projectId: 'p1' } }).includes('New workspace of storefront'))
})

// What the panel reads of the page: an element and its data.
class FakeElement {
  constructor(readonly dataset: Record<string, string>, readonly value = '') {}
  closest() {
    return this.dataset.a === undefined ? null : this
  }
}
class FakeField extends FakeElement {}
Object.assign(globalThis, { Element: FakeElement, HTMLTextAreaElement: FakeField, document: { querySelector: () => null }, CSS: { escape: (s: string) => s } })

/** The question over a panel; `answer` gives what the worker answers to `machine.ask`. */
const used = (over: { live?: Partial<Live>; targets?: SendTargets; answer?: () => unknown } = {}) => {
  let live = { ...LIVE, ...over.live }
  const requests: [string, any][] = []
  const toasts: [string, (() => void) | undefined, string | undefined, string | undefined][] = []
  const shown: string[] = []
  let float: { html: () => string; onClose?: () => void } | null = null
  const closed = () => {
    const { onClose } = float ?? {}
    float = null
    onClose?.()
  }
  const request = async (name: string, input: any) => {
    requests.push([name, input])
    return name === 'task.targets' ? (over.targets ?? TARGETS) : name === 'machine.ask' ? (over.answer?.() ?? { ok: true, reason: null }) : { ok: true }
  }
  Object.assign(globalThis, { orca: { plugin: { request } } })
  const asks = createAskPanel(
    {
      live: () => live,
      todo: () => null!,
      now: () => NOW,
      draw: () => {},
      drawNow: () => {},
      toast: (text, act, tone, _isKept, label) => toasts.push([text, act, tone, label]),
      act: async () => ({ ok: true }),
      choose: () => {},
      asked: () => ({}),
      float: (_anchor, html, onClose) => ((float = { html, onClose }), closed),
      show: to => shown.push(to),
    },
    s => look(s, 'mem', live),
  )
  const fire = async (type: string, target: FakeElement, more = {}) => {
    const isMine = asks.onEvent({ type, target, preventDefault() {}, ...more } as unknown as Event)
    await wait()
    return isMine
  }
  return {
    asks,
    requests,
    toasts,
    shown,
    html: () => float?.html() ?? null,
    typed: () => /<textarea[^>]*>([^<]*)/.exec(float?.html() ?? '')?.[1],
    set: (next: Partial<Live>) => (live = { ...live, ...next }),
    open: async (s: Subject) => (asks.open(subjectKey(s)), wait()),
    press: (a: string, v = '') => fire('click', new FakeElement({ a, v })),
    type: (text: string) => fire('input', new FakeField({}, text)),
    enter: (more = {}) => fire('keydown', new FakeField({}), { key: 'Enter', ...more }),
    leave: closed,
    asked: () => requests.filter(([name]) => name === 'machine.ask').map(([, input]) => input),
  }
}

test('one press then Enter asks a new agent the question made ready', async () => {
  const u = used()
  await u.open(SWAP)
  assert.equal(u.typed(), 'Why is the swap full, and can it be emptied?')
  assert.equal(await u.enter({ shiftKey: true }), false)
  await u.enter()
  assert.deepEqual(u.asked(), [{ subject: SWAP, question: 'Why is the swap full, and can it be emptied?', to: { kind: 'newAgent', type: 'claude' } }])
  assert.equal(u.html(), null)
  const [[said, act, tone, label]] = u.toasts as [(typeof u.toasts)[number]]
  assert.deepEqual([said, tone, label], ['New Claude agent started', 'good', 'Show'])
  act!()
  await wait()
  assert.deepEqual([u.requests.at(-1), u.shown], [['machine.showAgent', { subject: SWAP }], ['session']])
})

test('Enter before the destinations are read still goes to a new agent', async () => {
  const u = used()
  u.asks.open(subjectKey(SWAP))
  await u.enter()
  assert.deepEqual(u.asked().map(a => a.to), [{ kind: 'newAgent', type: 'claude' }])
})

test('choosing a destination comes back to the question, its text kept', async () => {
  const u = used()
  await u.open(BROWSER)
  await u.type('Is it normal?')
  await u.press('where')
  assert.ok(u.html()!.includes('Back to the question'))
  await u.press('send-agent', 't3')
  assert.equal(u.typed(), 'Is it normal?')
  await u.press('where')
  await u.press('workspace', 'claude')
  await u.press('send-workspace', 'p1')
  assert.ok(u.html()!.includes('New workspace of storefront'))
  await u.press('start')
  assert.deepEqual(u.asked(), [{ subject: BROWSER, question: 'Is it normal?', to: { kind: 'newWorkspace', type: 'claude', projectId: 'p1' } }])
  assert.equal(u.toasts[0]![0], 'New workspace of storefront started')
})

test('a question that could not leave, or was left, is there when its target opens again', async () => {
  const u = used({ answer: () => ({ ok: false, reason: 'This agent is gone' }) })
  await u.open(SWAP)
  await u.type('Half a ques')
  u.leave()
  await u.open(BROWSER)
  assert.match(u.typed()!, /^Why does “Browser”/)
  await u.open(SWAP)
  assert.equal(u.typed(), 'Half a ques')
  await u.type('Whole question')
  await u.enter()
  assert.deepEqual(u.toasts.map(t => [t[0], t[2]]), [['This agent is gone', 'bad']])
  await u.open(SWAP)
  assert.equal(u.typed(), 'Whole question')
  u.leave()
  // Refused after the panel said it had left.
  u.asks.giveBack(BROWSER, 'Long question')
  await u.open(BROWSER)
  assert.equal(u.typed(), 'Long question')
  // A press on the same button closes it.
  await u.open(BROWSER)
  assert.equal(u.html(), null)
})

test('where no agent can start, the question waits for a destination', async () => {
  const u = used({ targets: { ...TARGETS, isHere: false } })
  await u.open(SWAP)
  assert.ok(u.html()!.includes('Choose an agent'))
  await u.enter()
  assert.deepEqual([u.asked(), u.typed()], [[], 'Why is the swap full, and can it be emptied?'])
  u.leave()
  // Typed faster than the destinations were read.
  u.asks.open(subjectKey(SWAP))
  await u.enter()
  assert.deepEqual([u.asked(), u.toasts[0]![0]], [[], 'No agent can start here: choose where the question goes'])
})

test('a target already asked about leads to its agent, and takes another question', async () => {
  const u = used({ live: { inquiries: [{ subject: SWAP, question: 'Why?', state: 'answered' }] } })
  await u.open(SWAP)
  assert.deepEqual([u.typed(), /Why\?<small>Answered · show its terminal/.test(u.html()!)], ['', true])
  assert.equal(u.asks.ui().asked.get(subjectKey(SWAP))!.state, 'answered')
  await u.press('agent')
  assert.deepEqual([u.requests.at(-1), u.html(), u.shown], [['machine.showAgent', { subject: SWAP }], null, ['session']])
})

test('a program that leaves the list stays while its question is open', async () => {
  const u = used()
  await u.open(BROWSER)
  const others = LIVE.processes!.filter(p => p.name !== 'Browser')
  u.set({ processes: others })
  assert.deepEqual([u.asks.withAsked(others)!.at(-1)!.name, u.asks.program()], ['Browser', 'app:Browser'])
  assert.ok(u.html()!.includes('6.1 GiB'))
  u.leave()
  assert.deepEqual([u.asks.withAsked(others), u.asks.program()], [others, null])
})
