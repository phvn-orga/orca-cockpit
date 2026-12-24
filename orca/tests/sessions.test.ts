import { assert, test } from 'orca/testing'

import { ENTRY_KEEP_MS, awaitedOf, pickNow, sessionsOf, viewOf, withEnd, withState } from '../src/sessions'
import type { Around, Entries } from '../src/sessions'
import { agent, checks, entry, place, roster, state, topic, unread } from './worker-fixtures'

const AROUND: Around = { place: unread, awaited: () => ({}), resourcesOf: () => null }
const ids = (list: { sessionId: string }[]) => list.map(s => s.sessionId)
const focused = (at: number) => entry({ focus: 'focused', focusedAt: at })
const blurred = (at: number | null) => entry({ focus: 'blurred', focusedAt: at })

test('a state replaces the one before, and a session silent for a day is dropped', () => {
  const first = withState(new Map(), 'a', state({ title: 'One' }), 1000)
  const ended = withEnd(first, 'a')
  assert.deepEqual([ended.get('a')!.isEnded, withEnd(first, 'unknown').has('unknown')], [true, false])
  const next = withState(ended, 'a', state({ title: 'Two' }), 2000)
  assert.deepEqual([next.get('a')!.state.title, next.get('a')!.isEnded, next.get('a')!.receivedAt], ['Two', false, 2000])
  assert.deepEqual([...withState(next, 'b', state(), 2000 + ENTRY_KEEP_MS).keys()], ['b'])
})

test('lists the Claude Code sessions of every workspace, without the ended ones', () => {
  const list = sessionsOf(
    roster({
      w1: [agent('a'), agent('gone'), agent('other', { agent: 'codex' }), agent('posts', { agent: null, title: null }), agent(null)],
      w2: [agent('b', { stateStartedAt: 500 })],
    }),
    'w1',
    new Map([['gone', entry({}, { isEnded: true })], ['posts', entry({ title: 'Its own title' })]]),
  )
  assert.deepEqual(ids(list).sort(), ['a', 'b', 'posts'])
  assert.deepEqual([list.at(-1)!.sessionId, list.at(-1)!.workspace], ['b', 'Name of w2'])
  assert.deepEqual(list.map(s => s.title).sort(), ['Agent a', 'Agent b', 'Its own title'])
})

test('the terminal with the focus comes first, then the last one that had it', () => {
  const agents = ['now', 'before', 'long ago', 'busy', 'never'].map(id => agent(id, { stateStartedAt: 100 }))
  const entries: Entries = new Map([
    ['before', blurred(300)],
    ['long ago', blurred(50)],
    ['now', focused(400)],
    ['never', blurred(null)],
    // It works, which is no visit of the person's.
    ['busy', entry({ focus: 'blurred', focusedAt: 20, turn: { isRunning: true, startedAt: 9000, tool: null } })],
  ])
  assert.deepEqual(ids(sessionsOf(roster({ w1: agents }), 'w1', entries)), ['now', 'before', 'long ago', 'busy', 'never'])
})

test('a session that does not say counts as used when it was last active', () => {
  const agents = [agent('quiet', { stateStartedAt: 900 }), agent('asked', { stateStartedAt: 100 }), agent('blurred', { stateStartedAt: 100 })]
  const entries: Entries = new Map([['asked', entry({ turn: { isRunning: true, startedAt: 950, tool: null } })], ['blurred', blurred(920)]])
  assert.deepEqual(ids(sessionsOf(roster({ w1: agents }), 'w1', entries)), ['asked', 'blurred', 'quiet'])
})

test("the panel shows the focused workspace's session, whatever the others do", () => {
  const list = (focus: string) => sessionsOf(roster({ w1: [agent('a')], w2: [agent('b', { stateStartedAt: 9000 })] }), focus, new Map([['b', focused(9000)]]))
  const show = (focus: string) => viewOf(list(focus), focus, null, new Map(), null, AROUND)
  assert.equal(show('w1')!.sessionId, 'a')
  assert.equal(show('w2')!.sessionId, 'b')
  assert.equal(show('empty'), null)
})

