// The pull request and the checks of each branch a session works on, and of
// each pull request a topic waits on, read from GitHub. A remote through an
// SSH host alias counts by its real host; one elsewhere has no reading, which
// its place says.
//
// Everything followed is read in shared requests: a branch counts once,
// however many sessions work on it, and one request reads all that is due.

import type { SessionPlace } from '../api'
import type { AwaitedPrs, ForgeStatus, JobState, Place, PlaceChecks, PlaceJob, PlacePr } from '../model'
import { after, askGithub, repoOfRemote, sshHost, sshRemote } from './github'
import type { Answer, Ask, GithubRepo, HostOf } from './github'

// The periods, against GitHub's 5000 points an hour, which `gh`, Orca and the
// agents on the same account spend too. A request costs 1 point for a few
// branches, 2 for BATCH of them. Reading every 10 s while a check runs is 360
// requests an hour, settled branches included, since they are read along:
// 720 points at most for an hour of CI without a break, 120 once all is
// settled. Past BATCH, each further one adds as much.
export const RUNNING_MS = 10_000
export const SETTLED_MS = 60_000
/** After an answer another request will not change soon: a limit reached, a repository the account cannot see, a host that is not GitHub. */
export const REFUSED_MS = 5 * 60_000
/** The most branches and pull requests one request reads. */
export const BATCH = 20
/** The jobs kept of a branch's checks: the panel's message stays small, and its list readable. */
export const JOBS_KEPT = 20

type Reading = { pr: PlacePr | null; checks: PlaceChecks | null; status: ForgeStatus }
/** What to read: a branch, or a pull request by its number. */
type Target = GithubRepo & ({ branch: string } | { pr: number })
type Entry = { target: Target; reading: Reading; dueAt: number }

const UNREAD: Reading = { pr: null, checks: null, status: 'reading' }

// ---------------------------------------------------------------------------
// The request

const FRAGMENTS = `
fragment Pr on PullRequest { number state isDraft baseRefName headRefOid url isCrossRepository commits(last: 1) { nodes { commit { ...Checks } } } }
fragment Checks on Commit { statusCheckRollup { state contexts(first: 100) { totalCount nodes {
  __typename
  ... on CheckRun { databaseId name status conclusion startedAt completedAt detailsUrl checkSuite { workflowRun { url event workflow { name } } } }
  ... on StatusContext { context state targetUrl createdAt }
} } } }`

/** One request for `targets`, the answer to each under its alias `t<index>`. */
export const requestFor = (targets: readonly Target[]): { query: string; variables: Record<string, string | number> } => {
  const declared: string[] = []
  const variables: Record<string, string | number> = {}
  const fields = targets.map((t, i) => {
    declared.push(`$o${i}: String!, $n${i}: String!`)
    variables[`o${i}`] = t.owner
    variables[`n${i}`] = t.name
    const repository = `t${i}: repository(owner: $o${i}, name: $n${i})`
    if ('pr' in t) {
      declared.push(`$p${i}: Int!`)
      variables[`p${i}`] = t.pr
      return `${repository} { pullRequest(number: $p${i}) { ...Pr } }`
    }
    declared.push(`$b${i}: String!, $r${i}: String!`)
    variables[`b${i}`] = t.branch
    variables[`r${i}`] = `refs/heads/${t.branch}`
    return `${repository} { pullRequests(headRefName: $b${i}, first: 5, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { ...Pr } } ref(qualifiedName: $r${i}) { target { oid ...Checks } } }`
  })
  return { query: `query(${declared.join(', ')}) {\n${fields.join('\n')}\n}${FRAGMENTS}`, variables }
}

// ---------------------------------------------------------------------------
// The answer

const time = (v: unknown): number | null => {
  const ms = typeof v === 'string' ? Date.parse(v) : Number.NaN
  return ms > 0 ? ms : null
}
const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

const CONCLUSIONS: Record<string, JobState> = { SUCCESS: 'passed', SKIPPED: 'skipped', NEUTRAL: 'skipped', STALE: 'skipped', ACTION_REQUIRED: 'pending' }
const STATES: Record<string, JobState> = { SUCCESS: 'passed', PENDING: 'pending', EXPECTED: 'pending' }

