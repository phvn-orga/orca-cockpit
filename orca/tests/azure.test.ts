import { mock } from 'node:test'
import { assert, test } from 'orca/testing'

import { azureRepoOf, createAzure, errorOf, tokenOf } from '../src/sources/azure'
import type { Reading } from '../src/sources/checks'
import { HEAD, PULL, PULL_BUILD, PUSH_BUILD, REF, REPOSITORY } from './azure-answers'

const START = Date.parse('2026-01-05T10:00:00Z')
const HOUR = 3_600_000
const UNREAD: Reading = { pr: null, checks: null, status: 'reading' }
const OTHER = '0a1b2c3d4e5f60718293a4b5c6d7e8f901234567'
const target = { org: 'acme', project: 'Online Shop', name: 'web site', branch: 'feature/pay' }

const ran = (over: Partial<Parameters<typeof tokenOf>[0]>) => ({ code: 1, stdout: '', stderr: '', isMissing: false, ...over })
const granted = (token: string, endsAt: number) => ran({ code: 0, stdout: JSON.stringify({ accessToken: token, expiresOn: '2026-01-05 12:00:00.000000', expires_on: endsAt / 1000, subscription: 's', tenant: 't', tokenType: 'Bearer' }) })

type Answers = { pulls?: unknown[]; refs?: unknown[]; pullBuilds?: unknown[]; branchBuilds?: unknown[] }

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8; api-version=7.1', ...headers } })
/** What a caller it does not accept gets: the way to the sign-in page. */
const signIn = () => new Response('<html><head><title>Object moved</title></head></html>', { status: 302, headers: { 'content-type': 'text/html; charset=utf-8' } })

/** Azure DevOps holding `answers`, unless `refuse` answers first, for an `az` that gives `tokens` one after the other. */
const world = (answers: Answers = {}) => {
  const w = {
    answers,
    asked: [] as { url: URL; authorization: string }[],
    azCalls: [] as string[][],
    az: () => granted(`token-${w.azCalls.length}`, Date.now() + HOUR),
    refuse: null as ((url: URL, authorization: string) => Response | null) | null,
    ...({} as ReturnType<typeof createAzure>),
  }
  Object.assign(w, createAzure({
    run: async (command, args) => (w.azCalls.push([command, ...args]), w.az()),
    fetcher: async (input, init) => {
      const url = new URL(String(input))
      const authorization = new Headers(init?.headers).get('authorization') ?? ''
      w.asked.push({ url, authorization })
      const refused = w.refuse?.(url, authorization)
      if (refused) return refused
      const { pulls: every = [], refs = [], pullBuilds = [], branchBuilds = [] } = w.answers
      const status = url.searchParams.get('searchCriteria.status')
      const pulls = (every as any[]).filter(p => status === 'all' || p.status === status).slice(0, Number(url.searchParams.get('$top')))
      const value = url.pathname.endsWith('/pullrequests') ? pulls : url.pathname.endsWith('/refs') ? refs : url.searchParams.get('branchName')?.startsWith('refs/pull/') ? pullBuilds : branchBuilds
      return json({ value, count: value.length })
    },
  }))
  return w
}
const read = (answers: Answers) => world(answers).read(target, UNREAD)

test('finds the repository of an Azure DevOps remote only', () => {
  const repo = { org: 'acme', project: 'Online Shop', name: 'web' }
  for (const url of ['https://dev.azure.com/acme/Online%20Shop/_git/web', 'https://acme@dev.azure.com/acme/Online%20Shop/_git/web/', 'git@ssh.dev.azure.com:v3/acme/Online%20Shop/web', 'ssh://git@ssh.dev.azure.com:22/v3/acme/Online%20Shop/web', 'https://acme.visualstudio.com/Online%20Shop/_git/web', 'https://acme.visualstudio.com/DefaultCollection/Online%20Shop/_git/web', 'acme@vs-ssh.visualstudio.com:v3/acme/Online%20Shop/web']) assert.deepEqual(azureRepoOf(url), repo, url)
  for (const url of ['https://dev.azure.com/acme/_git/web', 'https://acme.visualstudio.com/_git/web', 'https://acme.visualstudio.com/DefaultCollection/_git/web']) assert.deepEqual(azureRepoOf(url), { org: 'acme', project: 'web', name: 'web' }, url)
  for (const url of ['git@github.com:acme/web.git', 'https://dev.azure.com/acme/web', 'https://example.com/dev.azure.com/acme/web/_git/web', 'https://azure.example.com/acme/Shop/_git/web', 'work:v3/acme/Shop/web', '/srv/_git/web']) assert.equal(azureRepoOf(url), null, url)
})

