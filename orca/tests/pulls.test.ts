import { assert, test } from 'orca/testing'

import type { SessionPlace } from '../src/api'
import type { Place, PlacePr } from '../src/model'
import { keptFrom, ownBranches, pullsOf, unfoundOf, withPulls, withoutPlace, workedOn } from '../src/pulls'
import type { KeptPull } from '../src/pulls'
import { place, pr, unread } from './worker-fixtures'

const DAY = 24 * 3_600_000
/** A forge that knows these pull requests, by branch. */
const forge = (prs: Record<string, PlacePr>) => (p: SessionPlace): Place => ({ ...unread(p), forge: 'github', repo: `acme/${p.name}`, pr: prs[p.branch ?? ''] ?? null, status: 'ok' })
const kept = (branch: string, over: Partial<KeptPull> = {}): KeptPull => ({ path: '/w/shop', name: 'shop', remote: 'https://github.com/acme/shop.git', branch, isOver: false, ...over })
const branches = (list: ReturnType<typeof workedOn>) => list.map(w => w.place.branch)

test('the branches of a session are those it committed on or changed, not one it only checked out', () => {
  assert.deepEqual(ownBranches(place({ branch: 'theirs', branches: [] })), [])
  assert.deepEqual(ownBranches(place({ branch: 'fix', branches: ['fix', 'pay'] })), ['fix', 'pay'])
  assert.deepEqual(ownBranches(place({ branch: 'fix', branches: ['pay'], modified: 1 })), ['fix', 'pay'])
  // A file git does not track was there before the checkout.
  assert.deepEqual(ownBranches(place({ branch: 'theirs', branches: [], untracked: 1 })), [])
  // Changes that another left there, and a git that did not answer.
  assert.deepEqual(ownBranches(place({ branch: 'fix', branches: [], modified: 1, isWritten: false })), [])
  assert.deepEqual(ownBranches(place({ branch: 'fix', branches: [], staged: null, modified: null, untracked: null })), [])
  // An older session does not tell what it committed on.
  assert.deepEqual([ownBranches(place({ branch: 'fix' })), ownBranches(place({ branch: 'fix', isWritten: false }))], [['fix'], []])
})

test('a session has every pull request it worked on, those of a worktree that is gone among them, and the one it stands on', () => {
  const places = [place({ branch: 'read', branches: ['pay', 'fix'] }), place({ path: '/w/api', name: 'api', remote: 'https://github.com/acme/api.git', branch: 'theirs', branches: [], isCurrent: false })]
  const worked = workedOn(places, [kept('gone', { path: '/w/gone' }), kept('pay')])
  assert.deepEqual(branches(worked), ['read', 'pay', 'fix', 'gone'])
  const prs = { read: pr({ number: 1 }), pay: pr({ number: 2, state: 'merged', closedAt: 5 }), fix: pr({ number: 3, state: 'merged', closedAt: 9 }), gone: pr({ number: 4 }), theirs: pr({ number: 5 }) }
  const found = pullsOf(worked, forge(prs), p => p.branch === 'read')
  assert.deepEqual(found.map(p => [p.key, p.pr.number, p.hasWorkspace]), [['acme/shop@read', 1, true], ['acme/shop@gone', 4, false], ['acme/shop@fix', 3, false], ['acme/shop@pay', 2, false]])
})

test('two clones on one branch have one pull request, with a workspace when either has one', () => {
  const clones = [place({ path: '/w/a', remote: 'git@github-work:acme/shop.git' }), place({ path: '/w/b', isCurrent: false })]
  assert.deepEqual(pullsOf(workedOn(clones), forge({ feature: pr() }), p => p.path === '/w/b').map(p => p.hasWorkspace), [true])
})

test('a branch is followed where it is checked out, not where the session left it', () => {
  const places = [place({ path: '/w/a', branch: 'main', branches: ['fix'] }), place({ path: '/w/b', branch: 'fix', branches: [], isCurrent: false })]
  const fix = workedOn([...places, place({ path: '/w/c', branch: 'fix', branches: [], isCurrent: false, isWritten: false })], [kept('fix', { isOver: true })]).find(w => w.place.branch === 'fix')
  assert.deepEqual([fix?.place.path, fix?.isOwn, !!fix?.place.isOver], ['/w/b', true, false])
})

test('says why no pull request was found, what the person can settle first', () => {
  const worked = workedOn([place({ branch: 'a', branches: ['a', 'b'] })], [kept('c')])
  const read = (by: Record<string, Place['status']>) => (p: SessionPlace): Place => ({ ...unread(p), forge: 'azure', status: by[p.branch ?? ''] ?? 'ok' })
  assert.deepEqual(unfoundOf(worked, read({ a: 'reading', c: 'not_found' })), { forge: 'azure', status: 'not_found' })
  assert.deepEqual([unfoundOf(worked, read({ c: 'reading' }))?.status, unfoundOf(worked, read({}))], ['reading', null])
})

test('one merged that is no longer checked out is read less often', () => {
  const worked = workedOn([place({ branch: 'next', branches: ['next', 'done'] })], [kept('done', { isOver: true }), kept('gone', { isOver: true }), kept('next', { isOver: true })])
  assert.deepEqual(worked.map(w => [w.place.branch, !!w.place.isOver]), [['next', false], ['done', true], ['gone', true]])
})

test('what a session worked on is kept once its pull request is found, not what it only stands on', () => {
  const worked = workedOn([place({ branch: 'read', branches: ['pay', 'draft'] })])
  const read = forge({ read: pr(), pay: pr({ state: 'merged' }) })
  const first = withPulls({}, 'a', worked, read, 10)
  assert.deepEqual(first, { a: { at: 10, pulls: [kept('pay', { isOver: true })] } })
  // Nothing new, or a forge that does not answer: the same value, not written again.
  assert.equal(withPulls(first, 'a', worked, read, 20), first)
  assert.equal(withPulls(first, 'a', worked, unread, 20), first)
  assert.equal(withPulls(first, 'a', worked, read, 10 + 2 * DAY).a?.at, 10 + 2 * DAY)
})

test('a place the person stopped following takes what was kept of it', () => {
  const both = { a: { at: 1, pulls: [kept('pay'), kept('fix', { path: '/w/api' })] } }
  assert.deepEqual(withoutPlace(both, 'a', '/w/shop').a!.pulls.map(p => p.branch), ['fix'])
  assert.equal(withoutPlace(both, 'a', '/w/none'), both)
})

test('what was kept is read back without what does not read, nor the sessions gone for a month', () => {
  const now = 100 * DAY
  assert.deepEqual(keptFrom({ a: { at: now - DAY, pulls: [kept('pay'), { branch: 1 }] }, old: { at: now - 40 * DAY, pulls: [kept('pay')] }, bad: 3 }, now), { a: { at: now - DAY, pulls: [kept('pay')] } })
  assert.deepEqual([keptFrom(null, now), keptFrom('x', now)], [{}, {}])
})
