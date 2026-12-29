// What the forges' answers become: a branch's reading, and its checks as one
// rollup, whichever forge ran them. Pure.

import type { ForgeStatus, JobState, PlaceChecks, PlaceJob, PlacePr } from '../model'

export type Reading = { pr: PlacePr | null; checks: PlaceChecks | null; status: ForgeStatus }

/** One check, with the workflow it belongs to when its name alone may repeat. */
export type Check = PlaceJob & { workflow: string | null; url: string | null }

/** The jobs kept of a branch's checks: the panel's message stays small, and its list readable. */
export const JOBS_KEPT = 20

export const time = (v: unknown): number | null => {
  const ms = typeof v === 'string' ? Date.parse(v) : Number.NaN
  return ms > 0 ? ms : null
}
export const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

const RANK: Record<JobState, number> = { failed: 0, running: 1, pending: 2, passed: 3, skipped: 4 }

const stateOf = (jobs: readonly PlaceJob[]): PlaceChecks['state'] => {
  const has = (state: JobState) => jobs.some(j => j.state === state)
  if (has('failed')) return 'failed'
  // Between two jobs of a pipeline nothing runs, and the pipeline does.
  if (has('running') || (has('pending') && has('passed'))) return 'running'
  return has('pending') ? 'pending' : 'passed'
}

/** `checks` as one; null when there are none. `cut` is for a list the forge did not give whole: how many it left out, and its own verdict. */
export const rollupOf = (checks: readonly Check[], cut?: { unread: number; state: PlaceChecks['state'] }): PlaceChecks | null => {
  if (checks.length === 0) return null
  const state = cut?.state ?? stateOf(checks)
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
    moreJobs: checks.length - kept.size + (cut?.unread ?? 0),
  }
}