test('reads the token az gave, or why it gave none', () => {
  assert.deepEqual(tokenOf(granted('abc', START + HOUR), START), { token: 'abc', endsAt: START + HOUR })
  assert.equal(tokenOf(ran({ code: null, isMissing: true }), START), 'missing')
  assert.equal(tokenOf(ran({ stderr: "ERROR: Please run 'az login' to setup account.\n" }), START), 'signed_out')
  assert.equal(tokenOf(ran({ stderr: 'ERROR: AADSTS700082: The refresh token has expired due to inactivity.\nTo re-authenticate, please run:\naz login\n' }), START), 'signed_out')
  assert.equal(tokenOf(ran({ code: null, stderr: 'Command failed' }), START), 'unreachable')
  assert.equal(tokenOf(ran({ code: 0, stdout: 'not JSON' }), START), 'unreachable')
})

test('shows the open pull request of a branch and the builds that test it', async () => {
  const later = Array.from({ length: 5 }, (_, i) => ({ ...PULL, pullRequestId: 20 - i, status: 'abandoned' }))
  const w = world({ pulls: [...later, { ...PULL, status: 'active', isDraft: true }], refs: [REF], pullBuilds: [PULL_BUILD], branchBuilds: [PUSH_BUILD] })
  assert.deepEqual(await w.read(target, UNREAD), {
    pr: { number: 7, title: 'Pay in three parts', state: 'open', isDraft: true, base: 'release/next', url: 'https://dev.azure.com/acme/Online%20Shop/_git/web%20site/pullrequest/7', head: HEAD, openedAt: Date.parse(PULL.creationDate), updatedAt: null, closedAt: Date.parse(PULL.closedDate) },
    checks: {
      state: 'passed',
      startedAt: Date.parse('2026-01-05T10:26:40.046Z'),
      finishedAt: Date.parse('2026-01-05T10:30:04.760Z'),
      url: PULL_BUILD._links.web.href,
      jobs: [{ name: 'Shop-PR validation', state: 'passed', startedAt: Date.parse('2026-01-05T10:26:40.046Z'), finishedAt: Date.parse('2026-01-05T10:30:04.760Z') }],
      moreJobs: 0,
    },
    status: 'ok',
  })
  assert.equal(w.asked[0]?.url.pathname, '/acme/Online%20Shop/_apis/git/repositories/web%20site/pullrequests')
  assert.equal(w.asked[0]?.url.searchParams.get('searchCriteria.sourceRefName'), 'refs/heads/feature/pay')
  assert.equal(w.asked[2]?.url.searchParams.get('branchName'), 'refs/pull/7/merge')
})

test('leaves out the builds of an earlier commit', async () => {
  const stale = { ...PULL_BUILD, parameters: PULL_BUILD.parameters.replace(HEAD, OTHER) }
  assert.equal((await read({ pulls: [{ ...PULL, status: 'active' }], refs: [REF], pullBuilds: [stale] })).checks, null)
})

test('shows what the push started when no build tests the pull request, or there is none', async () => {
  const w = world({ refs: [{ ...REF, name: 'refs/heads/feature/pay-later', objectId: OTHER }, REF], branchBuilds: [PUSH_BUILD, { ...PUSH_BUILD, sourceVersion: OTHER }] })
  const alone = await w.read(target, UNREAD)
  assert.equal(alone.pr, null)
  assert.deepEqual(alone.checks?.jobs.map(j => j.name), ['Shop-CI'])
  // The project's other repositories may have a branch of that name.
  assert.equal(w.asked.at(-1)?.url.searchParams.get('repositoryId'), REPOSITORY)
  const untested = await read({ pulls: [{ ...PULL, status: 'active' }], refs: [REF], branchBuilds: [PUSH_BUILD] })
  assert.deepEqual([untested.pr?.number, untested.checks?.jobs[0]?.name], [7, 'Shop-CI'])
})

