import { mock } from 'node:test'
import { assert, test } from 'orca/testing'

import type { SessionPlace } from '../src/api'
import { BATCH, REFUSED_MS, RUNNING_MS, SETTLED_MS, checksOf, createForge, readingOf, requestFor } from '../src/sources/forge'
import { JOBS_KEPT } from '../src/sources/checks'
import type { Reading } from '../src/sources/checks'
import type { Answer } from '../src/sources/github'

const START = '2026-01-05T10:00:00Z'
const END = '2026-01-05T10:04:00Z'
const at = Date.parse

let ids = 0
const check = (name: string, conclusion: string | null, over: Record<string, unknown> = {}, workflow = 'CI') => ({
  __typename: 'CheckRun',
  databaseId: ++ids,
  name,
  status: conclusion === null ? 'IN_PROGRESS' : 'COMPLETED',
  conclusion,
  startedAt: START,
  completedAt: conclusion === null ? null : END,
  detailsUrl: `https://github.com/acme/site/runs/${name}`,
  checkSuite: { workflowRun: { url: `https://github.com/acme/site/actions/${workflow}`, event: 'push', workflow: { name: workflow } } },
  ...over,
})
const rollup = (nodes: unknown[], state = 'SUCCESS', totalCount = nodes.length) => ({ state, contexts: { totalCount, nodes } })
const pull = (number: number, state: string, over: Record<string, unknown> = {}, checks: unknown = null) => ({
  number,
  title: `Pull ${number}`,
  state,
  isDraft: false,
  baseRefName: 'main',
  headRefOid: 'c0',
  createdAt: START,
  updatedAt: END,
  url: `https://github.com/acme/site/pull/${number}`,
  isCrossRepository: false,
  commits: { nodes: [{ commit: { statusCheckRollup: checks } }] },
  ...over,
})
const answer = (data: Record<string, unknown>, errors: Answer['errors'] = []): Answer => ({ status: 'ok', data, errors, isScopeMissing: false })
const refused = (status: Answer['status']): Answer => ({ status, data: null, errors: [], isScopeMissing: false })
const UNREAD = { pr: null, checks: null, status: 'reading' as const }
const branch = { owner: 'acme', name: 'site', branch: 'feature' }

const place = (over: Partial<SessionPlace> = {}): SessionPlace => ({
  path: '/work/site',
  name: 'site',
  branch: 'feature',
  remote: 'git@github.com:acme/site.git',
  isCurrent: true,
  isWritten: true,
  staged: 0,
  modified: 0,
  untracked: 0,
  ...over,
})

test('reads the checks of a commit as one rollup with its jobs', () => {
  assert.deepEqual(checksOf(rollup([check('build', 'SUCCESS'), check('lint', 'SKIPPED')])), {
    state: 'passed',
    startedAt: at(START),
    finishedAt: at(END),
    url: 'https://github.com/acme/site/actions/CI',
    jobs: [
      { name: 'build', state: 'passed', startedAt: at(START), finishedAt: at(END) },
      { name: 'lint', state: 'skipped', startedAt: at(START), finishedAt: at(END) },
    ],
    moreJobs: 0,
  })
  assert.equal(checksOf(null), null)
  assert.equal(checksOf(rollup([])), null)
})

test('a failure shows at once, and the end only when every job is over', () => {
  const still = checksOf(rollup([check('build', null), check('test', 'FAILURE', {}, 'Tests')]))
  assert.equal(still?.state, 'failed')
  assert.equal(still?.finishedAt, null)
  assert.equal(still?.url, 'https://github.com/acme/site/actions/Tests')
  // Two workflows: each job says which it is of.
  assert.deepEqual(still?.jobs.map(j => j.name), ['CI / build', 'Tests / test'])
  assert.equal(checksOf(rollup([check('build', 'CANCELLED')]))?.state, 'failed')
})

test('a queue is pending until a job of it starts', () => {
  const queued = { status: 'QUEUED', startedAt: null }
  assert.equal(checksOf(rollup([check('build', null, queued)]))?.state, 'pending')
  assert.equal(checksOf(rollup([check('build', 'SUCCESS'), check('deploy', null, queued)]))?.state, 'running')
  assert.equal(checksOf(rollup([check('approve', 'ACTION_REQUIRED')]))?.state, 'pending')
})

