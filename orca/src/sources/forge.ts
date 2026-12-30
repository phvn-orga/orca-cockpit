// The pull request and the checks of each branch a session works on, read from
// GitHub or Azure DevOps, and of each pull request a topic waits on, read from
// GitHub. A remote through an SSH host alias counts by its real host; one
// elsewhere has no reading, which its place says.
//
// A branch counts once, however many sessions work on it. One request reads
// all that is due on GitHub; Azure DevOps takes three to five for each branch.

import type { SessionPlace } from '../api'
import type { AwaitedPrs, JobState, Place, PlaceChecks, PlacePr } from '../model'
import { azureRepoOf, createAzure } from './azure'
import type { Azure, AzureRepo } from './azure'
import { rollupOf, text, time } from './checks'
import type { Check, Reading } from './checks'
import { after, askGithub, repoOfRemote, sshHost, sshRemote } from './github'
import type { Answer, Ask, GithubRepo, HostOf } from './github'

// The periods, against GitHub's 5000 points an hour, which `gh`, Orca and the
// agents on the same account spend too. A request costs 1 point for a few
// branches, 2 for BATCH of them. Reading every 10 s while a check runs is 360
// requests an hour, settled branches included, since they are read along:
// 720 points at most for an hour of CI without a break, 120 once all is
// settled. Past BATCH, each further one adds as much.
//
// Azure DevOps counts what a request costs it, not requests, and says when to
// slow down: nothing is asked of it until then.
export const RUNNING_MS = 10_000
export const SETTLED_MS = 60_000
/** After an answer another request will not change soon: a limit reached, a repository the account cannot see, a host that is no forge read here. */
export const REFUSED_MS = 5 * 60_000
/** The most branches and pull requests read at once on a forge. */
export const BATCH = 20

/** What to read on GitHub: a branch, or a pull request by its number. */
type Target = GithubRepo & ({ branch: string } | { pr: number })
type AzureTarget = AzureRepo & { branch: string }
/** `isOver`: merged or closed, and no longer checked out: little will change there. */
type Entry<T = Target | AzureTarget> = { target: T; reading: Reading; dueAt: number; isOver: boolean }

/** A place to follow, on any branch the session worked on there. */
export type Followed = SessionPlace & { isOver?: boolean }

const UNREAD: Reading = { pr: null, checks: null, status: 'reading' }

// ---------------------------------------------------------------------------
// The request