test('a completed pull request outlives its branch, and tells when the branch moved on', async () => {
  const deleted = await read({ pulls: [PULL], pullBuilds: [PULL_BUILD] })
  assert.deepEqual([deleted.pr?.state, deleted.pr?.hasMoved, deleted.checks?.state], ['merged', undefined, 'passed'])
  assert.equal((await read({ pulls: [PULL], refs: [REF] })).pr?.hasMoved, undefined)
  const moved = await read({ pulls: [PULL], refs: [{ ...REF, objectId: OTHER }], pullBuilds: [PULL_BUILD] })
  assert.deepEqual([moved.pr?.hasMoved, moved.checks], [true, null])
})

test("a branch never shows a fork's pull request, and one not pushed shows none", async () => {
  assert.deepEqual(await read({ pulls: [{ ...PULL, status: 'active', forkSource: { name: 'refs/heads/feature/pay' } }] }), { pr: null, checks: null, status: 'ok' })
  assert.deepEqual(await read({}), { pr: null, checks: null, status: 'ok' })
})

test('reads the state of each build', async () => {
  const stateOf = async (over: Record<string, unknown>) => (await read({ refs: [REF], branchBuilds: [{ ...PUSH_BUILD, ...over }] })).checks?.jobs[0]?.state
  for (const [status, result, state] of [
    ['notStarted', undefined, 'pending'],
    ['postponed', undefined, 'pending'],
    ['inProgress', undefined, 'running'],
    ['cancelling', undefined, 'running'],
    ['completed', 'succeeded', 'passed'],
    ['completed', 'partiallySucceeded', 'passed'],
    ['completed', 'failed', 'failed'],
    ['completed', 'canceled', 'failed'],
    ['completed', 'none', 'skipped'],
  ] as const) assert.equal(await stateOf({ status, result }), state, `${status} ${result}`)
})

test('one token serves every branch until it nears its end', async () => {
  mock.timers.enable({ apis: ['Date'], now: START })
  try {
    const w = world({ refs: [REF] })
    await Promise.all([w.read(target, UNREAD), w.read({ ...target, name: 'api' }, UNREAD)])
    mock.timers.tick(HOUR - 5 * 60_000 - 1)
    await w.read(target, UNREAD)
    assert.equal(w.azCalls.length, 1)
    assert.deepEqual(w.azCalls[0], [process.platform === 'win32' ? 'az.cmd' : 'az', 'account', 'get-access-token', '--resource', '499b84ac-1321-427f-aa17-267ca6975798', '--output', 'json'])
    mock.timers.tick(1)
    await w.read(target, UNREAD)
    assert.equal(w.azCalls.length, 2)
    assert.equal(w.asked.at(-1)?.authorization, 'Bearer token-2')
  } finally {
    mock.timers.reset()
  }
})

test('says why az gives no token, keeps what was read, and asks nothing of Azure DevOps', async () => {
  const before: Reading = { ...(await read({ pulls: [PULL] })), status: 'ok' }
  const w = world()
  w.az = () => ran({ code: null, isMissing: true })
  assert.deepEqual(await w.read(target, before), { ...before, status: 'missing' })
  w.az = () => ran({ stderr: "ERROR: Please run 'az login' to setup account.\n" })
  assert.equal((await w.read(target, before)).status, 'signed_out')
  assert.equal(w.asked.length, 0)
  // Signed in since.
  w.az = () => granted('token', Date.now() + HOUR)
  assert.equal((await w.read(target, before)).status, 'ok')
})