test('a commit status counts as a job', () => {
  const status = (state: string) => ({ __typename: 'StatusContext', context: 'preview', state, targetUrl: 'https://example.com/1', createdAt: END })
  assert.deepEqual(checksOf(rollup([status('ERROR')])), {
    state: 'failed',
    startedAt: null,
    finishedAt: at(END),
    url: 'https://example.com/1',
    jobs: [{ name: 'preview', state: 'failed', startedAt: null, finishedAt: at(END), url: 'https://example.com/1' }],
    moreJobs: 0,
  })
  assert.equal(checksOf(rollup([status('PENDING')]))?.state, 'pending')
})

test('a workflow run again on the same commit replaces its former jobs, whatever their order', () => {
  const former = check('build', 'FAILURE')
  const again = check('build', 'SUCCESS')
  assert.equal(checksOf(rollup([again, former]))?.state, 'passed')
  assert.equal(checksOf(rollup([former, again]))?.jobs.length, 1)
})

test('keeps the jobs that matter of a long list, and counts the others', () => {
  const nodes = [...Array.from({ length: 30 }, (_, i) => check(`job ${i}`, 'SUCCESS')), check('last', 'FAILURE')]
  const long = checksOf(rollup(nodes))
  assert.equal(long?.jobs.length, JOBS_KEPT)
  assert.equal(long?.jobs.at(-1)?.name, 'last')
  assert.equal(long?.moreJobs, nodes.length - JOBS_KEPT)
  // Past one page, GitHub's own verdict stands for the jobs not read.
  const cut = checksOf(rollup([check('build', 'SUCCESS')], 'FAILURE', 130))
  assert.equal(cut?.state, 'failed')
  assert.equal(cut?.moreJobs, 129)
})

test("a branch shows its open pull request, else its last one, never a fork's", () => {
  const read = (nodes: unknown[], ref: unknown = null) => readingOf(answer({ t0: { pullRequests: { nodes }, ref } }), branch, 0, UNREAD)
  assert.equal(read([pull(9, 'CLOSED'), pull(7, 'OPEN')]).pr?.number, 7)
  assert.deepEqual(read([pull(9, 'MERGED', { isDraft: true }), pull(7, 'CLOSED')]).pr, { number: 9, title: 'Pull 9', state: 'merged', isDraft: true, base: 'main', url: 'https://github.com/acme/site/pull/9', head: 'c0', openedAt: at(START), updatedAt: at(END), closedAt: null })
  assert.deepEqual(read([pull(9, 'OPEN', { isCrossRepository: true })]), { pr: null, checks: null, status: 'ok' })
})

test("a branch's checks are its head's, or its pull request's once it is deleted", () => {
  const nodes = [pull(9, 'MERGED', {}, rollup([check('build', 'SUCCESS')]))]
  const read = (ref: unknown) => readingOf(answer({ t0: { pullRequests: { nodes }, ref } }), branch, 0, UNREAD)
  assert.equal(read({ target: { statusCheckRollup: rollup([check('build', 'FAILURE')]) } }).checks?.state, 'failed')
  assert.equal(read({ target: { statusCheckRollup: null } }).checks, null)
  assert.equal(read(null).checks?.state, 'passed')
})

test('tells a branch that moved on after its pull request was merged', () => {
  const read = (state: string, oid: string) => readingOf(answer({ t0: { pullRequests: { nodes: [pull(9, state, { headRefOid: 'aaa' })] }, ref: { target: { oid, statusCheckRollup: null } } } }), branch, 0, UNREAD).pr?.hasMoved
  assert.deepEqual([read('MERGED', 'bbb'), read('MERGED', 'aaa'), read('OPEN', 'bbb')], [true, undefined, undefined])
})

test('a request that fails keeps what was read before it', () => {
  const before = readingOf(answer({ t0: { pullRequest: pull(4, 'OPEN') } }), { owner: 'acme', name: 'site', pr: 4 }, 0, UNREAD)
  assert.equal(before.status, 'ok')
  assert.deepEqual(readingOf(refused('rate_limited'), branch, 0, before), { ...before, status: 'rate_limited' })
  assert.deepEqual(readingOf(answer({ t0: null }, [{ type: 'NOT_FOUND', path: ['t0'] }]), branch, 0, before), { pr: null, checks: null, status: 'not_found' })
  assert.deepEqual(readingOf(answer({ t0: null }, [{ type: 'SOMETHING', path: ['t0'] }]), branch, 0, before), { ...before, status: 'unreachable' })
})