/** A check run's state. A cancelled one failed, as in GitHub's own verdict: it does not let a pull request merge. */
const checkState = (status: unknown, conclusion: unknown): JobState => {
  if (status !== 'COMPLETED') return status === 'IN_PROGRESS' ? 'running' : 'pending'
  return CONCLUSIONS[String(conclusion)] ?? 'failed'
}

type Check = PlaceJob & { workflow: string | null; url: string | null }

const checkOf = (c: any): Check => {
  if (c?.__typename === 'StatusContext') {
    const state = STATES[String(c.state)] ?? 'failed'
    // A status says when it was posted only: the end of one that is over.
    const at = time(c.createdAt)
    return { name: String(c.context ?? ''), state, startedAt: state === 'pending' ? at : null, finishedAt: state === 'pending' ? null : at, workflow: null, url: text(c.targetUrl) }
  }
  const run = c?.checkSuite?.workflowRun
  return {
    name: String(c?.name ?? ''),
    state: checkState(c?.status, c?.conclusion),
    startedAt: time(c?.startedAt),
    finishedAt: time(c?.completedAt),
    workflow: text(run?.workflow?.name),
    url: text(run?.url) ?? text(c?.detailsUrl),
  }
}

/** The newest of the checks that repeat: a workflow started again on the same commit leaves its former ones in the list. */
const newest = (nodes: any[]): any[] => {
  const last = new Map<string, any>()
  for (const c of nodes) {
    const run = c?.checkSuite?.workflowRun
    const key = c?.__typename === 'StatusContext' ? `status/${c.context}` : JSON.stringify([c?.name, run?.workflow?.name, run?.event])
    if (!((last.get(key)?.databaseId ?? 0) > (c?.databaseId ?? 0))) last.set(key, c)
  }
  return [...last.values()]
}

const RANK: Record<JobState, number> = { failed: 0, running: 1, pending: 2, passed: 3, skipped: 4 }
const ROLLUP: Record<string, PlaceChecks['state']> = { SUCCESS: 'passed', PENDING: 'running', EXPECTED: 'pending' }

const stateOf = (jobs: readonly PlaceJob[]): PlaceChecks['state'] => {
  const has = (state: JobState) => jobs.some(j => j.state === state)
  if (has('failed')) return 'failed'
  // Between two jobs of a pipeline nothing runs, and the pipeline does.
  if (has('running') || (has('pending') && has('passed'))) return 'running'
  return has('pending') ? 'pending' : 'passed'
}

/** A commit's checks as one rollup; null when nothing tested it. */
export const checksOf = (rollup: any): PlaceChecks | null => {
  const nodes: any[] = Array.isArray(rollup?.contexts?.nodes) ? rollup.contexts.nodes : []
  if (nodes.length === 0) return null
  const unread = Math.max(0, Number(rollup.contexts.totalCount) - nodes.length || 0)
  const checks = newest(nodes).map(checkOf)
  // Past what one answer holds, only GitHub knows the whole verdict.
  const state = unread > 0 ? (ROLLUP[String(rollup.state)] ?? 'failed') : stateOf(checks)
  const isOver = !checks.some(c => c.state === 'running' || c.state === 'pending') && (state === 'passed' || state === 'failed')
  const starts = checks.flatMap(c => c.startedAt ?? [])
  const ends = checks.flatMap(c => c.finishedAt ?? [])
  // Two workflows may each have a `test` job: named apart, as GitHub does.
  const isNamed = new Set(checks.map(c => c.workflow)).size > 1
  const kept = new Set([...checks].sort((a, b) => RANK[a.state] - RANK[b.state]).slice(0, JOBS_KEPT))
  return {
    state,
    startedAt: starts.length > 0 ? Math.min(...starts) : null,
    finishedAt: isOver && ends.length > 0 ? Math.max(...ends) : null,
    url: (checks.find(c => c.state === 'failed') ?? checks[0])?.url ?? null,
    jobs: checks
      .filter(c => kept.has(c))
      .map(c => ({ name: isNamed && c.workflow !== null ? `${c.workflow} / ${c.name}` : c.name, state: c.state, startedAt: c.startedAt, finishedAt: c.finishedAt })),
    moreJobs: checks.length - kept.size + unread,
  }
}

