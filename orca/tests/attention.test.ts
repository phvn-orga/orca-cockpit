import { assert, test } from 'orca/testing'

import type { SessionPlace } from '../src/api'
import { attentionOf } from '../src/attention'
import type { Place } from '../src/model'
import { workedOn } from '../src/pulls'
import { sessionsOf } from '../src/sessions'
import type { Entries } from '../src/sessions'
import { agent, checks, entry, place, pr, roster, topic, unread } from './worker-fixtures'

const PR = pr()
const job = (name: string, state: 'passed' | 'failed') => ({ name, state, startedAt: 1, finishedAt: 2 })
const FAILED = checks({ state: 'failed', finishedAt: 50, jobs: [job('build', 'passed'), job('lint', 'failed')] })

const of = (entries: Entries, look: (p: SessionPlace) => Place = unread, agents = [...entries.keys()].map(id => agent(id))) =>
  attentionOf(sessionsOf(roster({ w1: agents }), 'w1', entries), entries, look, id => workedOn(entries.get(id)?.state.places ?? []))

test('nothing waits for the person while the agents work', () => {
  assert.deepEqual(of(new Map([['a', entry({ topics: [topic(), topic({ state: 'waiting', wait: { kind: 'agents' } })], places: [place()] })]])), [])
})

test('an open question waits, in its own words when the session gives them', () => {
  assert.deepEqual(of(new Map([['a', entry({ question: { text: 'Which port?', at: 40 } })]])), [
    { id: 'question:a', kind: 'question', sessionId: 'a', title: 'Which port?', detail: 'Name of w1', at: 40, topic: null, url: null, pull: null },
  ])
  // A permission, say: Orca knows the agent waits, and not for what.
  const blocked = of(new Map(), unread, [agent('b', { state: 'blocked', stateStartedAt: 30 }), agent('c', { state: 'waiting', stateStartedAt: 20 })])
  assert.deepEqual(blocked.map(a => [a.id, a.title, a.at]), [['question:c', 'Agent c', 20], ['question:b', 'Agent b', 30]])
})

test('a topic waits when it asks or is awaiting, whatever else goes on in it', () => {
  const ask = { step: 'Choose', question: 'Which one?' }
  const topics = [topic({ label: 'Two', asks: [ask, ask], updatedAt: 5 }), topic({ label: 'One', state: 'awaiting', asks: [ask], updatedAt: 6 }), topic({ label: 'None', state: 'awaiting', updatedAt: 7 }), topic({ label: 'Over', state: 'done', asks: [ask] })]
  assert.deepEqual(of(new Map([['a', entry({ topics })]])).map(a => [a.id, a.title, a.detail, a.topic, a.at]), [
    ['topic:a:Two', 'Two', '2 answers awaited · Name of w1', 'Two', 5],
    ['topic:a:One', 'One', '1 answer awaited · Name of w1', 'One', 6],
    ['topic:a:None', 'None', 'Awaits you · Name of w1', 'None', 7],
  ])
})

test('a topic the person replied to waits for them no more, until the agent took the reply into account', () => {
  const asks = [{ step: 'Choose', question: 'Which one?' }]
  const replies = [{ text: 'The first', at: 8, readAt: null }]
  const kinds = (over: Partial<Parameters<typeof topic>[0]>) => of(new Map([['a', entry({ topics: [topic({ state: 'awaiting', asks, ...over })] })]])).map(a => a.kind)
  assert.deepEqual([kinds({ replies }), kinds({ state: 'active', replies }), kinds({})], [[], [], ['topic']])
})

test('a topic waits until its last question is answered, and says how many are left', () => {
  const asks = ['One', 'Two', 'Three'].map(step => ({ step, question: `${step}?` }))
  const answers = asks.map(a => ({ ...a, text: 'Yes', at: 8, readAt: null }))
  const details = (n: number) => of(new Map([['a', entry({ topics: [topic({ state: 'awaiting', asks, answers: answers.slice(0, n) })] })]])).map(a => a.detail)
  assert.deepEqual([0, 1, 2, 3].map(details), [['3 answers awaited · Name of w1'], ['2 answers awaited · Name of w1'], ['1 answer awaited · Name of w1'], []])
})