test('asks for every target in one request, its values apart from the text', () => {
  const { query, variables } = requestFor([branch, { owner: 'acme', name: 'api', pr: 12 }])
  assert.deepEqual(variables, { o0: 'acme', n0: 'site', b0: 'feature', r0: 'refs/heads/feature', o1: 'acme', n1: 'api', p1: 12 })
  assert.equal(query.includes('acme'), false)
})

// ---------------------------------------------------------------------------

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

/** A forge whose GitHub answers `reply` and whose `ssh` resolves `hosts`, on a clock the test moves. */
const following = async (reply: () => (index: number) => unknown, run: (t: { forge: ReturnType<typeof createForge>; asked: number[]; changes: () => number; pass: (ms: number) => Promise<void>; refuse: (status: Answer['status'] | null) => void; hosts: Record<string, string>; resolved: string[]; azure: { asked: string[]; answer: () => Promise<Reading>; pausedUntil: number } }) => Promise<void>) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: at(START) })
  const asked: number[] = []
  let changed = 0
  let refusal: Answer['status'] | null = null
  const hosts: Record<string, string> = {}
  const resolved: string[] = []
  const azure = { asked: [] as string[], answer: async (): Promise<Reading> => ({ pr: null, checks: null, status: 'ok' }), pausedUntil: 0 }
  const forge = createForge(
    () => void changed++,
    async (_query, variables) => {
      const count = Object.keys(variables).filter(k => k.startsWith('o')).length
      asked.push(count)
      return refusal === null ? answer(Object.fromEntries(Array.from({ length: count }, (_, i) => [`t${i}`, reply()(i)]))) : refused(refusal)
    },
    async destination => (resolved.push(destination), hosts[destination] ?? null),
    { read: async t => (azure.asked.push(`${t.org}/${t.project}/${t.name}@${t.branch}`), azure.answer()), pausedUntil: () => azure.pausedUntil },
  )
  const pass = async (ms: number) => {
    mock.timers.tick(ms)
    await settle()
  }
  try {
    await run({ forge, asked, changes: () => changed, pass, refuse: s => void (refusal = s), hosts, resolved, azure })
  } finally {
    forge.stop()
    mock.timers.reset()
  }
}
const onBranch = (checks: unknown) => ({ pullRequests: { nodes: [] }, ref: { target: { statusCheckRollup: checks } } })

test('reads a branch merged and left only now and then, and at its pace once it is checked out again', async () => {
  await following(
    () => () => onBranch(rollup([check('build', 'SUCCESS')])),
    async ({ forge, asked, pass }) => {
      const left = { ...place(), isOver: true }
      forge.follow([left], [])
      await pass(0)
      await pass(REFUSED_MS - 1)
      assert.equal(asked.length, 1)
      await pass(1)
      assert.equal(asked.length, 2)
      forge.follow([left, place()], [])
      await pass(REFUSED_MS)
      await pass(SETTLED_MS)
      assert.equal(asked.length, 4)
    },
  )
})

test('a check that failed carries what its errors and its log are read by', () => {
  const [job, passed] = checksOf(rollup([check('build', 'FAILURE', { databaseId: 41 }), check('lint', 'SUCCESS', { databaseId: 42 })], 'FAILURE'))!.jobs
  assert.deepEqual([job?.id, typeof job?.url, passed?.id], ['41', 'string', undefined])
})

test('reads at once, often while a check runs, then slowly, and tells of changes only', async () => {
  let checks = rollup([check('build', null)])
  await following(
    () => () => onBranch(checks),
    async ({ forge, asked, changes, pass }) => {
      // Two sessions on the branch, by two spellings of the same remote.
      const places = [place(), place({ path: '/work/other', remote: 'https://github.com/Acme/site' })]
      forge.follow(places, [])
      assert.equal(forge.place(places[0]!).status, 'reading')
      await pass(0)
      assert.deepEqual(asked, [1])
      assert.equal(changes(), 1)
      assert.equal(forge.place(places[1]!).checks?.state, 'running')
      await pass(RUNNING_MS)
      assert.equal(asked.length, 2)
      assert.equal(changes(), 1)
      checks = rollup([check('build', 'SUCCESS')])
      await pass(RUNNING_MS)
      assert.equal(changes(), 2)
      await pass(SETTLED_MS - 1)
      assert.equal(asked.length, 3)
      await pass(1)
      assert.equal(asked.length, 4)
      // Following the same places again reads nothing.
      forge.follow(places, [])
      await pass(0)
      assert.equal(asked.length, 4)
      forge.follow([], [])
      await pass(SETTLED_MS)
      assert.equal(asked.length, 4)
    },
  )
})

