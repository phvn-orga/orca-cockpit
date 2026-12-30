// Azure DevOps's REST API, with the token of the account the Azure CLI is
// signed in with. Reads only. The token stays in memory: it is never logged,
// written nor sent to the panel.

import type { ForgeStatus, JobState, PlacePr, PullDetails, PullError, PullFile } from '../model'
import { runCli } from '../run'
import type { Ran } from '../run'
import { rollupOf, text, time, toldErrors } from './checks'
import type { Check, Reading } from './checks'

export type AzureRepo = { org: string; project: string; name: string }

const decode = (segment: string): string => {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/**
 * The Azure DevOps repository a remote URL points to; null for any other host:
 * `https://[user@]dev.azure.com/org/project/_git/repo`,
 * `git@ssh.dev.azure.com:v3/org/project/repo`, and the older
 * `visualstudio.com` forms of both.
 */
export const azureRepoOf = (remote: string): AzureRepo | null => {
  const url = remote.trim()
  const repo = (org = '', project = '', name = ''): AzureRepo | null => (org && project && name ? { org: decode(org), project: decode(project), name: decode(name) } : null)
  const ssh = /^(?:ssh:\/\/)?[^@/]+@(?:ssh\.dev\.azure\.com|vs-ssh\.visualstudio\.com)(?::\d+)?[:/]v3\/([^/]+)\/([^/]+)\/([^/]+?)\/?$/i.exec(url)
  if (ssh !== null) return repo(ssh[1], ssh[2], ssh[3])
  const https = /^https?:\/\/(?:[^@/]+@)?(?:dev\.azure\.com\/([^/]+)|([^./]+)\.visualstudio\.com(?:\/DefaultCollection)?)\/(?:([^/]+)\/)?_git\/([^/]+?)\/?$/i.exec(url)
  // A repository named after its project may be given without it.
  return https === null ? null : repo(https[1] ?? https[2], https[3] ?? https[4], https[4])
}

// ---------------------------------------------------------------------------
// The account

/** Azure DevOps, as Microsoft Entra ID names it. */
const DEVOPS_RESOURCE = '499b84ac-1321-427f-aa17-267ca6975798'
/** A token is asked for again this long before it ends. */
const MARGIN_MS = 5 * 60_000
/** How long a token is kept when the CLI does not say when it ends: they last an hour or more. */
const UNKNOWN_MS = 30 * 60_000

/** Why nothing could be read. */
type Refusal = Extract<ForgeStatus, 'missing' | 'signed_out' | 'not_found' | 'rate_limited' | 'unreachable'>
class Refused extends Error {
  constructor(readonly status: Refusal) {
    super(status)
  }
}

const statusOf = (e: unknown): Refusal => (e instanceof Refused ? e.status : 'unreachable')

/** What `az account get-access-token` printed: a token and its end (ms), or why there is none. */
export const tokenOf = (ran: Ran, now: number): { token: string; endsAt: number } | Refusal => {
  if (ran.isMissing) return 'missing'
  if (ran.code !== 0) return /az login/i.test(ran.stderr) ? 'signed_out' : 'unreachable'
  try {
    const { accessToken, expires_on } = JSON.parse(ran.stdout)
    return text(accessToken) === null ? 'unreachable' : { token: accessToken, endsAt: Number(expires_on) > 0 ? Number(expires_on) * 1000 : now + UNKNOWN_MS }
  } catch {
    return 'unreachable'
  }
}

// ---------------------------------------------------------------------------
// The answers

const RESULTS: Record<string, JobState> = { succeeded: 'passed', partiallySucceeded: 'passed', failed: 'failed', canceled: 'failed' }

/** A build's state. A canceled one failed, as for GitHub: it does not let a pull request complete. */
const buildState = (b: any): JobState => {
  if (b?.status !== 'completed') return b?.status === 'inProgress' || b?.status === 'cancelling' ? 'running' : 'pending'
  return RESULTS[String(b.result)] ?? 'skipped'
}

const checkOf = (b: any): Check => ({
  id: b?.id ? String(b.id) : null,
  name: String(b?.definition?.name ?? ''),
  state: buildState(b),
  startedAt: time(b?.startTime),
  finishedAt: time(b?.finishTime),
  workflow: null,
  url: text(b?._links?.web?.href),
})

/** The pushed commit a build tests. A pull request's build runs on a merge commit, and names the pushed one in its parameters. */
const commitOf = (b: any): unknown => {
  let parameters: any = null
  try {
    parameters = JSON.parse(b?.parameters)
  } catch {
    // Most builds have none.
  }
  return parameters?.['system.pullRequest.sourceCommitId'] ?? b?.sourceVersion
}

const PR_STATES: Record<string, PlacePr['state']> = { completed: 'merged', abandoned: 'closed' }
const HEADS = 'refs/heads/'

/** The last pull request of a list that is the branch's own. A fork's branch may bear the same name: its pull request is not this branch's. */
const ownPr = (prs: any): any => listOf(prs).find(p => !p?.forkSource)

const listOf = (answer: any): any[] => (Array.isArray(answer?.value) ? answer.value : [])

/** The records of a build's timeline that failed, the first to start first: its tasks, else the jobs or phases that hold them. */
const failedRecords = (timeline: any): any[] => {
  const failed = (Array.isArray(timeline?.records) ? timeline.records : []).filter((r: any) => r?.result === 'failed')
  const of = (type: string) => failed.filter((r: any) => r.type === type).sort((a: any, b: any) => (time(a.startTime) ?? 0) - (time(b.startTime) ?? 0))
  return [of('Task'), of('Job'), of('Phase')].find(list => list.length > 0) ?? []
}

/** An error of a task. Compilers give its place both apart and at the head of the message; the place is one on the agent's disk or in the repository. */
export const errorOf = (issue: any): Omit<PullError, 'url'> => {
  const source = text(issue?.data?.sourcepath)
  const line = Number(issue?.data?.linenumber)
  const message = String(issue?.message ?? '').trim()
  return {
    message: source !== null && message.startsWith(source) ? message.slice(source.length).replace(/^\(\d+(?:,\d+)*\)\s*:\s*(?:error\s+)?/i, '') : message,
    // The agent checks the repository out in a folder named `s`, under the job's number.
    path: source && source.replaceAll('\\', '/').replace(/^.*?\/\d+\/s\//, '').replace(/^\/+/, ''),
    line: line > 0 ? line : null,
  }
}

const errorsOf = (record: any) => (Array.isArray(record?.issues) ? record.issues : []).filter((i: any) => i?.type === 'error').map(errorOf) as Omit<PullError, 'url'>[]

/** Azure DevOps names several changes at once: `edit, rename`. */
const changeOf = (type: unknown): PullFile['change'] => {
  const said = String(type)
  return /add/.test(said) ? 'added' : /delete/.test(said) ? 'deleted' : /rename/.test(said) ? 'renamed' : 'modified'
}

// ---------------------------------------------------------------------------
// The reading

const VERSION = '7.1'
const part = encodeURIComponent
const siteOf = ({ org, project }: Pick<AzureRepo, 'org' | 'project'>) => `https://dev.azure.com/${part(org)}/${part(project)}`
const TIMEOUT_MS = 15_000
/** The files listed of a pull request: as many as GitHub gives at once. */
const FILES_KEPT = 100

/** A refused sign-in answers 401, or leads to the sign-in page: a redirect, a 203, or a page in place of JSON. */
const isSignInRefused = (r: Response) => r.status === 401 || r.status === 203 || (r.status >= 300 && r.status < 400) || (r.ok && /html/i.test(r.headers.get('content-type') ?? 'html'))

type Deps = { run?: typeof runCli; fetcher?: typeof fetch }

/** Reads branches of Azure DevOps repositories, whatever their organization, for the account `az` is signed in with. */
export function createAzure({ run = runCli, fetcher = fetch }: Deps = {}) {
  let known: { token: string; endsAt: number } | null = null
  let asking: Promise<string> | null = null
  let pausedUntil = 0

  const ask = async (): Promise<string> => {
    const answer = tokenOf(await run(process.platform === 'win32' ? 'az.cmd' : 'az', ['account', 'get-access-token', '--resource', DEVOPS_RESOURCE, '--output', 'json']), Date.now())
    if (typeof answer === 'string') throw new Refused(answer)
    known = answer
    return answer.token
  }
  /** The account's token. The branches read together share one call to `az`. */
  const token = async (): Promise<string> => {
    if (known !== null && Date.now() < known.endsAt - MARGIN_MS) return known.token
    return (asking ??= ask().finally(() => (asking = null)))
  }

  const get = async (url: string, as: 'json' | 'text' = 'json', isRetry = false): Promise<any> => {
    const signedWith = await token()
    let r: Response
    try {
      r = await fetcher(url, { headers: { Authorization: `Bearer ${signedWith}`, Accept: as === 'json' ? 'application/json' : 'text/plain' }, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) })
    } catch {
      throw new Refused('unreachable')
    }
    // Azure DevOps slows an account down before it refuses it, and says how long to wait.
    const wait = Number(r.headers.get('retry-after'))
    if (wait > 0) pausedUntil = Date.now() + wait * 1000
    if (r.status === 429) throw new Refused('rate_limited')
    if (isSignInRefused(r)) {
      // The token may have been revoked before its end. A new one refused too: this account does not see the repository.
      if (isRetry) throw new Refused('not_found')
      if (known?.token === signedWith) known = null
      return get(url, as, true)
    }
    if (r.status === 403 || r.status === 404) throw new Refused('not_found')
    try {
      if (r.ok) return await r[as]()
    } catch {
      // Cut midway: as no answer.
    }
    throw new Refused('unreachable')
  }

  const readBranch = async ({ org, project, name, branch }: AzureRepo & { branch: string }, before: Reading): Promise<Reading> => {
    const site = siteOf({ org, project })
    const git = `${site}/_apis/git/repositories/${part(name)}`
    const prs = (status: string, top: number) => get(`${git}/pullrequests?searchCriteria.status=${status}&searchCriteria.sourceRefName=${part(HEADS + branch)}&$top=${top}&api-version=${VERSION}`)
    const [active, refs] = await Promise.all([prs('active', 20), get(`${git}/refs?filter=${part(`heads/${branch}`)}&api-version=${VERSION}`)])
    // The open one, however many came after it, else the last one.
    const pr = ownPr(active) ?? ownPr(await prs('all', 5))
    // The filter is a prefix: `main` finds `main-old` too.
    const ref = listOf(refs).find(r => r?.name === HEADS + branch)
    const prHead = text(pr?.lastMergeSourceCommit?.commitId)
    // The branch's own head first: it can be ahead of a completed pull request, which outlives a deleted branch.
    const head = text(ref?.objectId) ?? prHead

    /** The builds of `head` on a ref, the last one of each pipeline. */
    const builds = async (of: string, more = '') =>
      listOf(await get(`${site}/_apis/build/builds?branchName=${part(of)}${more}&maxBuildsPerDefinition=1&queryOrder=queueTimeDescending&$top=50&api-version=${VERSION}`)).filter(b => commitOf(b) === head)
    const tested = async () => {
      const found = pr ? await builds(`refs/pull/${pr.pullRequestId}/merge`) : []
      if (!ref || found.length > 0) return found
      // No pull request, or none that a build tests: what the push itself started.
      // Another repository of the project may have a branch of that name. Its id is taken from the ref's address: builds are not found by its name.
      const id = /\/repositories\/([^/?]+)/.exec(String(ref.url))?.[1]
      return builds(HEADS + branch, id ? `&repositoryType=TfsGit&repositoryId=${id}` : '')
    }
    let checks: Reading['checks'] = null
    let status: ForgeStatus = 'ok'
    try {
      if (head !== null) checks = rollupOf((await tested()).map(checkOf))
    } catch (e) {
      // The pull request stands without its builds, which the account may not be allowed to see.
      const why = statusOf(e)
      if (why !== 'not_found') [checks, status] = [before.checks, why]
    }

    const state = PR_STATES[String(pr?.status)] ?? 'open'
    return {
      pr: !pr
        ? null
        : {
            number: pr.pullRequestId,
            title: String(pr.title ?? ''),
            state,
            isDraft: pr.isDraft === true,
            base: String(pr.targetRefName ?? '').replace(HEADS, ''),
            url: `${site}/_git/${part(name)}/pullrequest/${pr.pullRequestId}`,
            head: prHead,
            openedAt: time(pr.creationDate),
            updatedAt: null,
            closedAt: time(pr.closedDate),
            ...(state !== 'open' && ref && head !== prHead ? { hasMoved: true as const } : {}),
          },
      checks,
      status,
    }
  }

  return {
    /** What Azure DevOps says of a branch. A reading that failed keeps the values read before it, under its status. */
    async read(target: AzureRepo & { branch: string }, before: Reading): Promise<Reading> {
      try {
        return await readBranch(target, before)
      } catch (e) {
        const status = statusOf(e)
        return status === 'not_found' ? { pr: null, checks: null, status } : { ...before, status }
      }
    },
    /** What a pull request holds, and the errors of the builds of `jobs`. */
    async pull(repo: AzureRepo, number: number, jobs: readonly string[]): Promise<PullDetails | Refusal> {
      const site = siteOf(repo)
      const git = `${site}/_apis/git/repositories/${part(repo.name)}`
      const web = `${site}/_git/${part(repo.name)}`
      const version = `api-version=${VERSION}`
      try {
        // Its own address gives the whole description: a list cuts it at 400 characters.
        const pr = await get(`${git}/pullrequests/${number}?${version}`)
        const [head, base] = [text(pr?.lastMergeSourceCommit?.commitId), text(pr?.lastMergeTargetCommit?.commitId)]
        const [commits, diff, ...timelines] = await Promise.all([
          get(`${git}/pullrequests/${number}/commits?$top=100&${version}`),
          // Against the commit the two branches share, as the pull request's own page.
          head && base ? get(`${git}/diffs/commits?baseVersion=${base}&baseVersionType=commit&targetVersion=${head}&targetVersionType=commit&diffCommonCommit=true&$top=1000&${version}`) : null,
          // The pull request stands without its builds, which the account may not be allowed to see.
          ...jobs.map(id => get(`${site}/_apis/build/builds/${part(id)}/timeline?${version}`).catch(() => null)),
        ])
        // A renamed file is listed at its old path too.
        const files = (Array.isArray(diff?.changes) ? diff.changes : []).filter((c: any) => !c?.item?.isFolder && text(c?.item?.path) !== null && !/sourceRename/.test(String(c.changeType)))
        const at = (path: string, more = '') => `${web}?path=${part(`/${path}`)}&version=GC${head}${more}`
        return {
          description: String(pr?.description ?? ''),
          commits: listOf(commits).map(c => {
            const [title = '', ...body] = String(c?.comment ?? '').split('\n')
            return { sha: String(c?.commitId ?? ''), title, body: body.join('\n').trim(), at: time(c?.committer?.date ?? c?.author?.date), url: `${web}/commit/${c?.commitId}` }
          }),
          commitCount: listOf(commits).length,
          files: files.slice(0, FILES_KEPT).map((c: any) => {
            const path = String(c.item.path).replace(/^\/+/, '')
            return { path, change: changeOf(c.changeType), added: null, removed: null, url: `${web}/pullrequest/${number}?_a=files&path=${part(`/${path}`)}` }
          }),
          fileCount: files.length,
          added: null,
          removed: null,
          errors: Object.fromEntries(
            jobs.map((id, i) => {
              const errors = failedRecords(timelines[i]).flatMap(errorsOf)
              return [id, toldErrors(errors.map(e => ({ ...e, url: e.path && head ? at(e.path, e.line ? `&line=${e.line}` : '') : null })))]
            }),
          ),
        }
      } catch (e) {
        return statusOf(e)
      }
    },
    /** The log of the step that failed in a build, with its name: the first one that says why, else the first one. Null when none has a log. */
    async log(repo: AzureRepo, build: string): Promise<{ text: string; step: string } | null> {
      const builds = `${siteOf(repo)}/_apis/build/builds/${part(build)}`
      try {
        const records = failedRecords(await get(`${builds}/timeline?api-version=${VERSION}`)).filter(r => r?.log?.id)
        const record = records.find(r => toldErrors(errorsOf(r).map(e => ({ ...e, url: null }))).length > 0) ?? records[0]
        // As text: the same address refuses to give it as JSON for a public project.
        return record ? { text: await get(`${builds}/logs/${record.log.id}?api-version=${VERSION}`, 'text'), step: String(record.name ?? '') } : null
      } catch {
        return null
      }
    },
    /** When Azure DevOps takes requests again (ms), as it said last. */
    pausedUntil: () => pausedUntil,
  }
}

export type Azure = ReturnType<typeof createAzure>