test('a pick holds until another terminal takes the focus', () => {
  const picked = { sessionId: 'b', at: 1000, workspaceId: 'w1' }
  const now = (entries: Entries, focus = 'w1') => pickNow(sessionsOf(roster({ w1: [agent('a'), agent('b')], w2: [agent('c')] }), focus, entries), focus, picked)
  assert.equal(now(new Map([['a', focused(900)]])), picked)
  // Its own terminal taking the focus is the pick itself.
  assert.equal(now(new Map([['b', focused(1100)]])), picked)
  assert.equal(now(new Map([['a', focused(1100)]])), null)
  assert.equal(now(new Map([['c', focused(1100)]])), null)
  // Losing the focus says nothing of another terminal.
  assert.equal(now(new Map([['a', blurred(1100)]])), picked)
  assert.equal(pickNow([], 'w1', picked), null)
  assert.equal(pickNow([], 'w1', null), null)
})

test("a session that does not say ends a pick by its activity, in the focused workspace only", () => {
  const picked = { sessionId: 'a', at: 1000, workspaceId: 'w1' }
  const now = (over: Record<'b' | 'c', number>) =>
    pickNow(sessionsOf(roster({ w1: [agent('a'), agent('b', { stateStartedAt: over.b })], w2: [agent('c', { stateStartedAt: over.c })] }), 'w1', new Map()), 'w1', picked)
  assert.equal(now({ b: 900, c: 1100 }), picked)
  assert.equal(now({ b: 1100, c: 900 }), null)
})

test("a pick in another workspace holds there, and ends when the person goes elsewhere", () => {
  const all = roster({ w1: [agent('a')], w2: [agent('b')], w3: [agent('c')] })
  const now = (focus: string, pick: { sessionId: string; at: number; workspaceId: string }) => pickNow(sessionsOf(all, focus, new Map()), focus, pick)
  const picked = { sessionId: 'b', at: 1000, workspaceId: 'w1' }
  assert.equal(now('w1', picked), picked)
  assert.equal(now('w3', picked), null)
  // Gone to the picked session's workspace, it is the one to leave.
  const there = now('w2', picked)!
  assert.equal(there.workspaceId, 'w2')
  assert.equal(now('w1', there), null)
})

test('what shows of a session: its state, its places, its awaited pull requests and what it uses', () => {
  const topics = [
    topic({ state: 'waiting', wait: { kind: 'ci', repo: 'acme/shop', pr: 4 } }),
    topic({ state: 'waiting', wait: { kind: 'other' } }),
    // Over: nobody waits on it.
    topic({ state: 'done', wait: { kind: 'review', repo: 'acme/shop', pr: 5 } }),
  ]
  const e = entry({ topics, places: [place()] }, { receivedAt: 7 })
  assert.deepEqual(awaitedOf(e.state), [{ repo: 'acme/shop', pr: 4 }])
  const read = { pr: null, checks: checks(), status: 'ok' as const }
  const usage = { cpu: 1, memoryMib: 2, processes: 3 }
  const sessions = sessionsOf(roster({ w1: [agent('a')] }), 'w1', new Map([['a', e]]))
  const view = viewOf(sessions, 'w1', { sessionId: 'a', at: 1, workspaceId: 'w1' }, new Map([['a', e]]), null, {
    place: p => ({ ...p, ...read }),
    awaited: () => ({ 'acme/shop#4': read, 'acme/shop#5': read }),
    resourcesOf: id => (id === 'term-a' ? usage : null),
  })!
  assert.deepEqual([view.isManual, view.isEnded, view.receivedAt, view.resources, view.terminalId], [true, false, 7, usage, 'term-a'])
  assert.deepEqual(view.places, [{ ...place(), ...read }])
  assert.deepEqual(view.awaited, { 'acme/shop#4': read })
  assert.equal('workspaceId' in view, false)
})

test('a session that ended stays, marked so, until another takes its place', () => {
  const at = (r: Parameters<typeof roster>[0], entries: Entries, last: ReturnType<typeof viewOf>) => viewOf(sessionsOf(roster(r), 'w1', entries), 'w1', null, entries, last, AROUND)
  const live = at({ w1: [agent('a')] }, new Map([['a', entry()]]), null)!
  const ended = at({ w1: [agent('a')] }, withEnd(new Map([['a', entry()]]), 'a'), live)!
  assert.deepEqual([ended.sessionId, ended.isEnded, ended.state], ['a', true, live.state])
  assert.equal(at({ w1: [] }, new Map(), ended)!.sessionId, 'a')
  assert.equal(at({ w1: [agent('b')] }, new Map(), ended)!.sessionId, 'b')
})