test('failed checks wait on a branch the session works on, not on one it read or already merged', () => {
  const look = (over: Partial<Place>) => (p: SessionPlace): Place => ({ ...unread(p), checks: FAILED, status: 'ok', ...over })
  const at = (p: Partial<SessionPlace>, over: Partial<Place> = {}) => of(new Map([['a', entry({ places: [place(p)] })]]), look(over)).map(a => [a.kind, a.title, a.detail, a.at, a.url])
  const found = (title: string) => [['checks', title, 'Name of w1', 50, 'https://github.com/acme/shop/actions/runs/1']]
  assert.deepEqual(at({}, { pr: PR }), found('lint failed on #66'))
  assert.deepEqual(at({ isCurrent: false }), found('lint failed on feature'))
  assert.deepEqual(at({}, { checks: checks({ ...FAILED, jobs: [job('lint', 'failed'), job('test', 'failed'), job('e2e', 'failed')] }) }), found('lint and 2 more failed on feature'))
  assert.deepEqual(at({ isCurrent: false, isWritten: false }), [])
  assert.deepEqual(at({}, { pr: { ...PR, state: 'merged' } }), [])
  // Work went on after the merge: what failed is the branch, not the pull request.
  assert.deepEqual(at({}, { pr: { ...PR, state: 'merged', hasMoved: true } }), found('lint failed on feature'))
  assert.deepEqual(at({}, { checks: checks({ state: 'running' }) }), [])
  // A branch checked out to be read, in a session that tells what it committed.
  assert.deepEqual(at({ isCurrent: false, branches: [] }), [])
  assert.deepEqual(at({ isCurrent: false, branch: 'main', branches: ['feature'] }), found('lint failed on feature'))
})

test('failed checks lead to their pull request, when there is one', () => {
  const at = (over: Partial<Place>) => of(new Map([['a', entry({ places: [place()] })]]), p => ({ ...unread(p), checks: FAILED, status: 'ok', repo: 'acme/shop', ...over })).map(a => [a.title, a.pull])
  assert.deepEqual(at({ pr: PR }), [['lint failed on #66', 'acme/shop@feature']])
  assert.deepEqual(at({ pr: PR, forge: 'azure' }), [['lint failed on !66', 'acme/shop@feature']])
  assert.deepEqual(at({}), [['lint failed on feature', null]])
})

test('two sessions on one branch wait for one fix, and questions come first', () => {
  const places = [place()]
  const look = (p: SessionPlace): Place => ({ ...unread(p), checks: FAILED, status: 'ok' })
  const found = of(new Map([['a', entry({ places, topics: [topic({ state: 'awaiting' })] })], ['b', entry({ places, question: { text: 'Go on?', at: 99 } })]]), look)
  assert.deepEqual(found.map(a => a.kind), ['question', 'checks', 'topic'])
  assert.equal(new Set(found.map(a => a.id)).size, 3)
})

test('two clones of one repository wait for one fix, whatever their remotes', () => {
  const clone = (path: string, remote: string) => entry({ places: [place({ path, remote })] })
  const look = (p: SessionPlace): Place => ({ ...unread(p), repo: 'acme/shop', checks: FAILED, status: 'ok' })
  const found = of(new Map([['a', clone('/w/a', 'git@github-work:acme/shop.git')], ['b', clone('/w/b', 'https://github.com/acme/shop')]]), look)
  assert.deepEqual(found.map(a => a.kind), ['checks'])
  assert.deepEqual(found.map(a => [a.sessionId, a.sharedWith]), [['a', ['b']]])
})

test('each request for approval waits on its own, after the questions', () => {
  const request = { id: 3, action: 'Merge it', target: 'acme/shop#4', reason: 'loss' as const, ifRefused: 'It stays open.', links: [], state: 'pending' as const, updatedAt: 20 }
  const found = of(new Map([['a', entry({ approvals: [request, { ...request, id: 4, action: 'Send it' }], question: { text: 'Go on?', at: 99 } })]]))
  assert.deepEqual(found.map(a => [a.kind, a.title, a.approval?.id]), [['question', 'Go on?', undefined], ['approval', 'Merge it', 3], ['approval', 'Send it', 4]])
})