test('waits long once the forge limits it, and keeps what it knew', async () => {
  await following(
    () => () => onBranch(rollup([check('build', null)])),
    async ({ forge, asked, pass, refuse }) => {
      forge.follow([place()], [])
      await pass(0)
      refuse('rate_limited')
      await pass(RUNNING_MS)
      assert.equal(forge.place(place()).status, 'rate_limited')
      assert.equal(forge.place(place()).checks?.state, 'running')
      await pass(REFUSED_MS - 1)
      assert.equal(asked.length, 2)
      refuse(null)
      await pass(1)
      assert.equal(forge.place(place()).status, 'ok')
    },
  )
})

test('reads many branches a batch at a time', async () => {
  await following(
    () => () => onBranch(null),
    async ({ forge, asked, pass }) => {
      forge.follow(Array.from({ length: BATCH + 3 }, (_, i) => place({ branch: `b${i}` })), [])
      await pass(0)
      await pass(0)
      assert.deepEqual(asked, [BATCH, 3])
    },
  )
})

test('a place off GitHub or on no branch asks for nothing', async () => {
  await following(
    () => () => onBranch(null),
    async ({ forge, asked, pass, hosts }) => {
      hosts['git@gitlab.com'] = 'gitlab.com'
      const places = [place({ remote: null }), place({ remote: 'git@gitlab.com:acme/site.git' }), place({ branch: null })]
      forge.follow(places, [])
      await pass(SETTLED_MS)
      assert.deepEqual(asked, [])
      assert.deepEqual(places.map(p => forge.place(p).status), [null, 'elsewhere', 'ok'])
    },
  )
})

test('reads a place through an SSH host alias, resolved once', async () => {
  await following(
    () => () => onBranch(rollup([check('build', 'SUCCESS')])),
    async ({ forge, asked, changes, pass, hosts, resolved }) => {
      hosts['git@github-work'] = 'github.com'
      const places = [place({ remote: 'git@github-work:acme/site.git' }), place({ path: '/work/other', remote: 'git@github-work:acme/api.git' }), place()]
      forge.follow(places, [])
      assert.deepEqual(places.map(p => forge.place(p).status), ['reading', 'reading', 'reading'])
      await pass(0)
      // Told of the host as of any other change: what is followed is said again.
      assert.equal(changes() > 0, true)
      forge.follow(places, [])
      await pass(0)
      assert.deepEqual(places.map(p => forge.place(p).checks?.state), ['passed', 'passed', 'passed'])
      // The alias and GitHub's own name lead to one branch, read once.
      assert.equal(Math.max(...asked), 1)
      await pass(REFUSED_MS)
      forge.follow(places, [])
      assert.deepEqual(resolved, ['git@github-work'])
    },
  )
})

test('a host that is not GitHub is asked again later', async () => {
  await following(
    () => () => onBranch(null),
    async ({ forge, asked, changes, pass, hosts, resolved }) => {
      // An alias SSH does not know is its own host.
      Object.assign(hosts, { 'git@code': 'gitlab.com', 'github-work': 'github-work' })
      const places = [place({ remote: 'git@code:acme/site.git' }), place({ remote: 'github-work:acme/site.git' })]
      const follow = async () => (forge.follow(places, []), await pass(0), places.map(p => forge.place(p).status))
      assert.deepEqual(await follow(), ['elsewhere', 'elsewhere'])
      assert.deepEqual(asked, [])
      await pass(REFUSED_MS - 1)
      await follow()
      assert.equal(resolved.length, 2)
      // The person wrote the alias in their SSH configuration meanwhile.
      hosts['github-work'] = 'github.com'
      const before = changes()
      await pass(1)
      assert.deepEqual(await follow(), ['elsewhere', 'reading'])
      assert.equal(changes(), before + 1)
      assert.deepEqual(await follow(), ['elsewhere', 'ok'])
      assert.equal(resolved.length, 4)
    },
  )
})