test('asks for another token once when Azure DevOps refuses it', async () => {
  const w = world({ refs: [REF] })
  w.refuse = (_url, authorization) => (authorization === 'Bearer token-1' ? signIn() : null)
  assert.equal((await w.read(target, UNREAD)).status, 'ok')
  assert.equal(w.azCalls.length, 2)
  w.refuse = signIn
  assert.deepEqual(await w.read(target, { ...UNREAD, status: 'ok' }), { pr: null, checks: null, status: 'not_found' })
})

test('tells a repository the account does not see from an answer that did not come', async () => {
  const before: Reading = { ...(await read({ pulls: [PULL] })), status: 'ok' }
  const w = world()
  w.refuse = () => json({ message: 'TF401019: The Git repository with name or identifier web site does not exist or you do not have permissions for the operation you are attempting.' }, 404)
  assert.deepEqual(await w.read(target, before), { pr: null, checks: null, status: 'not_found' })
  w.refuse = () => json({}, 503)
  assert.deepEqual(await w.read(target, before), { ...before, status: 'unreachable' })
  w.refuse = () => {
    throw new TypeError('fetch failed')
  }
  assert.deepEqual(await w.read(target, before), { ...before, status: 'unreachable' })
})

test('keeps the pull request when its builds cannot be read', async () => {
  const w = world({ pulls: [{ ...PULL, status: 'active' }], refs: [REF], pullBuilds: [PULL_BUILD] })
  const before = await w.read(target, UNREAD)
  // The account sees the repository, not its pipelines.
  w.refuse = url => (url.pathname.includes('/_apis/build/') ? json({}, 403) : null)
  assert.deepEqual(await w.read(target, before), { ...before, checks: null })
  w.refuse = url => (url.pathname.includes('/_apis/build/') ? json({}, 503) : null)
  assert.deepEqual(await w.read(target, { ...before, pr: null }), { ...before, status: 'unreachable' })
})

test('says until when Azure DevOps asks to wait, whether it answered or refused', async () => {
  mock.timers.enable({ apis: ['Date'], now: START })
  try {
    const w = world({ refs: [REF] })
    // Slowed down: the answer comes, with how long to wait before the next one.
    w.refuse = url => (url.pathname.endsWith('/refs') ? json({ value: [REF] }, 200, { 'retry-after': '30' }) : null)
    assert.equal((await w.read(target, UNREAD)).status, 'ok')
    assert.equal(w.pausedUntil(), START + 30_000)
    w.refuse = () => json({}, 429, { 'retry-after': '90' })
    assert.equal((await w.read(target, UNREAD)).status, 'rate_limited')
    assert.equal(w.pausedUntil(), START + 90_000)
  } finally {
    mock.timers.reset()
  }
})

// ---- A pull request, opened ----

/** Azure DevOps answering each address by the end of its path. */
const opened = (answers: Record<string, unknown>) => {
  const w = world()
  w.refuse = url => {
    const found = Object.entries(answers).find(([end]) => url.pathname.endsWith(end))
    if (!found) return json({ message: 'none' }, 404)
    return typeof found[1] === 'string' ? new Response(found[1], { headers: { 'content-type': 'text/plain; charset=utf-8; api-version=7.1' } }) : json(found[1])
  }
  return w
}
const repo = { org: 'acme', project: 'Online Shop', name: 'web site' }
const issue = (message: string, data: Record<string, string> = {}, type = 'error') => ({ type, category: 'General', message, data: { type, ...data } })
const TIMELINE = {
  records: [
    { type: 'Stage', name: 'Build', result: 'failed', log: null },
    { type: 'Job', name: 'Linux', result: 'failed', log: { id: 9 } },
    { type: 'Task', name: 'Publish', result: 'failed', startTime: '2026-01-05T10:05:00Z', log: { id: 5 }, issues: [issue("Bash exited with code '1'.")] },
    { type: 'Task', name: 'Compile', result: 'failed', startTime: '2026-01-05T10:06:00Z', log: { id: 6 }, issues: [
      issue('src\\Cart\\Price.cs(12,3): error CS1002: ; expected', { sourcepath: 'src\\Cart\\Price.cs', linenumber: '12', columnnumber: '3' }),
      issue('src\\Cart\\Price.cs(12,3): error CS1002: ; expected', { sourcepath: 'src\\Cart\\Price.cs', linenumber: '12', columnnumber: '3' }),
      issue('Old API', {}, 'warning'),
    ] },
    { type: 'Task', name: 'Restore', result: 'succeeded', log: { id: 4 } },
  ],
}

