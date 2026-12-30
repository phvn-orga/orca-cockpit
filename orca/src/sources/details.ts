// What a pull request holds, and why its checks failed. Read when the person
// opens it, not with the branches (./forge), which are read again and again.

import { createHash } from 'node:crypto'

import type { ForgeStatus, PullDetails, PullError, PullFile, SessionPull } from '../model'
import { runCli } from '../run'
import { createAzure } from './azure'
import type { Azure, AzureRepo } from './azure'
import { text, time, toldErrors } from './checks'
import { askGithub } from './github'
import type { Ask } from './github'

/** Of a pull request, what is needed to read it. */
export type PullRef = Pick<SessionPull, 'forge' | 'repo' | 'pr' | 'checks'>

// ---------------------------------------------------------------------------
// GitHub

const QUERY = `query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) {
  body additions deletions changedFiles headRefOid url
  commits(last: 100) { totalCount nodes { commit { oid messageHeadline messageBody committedDate url } } }
  files(first: 100) { nodes { path additions deletions changeType } }
  head: commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
    ... on CheckRun { databaseId conclusion annotations(first: 20) { nodes { path message annotationLevel location { start { line } } } } }
  } } } } } }
} } }`

const CHANGES: Record<string, PullFile['change']> = { ADDED: 'added', COPIED: 'added', DELETED: 'deleted', RENAMED: 'renamed' }

const list = (v: any): any[] => (Array.isArray(v?.nodes) ? v.nodes : [])

/** GitHub's answer to `QUERY`; null when it knows no such pull request. */
export const detailsOf = (data: any, repo: string): PullDetails | null => {
  const pr = data?.repository?.pullRequest
  if (!pr) return null
  const errorsOf = (check: any): PullError[] =>
    list(check.annotations)
      .filter(a => a?.annotationLevel === 'FAILURE')
      .map(a => {
        const line = Number(a.location?.start?.line) || null
        // An error of the workflow itself is placed in the folder of the workflows.
        const path = a.path === '.github' ? null : text(a.path)
        return { message: String(a.message ?? '').trim(), path, line, url: path && `https://github.com/${repo}/blob/${pr.headRefOid}/${path.split('/').map(encodeURIComponent).join('/')}${line ? `#L${line}` : ''}` }
      })
  return {
    description: String(pr.body ?? ''),
    commits: list(pr.commits)
      .map(({ commit: c }) => ({ sha: String(c?.oid ?? ''), title: String(c?.messageHeadline ?? ''), body: String(c?.messageBody ?? '').trim(), at: time(c?.committedDate), url: String(c?.url ?? '') }))
      .reverse(),
    commitCount: Number(pr.commits?.totalCount) || 0,
    files: list(pr.files).map(f => ({
      path: String(f.path),
      change: CHANGES[String(f.changeType)] ?? 'modified',
      added: Number(f.additions) || 0,
      removed: Number(f.deletions) || 0,
      url: `${pr.url}/files#diff-${createHash('sha256').update(String(f.path)).digest('hex')}`,
    })),
    fileCount: Number(pr.changedFiles) || 0,
    added: Number(pr.additions) || 0,
    removed: Number(pr.deletions) || 0,
    errors: Object.fromEntries(
      list(pr.head?.nodes?.[0]?.commit?.statusCheckRollup?.contexts)
        .filter(c => c?.databaseId && !['SUCCESS', 'SKIPPED', 'NEUTRAL', null, undefined].includes(c.conclusion))
        .map(c => [String(c.databaseId), toldErrors(errorsOf(c))]),
    ),
  }
}

// ---------------------------------------------------------------------------
// Either forge

/** A log is several MB at most; a slow network takes its time over it. Twice this stays under what the panel waits. */
const LOG_TIMEOUT_MS = 55_000
/** The logs kept: the panel shows the end of one, then the person opens the whole of it. */
const LOGS_KEPT = 4

const azureRepo = (repo: string): AzureRepo => {
  const [org = '', project = '', name = ''] = repo.split('/')
  return { org, project, name }
}

export function createDetails({ ask = askGithub, run = runCli, azure = createAzure() }: { ask?: Ask; run?: typeof runCli; azure?: Azure } = {}) {
  const logs = new Map<string, { text: string; step: string | null }>()

  const githubLog = async (repo: string, job: string) => {
    const args = ['api', `repos/${repo}/actions/jobs/${job}/logs`]
    const ran = await run('gh', args, { timeoutMs: LOG_TIMEOUT_MS })
    // From 2.108 on, gh refuses to print the terminal's codes a log holds unless it is told to; an older one does not know the option.
    const said = ran.code !== 0 && ran.stderr.includes('--allow-escape-sequences') ? await run('gh', [...args, '--allow-escape-sequences'], { timeoutMs: LOG_TIMEOUT_MS }) : ran
    return said.code === 0 ? { text: said.stdout, step: null } : null
  }

  return {
    /** What the pull request holds, else why it could not be read. */
    async read({ forge, repo, pr, checks }: PullRef): Promise<PullDetails | Exclude<ForgeStatus, 'ok'>> {
      const failed = (checks?.jobs ?? []).flatMap(j => j.id ?? [])
      if (forge === 'azure') return azure.pull(azureRepo(repo), pr.number, failed)
      const [owner = '', name = ''] = repo.split('/')
      const answer = await ask(QUERY, { owner, name, number: pr.number })
      return answer.status === 'ok' ? (detailsOf(answer.data, repo) ?? 'not_found') : answer.status
    },
    /** The log of a failed check, by its `id`: the whole job's on GitHub, the failed step's, which it names, on Azure DevOps. Null when the forge has none, as for a check another service runs. */
    async log({ forge, repo, checks }: PullRef, job: string): Promise<{ text: string; step: string | null } | null> {
      // A build run again on Azure DevOps keeps its id.
      const key = `${forge}:${repo}:${job}:${checks?.jobs.find(j => j.id === job)?.finishedAt}`
      const known = logs.get(key)
      if (known) return known
      const log = await (forge === 'azure' ? azure.log(azureRepo(repo), job) : githubLog(repo, job))
      if (log === null) return null
      logs.set(key, log)
      for (const old of [...logs.keys()].slice(0, -LOGS_KEPT)) logs.delete(old)
      return log
    },
  }
}

export type Details = ReturnType<typeof createDetails>