const prOf = (pr: any): PlacePr | null =>
  typeof pr?.number !== 'number'
    ? null
    : { number: pr.number, state: pr.state === 'MERGED' ? 'merged' : pr.state === 'CLOSED' ? 'closed' : 'open', isDraft: pr.isDraft === true, base: String(pr.baseRefName ?? ''), url: String(pr.url ?? '') }

const headOf = (pr: any): any => pr?.commits?.nodes?.[0]?.commit?.statusCheckRollup

/** What `answer` says of the target at `index`. A request that failed keeps the values read before it, under its status. */
export const readingOf = (answer: Answer, target: Target, index: number, before: Reading): Reading => {
  if (answer.status !== 'ok') return { ...before, status: answer.status }
  const repository = answer.data?.[`t${index}`]
  const found = 'pr' in target ? repository?.pullRequest : repository
  if (!found) {
    const error = answer.errors.find(e => e.path[0] === `t${index}`)
    // FORBIDDEN: the organization asks for a sign-in this account did not do. Either way, not one it can see.
    return error?.type === 'NOT_FOUND' || error?.type === 'FORBIDDEN' ? { pr: null, checks: null, status: 'not_found' } : { ...before, status: 'unreachable' }
  }
  if ('pr' in target) return { pr: prOf(found), checks: checksOf(headOf(found)), status: 'ok' }
  // A fork's branch may bear the same name: its pull request is not this branch's.
  const own: any[] = (Array.isArray(found.pullRequests?.nodes) ? found.pullRequests.nodes : []).filter((p: any) => p?.isCrossRepository === false)
  const pr = own.find(p => p.state === 'OPEN') ?? own[0]
  // GitHub stops moving a pull request's head once it is merged or closed.
  const head = found.ref?.target?.oid
  const hasMoved = pr && pr.state !== 'OPEN' && head && head !== pr.headRefOid
  const last = prOf(pr)
  // The branch's own head first: it can be ahead of a merged pull request, which outlives a deleted branch.
  return { pr: last && hasMoved ? { ...last, hasMoved: true } : last, checks: checksOf(found.ref ? found.ref.target?.statusCheckRollup : headOf(pr)), status: 'ok' }
}

/** When to read again what `reading` says. */
export const periodOf = ({ checks, status }: Reading): number => {
  if (status === 'rate_limited' || status === 'not_found') return REFUSED_MS
  // `finishedAt` stays null until every job is over, a failure among them or not.
  return status === 'ok' && checks !== null && checks.finishedAt === null ? RUNNING_MS : SETTLED_MS
}

// ---------------------------------------------------------------------------
// The following

// GitHub ignores the case of a repository's name, not of a branch's.
const nameOf = (repo: GithubRepo) => `${repo.owner}/${repo.name}`.toLowerCase()
const branchKey = (repo: GithubRepo, branch: string) => `${nameOf(repo)}@${branch}`
const prKey = (repo: GithubRepo, pr: number) => `${nameOf(repo)}#${pr}`
const repoOfName = (name: string): GithubRepo | null => {
  const m = /^([\w.-]+)\/([\w.-]+)$/.exec(name)
  return m === null ? null : { owner: m[1] as string, name: m[2] as string }
}

/**
 * Reads what it follows, and calls `onChange` when what it knows of it
 * changed. What to follow is then said again: a remote's real host may be what
 * became known.
 */