const FRAGMENTS = `
fragment Pr on PullRequest { number title state isDraft baseRefName headRefOid url createdAt updatedAt closedAt isCrossRepository commits(last: 1) { nodes { commit { ...Checks } } } }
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

const CONCLUSIONS: Record<string, JobState> = { SUCCESS: 'passed', SKIPPED: 'skipped', NEUTRAL: 'skipped', STALE: 'skipped', ACTION_REQUIRED: 'pending' }
const STATES: Record<string, JobState> = { SUCCESS: 'passed', PENDING: 'pending', EXPECTED: 'pending' }

/** A check run's state. A cancelled one failed, as in GitHub's own verdict: it does not let a pull request merge. */
const checkState = (status: unknown, conclusion: unknown): JobState => {
  if (status !== 'COMPLETED') return status === 'IN_PROGRESS' ? 'running' : 'pending'
  return CONCLUSIONS[String(conclusion)] ?? 'failed'
}

const checkOf = (c: any): Check => {
  if (c?.__typename === 'StatusContext') {
    const state = STATES[String(c.state)] ?? 'failed'
    // A status says when it was posted only: the end of one that is over.
    const at = time(c.createdAt)
    return { id: null, name: String(c.context ?? ''), state, startedAt: state === 'pending' ? at : null, finishedAt: state === 'pending' ? null : at, workflow: null, url: text(c.targetUrl) }
  }
  const run = c?.checkSuite?.workflowRun
  return {
    id: c?.databaseId ? String(c.databaseId) : null,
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

const ROLLUP: Record<string, PlaceChecks['state']> = { SUCCESS: 'passed', PENDING: 'running', EXPECTED: 'pending' }

/** A commit's checks as one rollup; null when nothing tested it. */
export const checksOf = (rollup: any): PlaceChecks | null => {
  const nodes: any[] = Array.isArray(rollup?.contexts?.nodes) ? rollup.contexts.nodes : []
  if (nodes.length === 0) return null
  const unread = Math.max(0, Number(rollup.contexts.totalCount) - nodes.length || 0)
  const checks = newest(nodes).map(checkOf)
  // Past what one answer holds, only GitHub knows the whole verdict.
  return rollupOf(checks, unread > 0 ? { unread, state: ROLLUP[String(rollup.state)] ?? 'failed' } : undefined)
}

const prOf = (pr: any): PlacePr | null =>
  typeof pr?.number !== 'number'
    ? null
    : {
        number: pr.number,
        title: String(pr.title ?? ''),
        state: pr.state === 'MERGED' ? 'merged' : pr.state === 'CLOSED' ? 'closed' : 'open',
        isDraft: pr.isDraft === true,
        base: String(pr.baseRefName ?? ''),
        url: String(pr.url ?? ''),
        head: text(pr.headRefOid),
        openedAt: time(pr.createdAt),
        updatedAt: time(pr.updatedAt),
        closedAt: time(pr.closedAt),
      }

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

// The forges ignore the case of a repository's name, not of a branch's.
const nameOf = (repo: GithubRepo | AzureRepo) => ('org' in repo ? `${repo.org}/${repo.project}/${repo.name}` : `${repo.owner}/${repo.name}`).toLowerCase()
const branchKey = (repo: GithubRepo | AzureRepo, branch: string) => `${nameOf(repo)}@${branch}`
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
export function createForge(onChange: () => void, ask: Ask = askGithub, hostOf: HostOf = sshHost, azure: Pick<Azure, 'read' | 'pausedUntil'> = createAzure()) {
  const entries = new Map<string, Entry>()
  // The real host by SSH destination: undefined until first known, null when `ssh` did not say it.
  const hosts = new Map<string, { host: string | null | undefined; dueAt: number }>()
  let waited: { repo: string; pr: number }[] = []
  let isStopped = false

  /** The repository of a remote; else why there is none to read. */
  const repoOf = (remote: string): GithubRepo | AzureRepo | 'elsewhere' | 'unresolved' | 'reading' => {
    const repo = repoOfRemote(remote) ?? azureRepoOf(remote)
    const ssh = repo === null ? sshRemote(remote) : null
    if (ssh === null) return repo ?? 'elsewhere'
    const host = hosts.get(ssh.destination)?.host
    if (typeof host !== 'string') return host === null ? 'unresolved' : 'reading'
    const real = `git@${host}:${ssh.path}`
    return repoOfRemote(real) ?? azureRepoOf(real) ?? 'elsewhere'
  }

  /** Asks `ssh` for the real host of a remote not known to be on a forge, and again later: its configuration may change. */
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

  /** Reads the entries of one forge at their pace, `ask` giving the reading of each and `pausedUntil` when the forge takes requests again: a forge slow to answer does not hold the other back. */
  const reader = <T extends Target | AzureTarget>(isOurs: (target: Target | AzureTarget) => target is T, ask: (due: Entry<T>[]) => Promise<Reading[]>, pausedUntil = () => 0) => {
    let isReading = false
    let cancel = () => {}
    const ours = () => [...entries].filter((e): e is [string, Entry<T>] => isOurs(e[1].target))

    const read = async () => {
      isReading = true
      // What is due before the next reading of a running check is read now: one request then serves all.
      const due = ours()
        .filter(([, e]) => e.dueAt < Date.now() + RUNNING_MS)
        .sort(([, a], [, b]) => a.dueAt - b.dueAt)
        .slice(0, BATCH)
      const readings = await ask(due.map(([, e]) => e))
      isReading = false
      if (isStopped) return
      let isChanged = false
      due.forEach(([key, e], i) => {
        // No longer followed: nobody is told.
        if (entries.get(key) !== e) return
        const reading = readings[i] as Reading
        isChanged ||= JSON.stringify(reading) !== JSON.stringify(e.reading)
        e.reading = reading
        // The forge's own word on its limit, when it gave one.
        e.dueAt = reading.status === 'rate_limited' && pausedUntil() > Date.now() ? pausedUntil() : Date.now() + (e.isOver ? REFUSED_MS : periodOf(reading))
      })
      plan()
      if (isChanged) onChange()
    }

    const plan = () => {
      cancel()
      const dues = ours().map(([, e]) => e.dueAt)
      if (isReading || isStopped || dues.length === 0) return
      cancel = after(Math.max(0, Math.max(Math.min(...dues), pausedUntil()) - Date.now()), () => void read())
    }

    return { plan, stop: () => cancel() }
  }

  const readers = [
    reader((t): t is Target => !('org' in t), async due => {
      const { query, variables } = requestFor(due.map(e => e.target))
      const answer = await ask(query, variables)
      return due.map((e, i) => readingOf(answer, e.target, i, e.reading))
    }),
    reader((t): t is AzureTarget => 'org' in t, due => Promise.all(due.map(e => azure.read(e.target, e.reading))), azure.pausedUntil),
  ]

  return {
    /** Replaces what is followed. What is new is read at once; the rest keeps its pace. */
    follow(places: Followed[], awaited: { repo: string; pr: number }[]) {
      const targets = new Map<string, Target | AzureTarget>()
      const live = new Set<string>()
      for (const p of places) {
        if (p.remote === null) continue
        void resolve(p.remote)
        const repo = repoOf(p.remote)
        if (typeof repo === 'string' || p.branch === null) continue
        const key = branchKey(repo, p.branch)
        targets.set(key, { ...repo, branch: p.branch })
        if (!p.isOver) live.add(key)
      }
      for (const { repo, pr } of awaited) {
        const r = repoOfName(repo)
        if (r === null) continue
        targets.set(prKey(r, pr), { ...r, pr })
        live.add(prKey(r, pr))
      }
      waited = awaited
      for (const key of entries.keys()) if (!targets.has(key)) entries.delete(key)
      for (const [key, target] of targets) {
        const e = entries.get(key)
        if (e) e.isOver = !live.has(key)
        else entries.set(key, { target, reading: UNREAD, dueAt: 0, isOver: !live.has(key) })
      }
      for (const r of readers) r.plan()
    },
    /** `p` with its last reading. A checkout on no branch has nothing to read, which is known at once. */
    place(p: SessionPlace): Place {
      const found = p.remote === null ? null : repoOf(p.remote)
      if (found === null || typeof found === 'string') return { ...p, forge: null, repo: null, pr: null, checks: null, status: found }
      const forge = 'org' in found ? 'azure' : 'github'
      const repo = nameOf(found)
      if (p.branch === null) return { ...p, forge, repo, pr: null, checks: null, status: 'ok' }
      return { ...p, forge, repo, ...(entries.get(branchKey(found, p.branch))?.reading ?? UNREAD) }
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
      for (const r of readers) r.stop()
    },
  }
}