test('a host ssh fails to resolve is said so, and asked again soon', async () => {
  await following(
    () => () => onBranch(null),
    async ({ forge, asked, pass, hosts, resolved }) => {
      const places = [place({ remote: 'git@github-work:acme/site.git' })]
      const follow = async () => (forge.follow(places, []), await pass(0), forge.place(places[0]!).status)
      assert.equal(await follow(), 'unresolved')
      assert.deepEqual(asked, [])
      hosts['git@github-work'] = 'github.com'
      await pass(SETTLED_MS - 1)
      assert.equal(await follow(), 'unresolved')
      assert.equal(resolved.length, 1)
      await pass(1)
      await follow()
      assert.equal(await follow(), 'ok')
    },
  )
})

test('names the GitHub repository of a place, one name whatever its remote', async () => {
  await following(
    () => () => onBranch(null),
    async ({ forge, pass, hosts }) => {
      Object.assign(hosts, { 'git@github-work': 'github.com', 'git@gitlab.com': 'gitlab.com' })
      const places = ['git@github-work:acme/site.git', 'https://github.com/Acme/Site', 'git@gitlab.com:acme/site.git', null].map(remote => place({ remote }))
      forge.follow(places, [])
      await pass(0)
      assert.deepEqual(places.map(p => forge.place(p).repo), ['acme/site', 'acme/site', null, null])
    },
  )
})

test('reads a branch of Azure DevOps at the same pace, once whatever its remote', async () => {
  await following(
    () => () => onBranch(null),
    async ({ forge, asked, pass, hosts, resolved, azure }) => {
      hosts['git@azure-work'] = 'ssh.dev.azure.com'
      azure.answer = async () => ({ pr: null, checks: checksOf(rollup([check('build', null)])), status: 'ok' })
      const places = ['https://acme@dev.azure.com/acme/Shop/_git/web', 'git@ssh.dev.azure.com:v3/Acme/shop/web', 'git@azure-work:v3/acme/Shop/web'].map(remote => place({ remote }))
      forge.follow(places, [])
      await pass(0)
      // The alias is known now.
      forge.follow(places, [])
      await pass(0)
      assert.deepEqual(places.map(p => forge.place(p)).map(p => [p.forge, p.repo, p.checks?.state]), Array(3).fill(['azure', 'acme/shop/web', 'running']))
      assert.deepEqual(azure.asked.map(t => t.toLowerCase()), ['acme/shop/web@feature'])
      assert.deepEqual(resolved, ['git@azure-work'])
      await pass(RUNNING_MS)
      assert.equal(azure.asked.length, 2)
      assert.deepEqual(asked, [])
    },
  )
})

test('waits as long as Azure DevOps asks, no longer', async () => {
  await following(
    () => () => onBranch(null),
    async ({ forge, pass, azure }) => {
      const running = checksOf(rollup([check('build', null)]))
      azure.answer = async () => ((azure.pausedUntil = Date.now() + 15_000), { pr: null, checks: running, status: 'ok' })
      forge.follow([place({ remote: 'https://dev.azure.com/acme/Shop/_git/web' })], [])
      await pass(0)
      await pass(14_999)
      assert.equal(azure.asked.length, 1)
      azure.answer = async () => ((azure.pausedUntil = Date.now() + 30_000), { pr: null, checks: running, status: 'rate_limited' })
      await pass(1)
      assert.equal(azure.asked.length, 2)
      await pass(29_999)
      assert.equal(azure.asked.length, 2)
      await pass(1)
      assert.equal(azure.asked.length, 3)
    },
  )
})

test('a forge slow to answer does not hold the other back', async () => {
  await following(
    () => () => onBranch(rollup([check('build', null)])),
    async ({ forge, asked, pass, azure }) => {
      azure.answer = () => new Promise(() => {})
      const places = [place({ remote: 'https://dev.azure.com/acme/Shop/_git/web' }), place()]
      forge.follow(places, [])
      await pass(0)
      await pass(RUNNING_MS)
      assert.deepEqual(places.map(p => forge.place(p).status), ['reading', 'ok'])
      assert.deepEqual([asked.length, azure.asked.length], [2, 1])
    },
  )
})

test('names the pull requests waited on as they were asked for', async () => {
  await following(
    () => () => ({ pullRequest: pull(12, 'OPEN') }),
    async ({ forge, pass }) => {
      forge.follow([], [{ repo: 'Acme/api', pr: 12 }, { repo: 'nonsense', pr: 1 }])
      assert.equal(forge.awaited()['Acme/api#12']?.status, 'reading')
      await pass(0)
      assert.equal(forge.awaited()['Acme/api#12']?.pr?.state, 'open')
      assert.equal(forge.awaited()['nonsense#1']?.status, 'not_found')
    },
  )
})