export function createForge(onChange: () => void, ask: Ask = askGithub, hostOf: HostOf = sshHost) {
  const entries = new Map<string, Entry>()
  // The real host by SSH destination: undefined until first known, null when `ssh` did not say it.
  const hosts = new Map<string, { host: string | null | undefined; dueAt: number }>()
  let waited: { repo: string; pr: number }[] = []
  let isReading = false
  let isStopped = false
  let cancel = () => {}

  /** The GitHub repository of a remote; else why there is none to read. */
  const repoOf = (remote: string): GithubRepo | 'not_github' | 'unresolved' | 'reading' => {
    const repo = repoOfRemote(remote)
    const ssh = repo === null ? sshRemote(remote) : null
    if (ssh === null) return repo ?? 'not_github'
    const host = hosts.get(ssh.destination)?.host
    if (typeof host !== 'string') return host === null ? 'unresolved' : 'reading'
    return repoOfRemote(`git@${host}:${ssh.path}`) ?? 'not_github'
  }

  /** Asks `ssh` for the real host of a remote not known to be on GitHub, and again later: its configuration may change. */
  const resolve = async (remote: string) => {
    const ssh = typeof repoOf(remote) === 'string' ? sshRemote(remote) : null
    if (ssh === null) return
    const known = hosts.get(ssh.destination)
    if (known !== undefined && Date.now() < known.dueAt) return
    hosts.set(ssh.destination, { host: known?.host, dueAt: Number.POSITIVE_INFINITY })
    const host = await hostOf(ssh.destination)
    hosts.set(ssh.destination, { host, dueAt: Date.now() + (host === null ? SETTLED_MS : REFUSED_MS) })
    if (!isStopped && host !== known?.host) onChange()
  }

  const read = async () => {
    isReading = true
    // What is due before the next reading of a running check is read now: one request then serves all.
    const due = [...entries]
      .filter(([, e]) => e.dueAt < Date.now() + RUNNING_MS)
      .sort(([, a], [, b]) => a.dueAt - b.dueAt)
      .slice(0, BATCH)
    const { query, variables } = requestFor(due.map(([, e]) => e.target))
    const answer = await ask(query, variables)
    isReading = false
    if (isStopped) return
    let isChanged = false
    due.forEach(([key, e], i) => {
      // No longer followed: nobody is told.
      if (entries.get(key) !== e) return
      const reading = readingOf(answer, e.target, i, e.reading)
      isChanged ||= JSON.stringify(reading) !== JSON.stringify(e.reading)
      e.reading = reading
      e.dueAt = Date.now() + periodOf(reading)
    })
    plan()
    if (isChanged) onChange()
  }

  const plan = () => {
    cancel()
    if (isReading || isStopped || entries.size === 0) return
    const next = Math.min(...[...entries.values()].map(e => e.dueAt))
    cancel = after(Math.max(0, next - Date.now()), () => void read())
  }

  return {
    /** Replaces what is followed. What is new is read at once; the rest keeps its pace. */
    follow(places: SessionPlace[], awaited: { repo: string; pr: number }[]) {
      const targets = new Map<string, Target>()
      for (const p of places) {
        if (p.remote === null) continue
        void resolve(p.remote)
        const repo = repoOf(p.remote)
        if (typeof repo !== 'string' && p.branch !== null) targets.set(branchKey(repo, p.branch), { ...repo, branch: p.branch })
      }
      for (const { repo, pr } of awaited) {
        const r = repoOfName(repo)
        if (r !== null) targets.set(prKey(r, pr), { ...r, pr })
      }
      waited = awaited
      for (const key of entries.keys()) if (!targets.has(key)) entries.delete(key)
      for (const [key, target] of targets) if (!entries.has(key)) entries.set(key, { target, reading: UNREAD, dueAt: 0 })
      plan()
    },
    /** `p` with its last reading. A checkout on no branch has nothing to read, which is known at once. */
    place(p: SessionPlace): Place {
      const found = p.remote === null ? null : repoOf(p.remote)
      if (found === null || typeof found === 'string') return { ...p, repo: null, pr: null, checks: null, status: found }
      const repo = nameOf(found)
      if (p.branch === null) return { ...p, repo, pr: null, checks: null, status: 'ok' }
      return { ...p, repo, ...(entries.get(branchKey(found, p.branch))?.reading ?? UNREAD) }
    },
    /** The pull requests waited on, a place's own among them. */
    awaited(): AwaitedPrs {
      return Object.fromEntries(
        waited.map(({ repo, pr }) => {
          const r = repoOfName(repo)
          return [`${repo}#${pr}`, r === null ? { pr: null, checks: null, status: 'not_found' as const } : (entries.get(prKey(r, pr))?.reading ?? UNREAD)]
        }),
      )
    },
    stop() {
      isStopped = true
      cancel()
    },
  }
}
