// What the focused workspace is for: the issue Orca linked to it, and its
// sub-issues when it is an epic. Orca gives the link, GitHub the rest.

import type { Work, WorkItem } from '../model'
import { orcaCli, runCli } from '../run'
import type { Ran } from '../run'
import { after, askGithub, repoOfRemote } from './github'
import type { Answer, Ask, GithubRepo } from './github'

/** An issue moves by hand, a few times a day. */
export const WORK_MS = 60_000

type Issue = GithubRepo & { number: number }

/**
 * The GitHub issue `orca-ide reference list --json` gives for a workspace:
 * the selected one, else the first. Null without one, undefined when Orca
 * did not say.
 */
export const issueOf = (ran: Pick<Ran, 'stdout'>): Issue | null | undefined => {
  let answer: any
  try {
    answer = JSON.parse(ran.stdout)
  } catch {
    return undefined
  }
  if (answer?.ok !== true) return answer?.error?.code === 'selector_not_found' ? null : undefined
  const issues: any[] = (Array.isArray(answer.result?.references) ? answer.result.references : []).filter((r: any) => r?.provider === 'github' && r?.type === 'issue')
  const issue = issues.find(r => r.selected === true) ?? issues[0]
  const m = /^(https:\/\/github\.com\/[^/]+\/[^/]+)\/issues\/(\d+)/.exec(String(issue?.url ?? ''))
  const repo = m === null ? null : repoOfRemote(m[1] as string)
  return repo === null ? null : { ...repo, number: Number(m?.[2]) }
}

/** The query, with the issues' cards on their projects when the account may read them (the `read:project` scope). */
const queryFor = (hasCards: boolean) => `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { issue(number: $number) { ...Item subIssues(first: 100) { nodes { ...Item } } } }
}
fragment Item on Issue {
  title number url state repository { nameWithOwner }
  closedByPullRequestsReferences(first: 10, includeClosedPrs: false) { nodes { state } }
  ${hasCards ? 'projectItems(first: 10) { nodes { fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } } }' : ''}
}`

const itemOf = (issue: any): WorkItem => {
  const isStarted =
    issue.projectItems?.nodes?.some((c: any) => /^in progress$/i.test(c?.fieldValueByName?.name ?? '')) ||
    issue.closedByPullRequestsReferences?.nodes?.some((p: any) => p?.state === 'OPEN')
  return {
    title: String(issue.title ?? ''),
    repo: String(issue.repository?.nameWithOwner ?? ''),
    number: Number(issue.number),
    url: String(issue.url ?? ''),
    state: issue.state === 'CLOSED' ? 'done' : isStarted ? 'progress' : 'todo',
  }
}

/** The issue with its sub-issues, in their order; null when the account cannot see it, undefined when GitHub did not say. */
export const workOf = (answer: Answer): Work | null | undefined => {
  if (answer.status !== 'ok') return undefined
  const issue = answer.data?.repository?.issue
  if (!issue) return answer.errors.some(e => e.type === 'NOT_FOUND') ? null : undefined
  // A sub-issue in a repository the account cannot see comes as null.
  const children: any[] = (Array.isArray(issue.subIssues?.nodes) ? issue.subIssues.nodes : []).filter(Boolean)
  return { ...itemOf(issue), children: children.map(itemOf) }
}

/** The references Orca holds for a workspace. `workspaceId` is what its plugin API gives, which its CLI takes as it is. */
const readReferences = (workspaceId: string) => runCli(orcaCli(), ['reference', 'list', '--worktree', workspaceId, '--json'])

/** Follows the focused workspace's work, and calls `onChange` when it is another one or it moved. */
export function createWork(onChange: (work: Work | null) => void, ask: Ask = askGithub, references: (workspaceId: string) => Promise<Pick<Ran, 'stdout'>> = readReferences) {
  /** The last work read of each workspace, shown at once when it comes back to the front. */
  const known = new Map<string, Work | null>()
  let workspace: string | null = null
  let told: string = JSON.stringify(null)
  let hasCards = true
  let cancel = () => {}

  const tell = (work: Work | null) => {
    const next = JSON.stringify(work)
    if (next === told) return
    told = next
    onChange(work)
  }

  const readWork = async (id: string): Promise<Work | null | undefined> => {
    const issue = issueOf(await references(id))
    if (!issue) return issue
    const answer = await ask(queryFor(hasCards), issue)
    if (!answer.isScopeMissing || !hasCards) return workOf(answer)
    hasCards = false
    return workOf(await ask(queryFor(false), issue))
  }

  const read = async (id: string) => {
    const work = await readWork(id)
    // The person may have left the workspace meanwhile, and come back: the newest reading goes on.
    if (work !== undefined) known.set(id, work)
    if (workspace !== id) return
    if (work !== undefined) tell(work)
    cancel()
    cancel = after(WORK_MS, () => void read(id))
  }

  return {
    follow(workspaceId: string | null) {
      if (workspaceId === workspace) return
      workspace = workspaceId
      cancel()
      tell((workspaceId !== null && known.get(workspaceId)) || null)
      if (workspaceId !== null) void read(workspaceId)
    },
    stop() {
      workspace = null
      cancel()
    },
  }
}
