import { mock } from 'node:test'
import { assert, test } from 'orca/testing'

import type { Work } from '../src/model'
import type { Answer } from '../src/sources/github'
import { WORK_MS, createWork, issueOf, workOf } from '../src/sources/work'

const reference = (over: Record<string, unknown>) => ({ provider: 'github', type: 'issue', number: 3, url: 'https://github.com/acme/roadmap/issues/3', selected: false, ...over })
const listed = (references: unknown[]) => ({ stdout: JSON.stringify({ ok: true, result: { worktree: {}, references } }) })
const issue = (number: number, over: Record<string, unknown> = {}) => ({
  title: `Part ${number}`,
  number,
  url: `https://github.com/acme/site/issues/${number}`,
  state: 'OPEN',
  repository: { nameWithOwner: 'acme/site' },
  closedByPullRequestsReferences: { nodes: [] },
  projectItems: { nodes: [] },
  ...over,
})
const card = (name: string | null) => ({ projectItems: { nodes: [{ fieldValueByName: null }, { fieldValueByName: name === null ? null : { name } }] } })
const answer = (epic: unknown, over: Partial<Answer> = {}): Answer => ({ status: 'ok', data: { repository: { issue: epic } }, errors: [], isScopeMissing: false, ...over })

test('finds the issue Orca linked to the workspace', () => {
  assert.deepEqual(issueOf(listed([reference({})])), { owner: 'acme', name: 'roadmap', number: 3 })
  const other = reference({ number: 8, url: 'https://github.com/acme/site/issues/8', selected: true })
  assert.equal(issueOf(listed([reference({ type: 'pr' }), reference({}), other]))?.number, 8)
  assert.equal(issueOf(listed([])), null)
  assert.equal(issueOf(listed([reference({ provider: 'gitlab', url: 'https://gitlab.com/acme/roadmap/-/issues/3' })])), null)
  // A workspace Orca no longer has holds nothing; an Orca that does not answer says nothing.
  assert.equal(issueOf({ stdout: '{"ok":false,"error":{"code":"selector_not_found"}}' }), null)
  assert.equal(issueOf({ stdout: '{"ok":false,"error":{"code":"runtime_unavailable"}}' }), undefined)
  assert.equal(issueOf({ stdout: '' }), undefined)
})

test('gives each sub-issue its repository and where it stands', () => {
  const epic = issue(3, {
    ...card('Todo'),
    subIssues: {
      nodes: [
        issue(1, { state: 'CLOSED', ...card('In Progress') }),
        issue(2, card('In progress')),
        issue(4, { closedByPullRequestsReferences: { nodes: [{ state: 'OPEN' }] } }),
        issue(5, card(null)),
        null,
      ],
    },
  })
  const work = workOf(answer(epic))
  assert.equal(work?.state, 'todo')
  assert.deepEqual(work?.children.map(c => [c.number, c.state]), [[1, 'done'], [2, 'progress'], [4, 'progress'], [5, 'todo']])
  assert.deepEqual(work?.children[0], { title: 'Part 1', repo: 'acme/site', number: 1, url: 'https://github.com/acme/site/issues/1', state: 'done' })
  assert.deepEqual(workOf(answer(issue(3, { subIssues: { nodes: [] } })))?.children, [])
})

test('tells an issue that is not there from a reading that failed', () => {
  assert.equal(workOf(answer(null, { errors: [{ type: 'NOT_FOUND', path: ['repository', 'issue'] }] })), null)
  assert.equal(workOf(answer(null)), undefined)
  assert.equal(workOf({ status: 'unreachable', data: null, errors: [], isScopeMissing: false }), undefined)
})

const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}

test('follows the focused workspace, and shows one seen before at once', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const told: (number | null)[] = []
  let reply = (number: number): Answer => answer(issue(number, { subIssues: { nodes: [] } }))
  const links: Record<string, unknown[]> = { one: [reference({})], two: [reference({ url: 'https://github.com/acme/site/issues/8' })], none: [] }
  const work = createWork(
    (w: Work | null) => void told.push(w?.number ?? null),
    async (_query, variables) => reply(Number(variables.number)),
    async id => listed(links[id] ?? []),
  )
  try {
    work.follow('one')
    await settle()
    assert.deepEqual(told, [3])
    // The same reading again, then a failed one, tell nothing.
    mock.timers.tick(WORK_MS)
    await settle()
    reply = () => ({ status: 'unreachable', data: null, errors: [], isScopeMissing: false })
    mock.timers.tick(WORK_MS)
    await settle()
    assert.deepEqual(told, [3])
    reply = number => answer(issue(number))
    work.follow('two')
    assert.deepEqual(told, [3, null])
    await settle()
    work.follow('one')
    assert.deepEqual(told, [3, null, 8, 3])
    work.follow('none')
    await settle()
    assert.deepEqual(told, [3, null, 8, 3, null])
  } finally {
    work.stop()
    mock.timers.reset()
  }
})

test('does without the cards when the account may not read projects', async () => {
  const queries: string[] = []
  const told: (Work | null)[] = []
  const work = createWork(
    w => void told.push(w),
    async query => {
      queries.push(query)
      return query.includes('projectItems') ? { status: 'unreachable', data: null, errors: [], isScopeMissing: true } : answer(issue(3))
    },
    async () => listed([reference({})]),
  )
  work.follow('one')
  await settle()
  work.stop()
  assert.equal(queries.length, 2)
  assert.equal(told[0]?.state, 'todo')
})
