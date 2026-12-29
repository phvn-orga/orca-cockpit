// Azure DevOps's REST API, with the token of the account the Azure CLI is
// signed in with. Reads only. The token stays in memory: it is never logged,
// written nor sent to the panel.

import type { ForgeStatus, JobState, PlacePr } from '../model'
import { runCli } from '../run'
import type { Ran } from '../run'
import { rollupOf, text, time } from './checks'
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

// ---------------------------------------------------------------------------
// The reading

const VERSION = '7.1'
const TIMEOUT_MS = 15_000

/** A refused sign-in answers 401, or leads to the sign-in page: a redirect, a 203, or a page in place of JSON. */
const isSignInRefused = (r: Response) => r.status === 401 || r.status === 203 || (r.status >= 300 && r.status < 400) || (r.ok && !/json/i.test(r.headers.get('content-type') ?? ''))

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

  const get = async (url: string, isRetry = false): Promise<any> => {
    const signedWith = await token()
    let r: Response
    try {
      r = await fetcher(url, { headers: { Authorization: `Bearer ${signedWith}`, Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) })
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
      return get(url, true)
    }
    if (r.status === 403 || r.status === 404) throw new Refused('not_found')
    try {
      if (r.ok) return await r.json()
    } catch {
      // Cut midway: as no answer.
    }
    throw new Refused('unreachable')
  }

  const readBranch = async ({ org, project, name, branch }: AzureRepo & { branch: string }, before: Reading): Promise<Reading> => {
    const part = encodeURIComponent
    const site = `https://dev.azure.com/${part(org)}/${part(project)}`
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
            state,
            isDraft: pr.isDraft === true,
            base: String(pr.targetRefName ?? '').replace(HEADS, ''),
            url: `${site}/_git/${part(name)}/pullrequest/${pr.pullRequestId}`,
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
    /** When Azure DevOps takes requests again (ms), as it said last. */
    pausedUntil: () => pausedUntil,
  }
}

export type Azure = ReturnType<typeof createAzure>