test('reads what a pull request holds, without line counts, and the errors of its failed builds', async () => {
  const BASE = 'ba5e'
  const change = (path: string, changeType: string, more = {}) => ({ item: { path, gitObjectType: 'blob', ...more }, changeType })
  const w = opened({
    '/pullrequests/7': { ...PULL, description: 'Splits the total.', lastMergeTargetCommit: { commitId: BASE } },
    '/pullrequests/7/commits': { value: [{ commitId: HEAD, comment: 'Two\n\nWhy.', committer: { date: '2026-01-05T10:00:00Z' } }] },
    '/diffs/commits': { changes: [change('/src', 'edit', { isFolder: true, gitObjectType: 'tree' }), change('/src/a.cs', 'add'), change('/b.cs', 'edit, rename'), change('/old.cs', 'delete, sourceRename'), change('/c.cs', 'delete')] },
    '/builds/1890/timeline': TIMELINE,
  })
  const read = await w.pull(repo, 7, ['1890', '404'])
  assert.ok(typeof read !== 'string')
  assert.deepEqual([read.description, read.added, read.removed, read.fileCount], ['Splits the total.', null, null, 3])
  assert.deepEqual(read.files.map(f => [f.path, f.change, f.added]), [['src/a.cs', 'added', null], ['b.cs', 'renamed', null], ['c.cs', 'deleted', null]])
  assert.deepEqual(read.commits.map(c => [c.title, c.body, c.at]), [['Two', 'Why.', START]])
  // A build the account may not see leaves its errors out, not the rest.
  assert.deepEqual(read.errors, { 1890: [{ message: 'CS1002: ; expected', path: 'src/Cart/Price.cs', line: 12, url: `https://dev.azure.com/acme/Online%20Shop/_git/web%20site?path=%2Fsrc%2FCart%2FPrice.cs&version=GC${HEAD}&line=12` }], 404: [] })
  const diff = w.asked.find(a => a.url.pathname.endsWith('/diffs/commits'))!.url.searchParams
  assert.deepEqual([diff.get('baseVersion'), diff.get('targetVersion'), diff.get('diffCommonCommit')], [BASE, HEAD, 'true'])
  assert.equal(await opened({}).pull(repo, 7, []), 'not_found')
})

test('names a file as the repository has it, wherever the agent put it', () => {
  const path = (sourcepath: string) => errorOf(issue('Bad', { sourcepath })).path
  assert.deepEqual(['D:\\a\\1\\s\\src\\a.cs', '/home/vsts/work/1/s/src/a.cs', 'src/a.cs'].map(path), ['src/a.cs', 'src/a.cs', 'src/a.cs'])
  assert.deepEqual(errorOf(issue('Bad')), { message: 'Bad', path: null, line: null })
})

test('gives the log of the task that reports an error, else of the first that failed', async () => {
  const logs = { '/logs/5': 'publish', '/logs/6': 'compile', '/logs/9': 'job' }
  assert.deepEqual(await opened({ ...logs, '/timeline': TIMELINE }).log(repo, '1890'), { text: 'compile', step: 'Compile' })
  const without = (types: string[]) => ({ records: TIMELINE.records.filter(r => !types.includes(r.type)).map(({ issues, ...r }) => r) })
  assert.deepEqual(await opened({ ...logs, '/timeline': without([]) }).log(repo, '1890'), { text: 'publish', step: 'Publish' })
  assert.deepEqual(await opened({ ...logs, '/timeline': without(['Task']) }).log(repo, '1890'), { text: 'job', step: 'Linux' })
  assert.equal(await opened({}).log(repo, '1890'), null)
})
