// What the views say of a forge: a pull request, its checks, and why nothing
// was read. HTML text only.

import { spent } from '../format'
import { icon } from '../icons'
import type { IconName } from '../icons'
import type { Forge, ForgeStatus, JobState, PlaceChecks, PlacePr } from '../model'
import { spinner, tag } from '../ui'

export const PR: Record<PlacePr['state'] | 'draft', [label: string, color: string, ic: IconName]> = {
  draft: ['Draft', 'var(--mut)', 'git-pull-request-draft'],
  open: ['Open', 'var(--good)', 'git-pull-request'],
  merged: ['Merged', 'var(--s3)', 'git-merge'],
  closed: ['Closed', 'var(--bad)', 'git-pull-request'],
}
export const prOf = (pr: PlacePr) => PR[pr.isDraft && pr.state === 'open' ? 'draft' : pr.state]

export const CHECKS: Record<PlaceChecks['state'], [label: string, color: string]> = { running: ['Running', 'var(--s1)'], passed: ['Passed', 'var(--good)'], failed: ['Failed', 'var(--bad)'], pending: ['Waiting', 'var(--mut)'] }

export const JOB: Record<JobState, [html: string, color: string, label: string]> = {
  passed: [`<span style="color:var(--good)">${icon('check', 13, 2.2)}</span>`, 'var(--good)', 'Passed'],
  running: [spinner('var(--s1)'), 'var(--s1)', 'Running'],
  failed: [`<span style="color:var(--bad)">${icon('x', 13, 2.2)}</span>`, 'var(--bad)', 'Failed'],
  pending: [`<span class="mu">${icon('circle', 13)}</span>`, 'var(--fill)', 'Waiting'],
  skipped: [`<span class="mu">${icon('ban', 13)}</span>`, 'var(--fill)', 'Skipped'],
}

/** What a part of the forge says in place of its value, and how to get it back. */
export const UNREAD: Record<Forge, Record<ForgeStatus, string>> = (() => {
  const any = { ok: 'None for this branch', elsewhere: 'Not on GitHub or Azure DevOps', unresolved: 'SSH host not resolved', reading: 'Reading' }
  return {
    github: { ...any, missing: 'GitHub CLI missing, install gh', signed_out: 'Signed out, run gh auth login', not_found: 'Repository not found', rate_limited: 'GitHub limits the reading for now', unreachable: 'GitHub does not answer' },
    azure: { ...any, missing: 'Azure CLI missing, install az', signed_out: 'Signed out, run az login', not_found: 'Not found with this az account', rate_limited: 'Azure DevOps limits the reading for now', unreachable: 'Azure DevOps does not answer' },
  }
})()

export const lasted = (startedAt: number | null, finishedAt: number | null, now: number) => (startedAt === null ? '' : spent((finishedAt ?? now) - startedAt))
export const passed = (c: PlaceChecks) => c.jobs.filter(j => j.state === 'passed').length
export const total = (c: PlaceChecks) => c.jobs.length + c.moreJobs
/** The job worth naming: the first that failed, else the first that runs. */
export const telling = (c: PlaceChecks) => c.jobs.find(j => j.state === 'failed') ?? c.jobs.find(j => j.state === 'running')

export const failures = (c: PlaceChecks) => c.jobs.filter(j => j.state === 'failed').length

export const checksTag = (c: PlaceChecks) => {
  const [label, color] = CHECKS[c.state]
  return tag(c.state === 'running' ? `${spinner()}${passed(c)} of ${total(c)}` : c.state === 'failed' && failures(c) ? `${failures(c)} failed` : label, color)
}
