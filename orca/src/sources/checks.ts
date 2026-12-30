// What the forges' answers become: a branch's reading, and its checks as one
// rollup, whichever forge ran them. Pure.

import type { ForgeStatus, JobState, PlaceChecks, PlaceJob, PlacePr, PullError, PullLog } from '../model'

export type Reading = { pr: PlacePr | null; checks: PlaceChecks | null; status: ForgeStatus }

/** One check, with the workflow it belongs to when its name alone may repeat. */
export type Check = Omit<PlaceJob, 'id' | 'url'> & { id: string | null; workflow: string | null; url: string | null }

/** The jobs kept of a branch's checks: the panel's message stays small, and its list readable. */
export const JOBS_KEPT = 20

export const time = (v: unknown): number | null => {
  const ms = typeof v === 'string' ? Date.parse(v) : Number.NaN
  return ms > 0 ? ms : null
}
export const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

const RANK: Record<JobState, number> = { failed: 0, running: 1, pending: 2, passed: 3, skipped: 4 }

const stateOf = (jobs: readonly Check[]): PlaceChecks['state'] => {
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
      .map(c => ({
        name: isNamed && c.workflow !== null ? `${c.workflow} / ${c.name}` : c.name,
        state: c.state,
        startedAt: c.startedAt,
        finishedAt: c.finishedAt,
        ...(c.state === 'failed' && c.id !== null && { id: c.id }),
        ...(c.state === 'failed' && c.url !== null && { url: c.url }),
      })),
    moreJobs: checks.length - kept.size + (cut?.unread ?? 0),
  }
}

// ---------------------------------------------------------------------------
// Why a check failed

/** What a runner says of any step that failed: it tells nothing of why. */
const NOTHING = /^(?:Error: )?(?:Process completed with exit code -?\d+|(?:Bash|PowerShell|Cmd\.exe) exited with code '?-?\d+'?|The process '[^']*' failed with exit code -?\d+)\.?$/i

/** The errors that say something, each once: jobs that run the same tool report the same ones. */
export const toldErrors = (errors: readonly PullError[], kept = 20): PullError[] => {
  const told = new Map<string, PullError>()
  for (const e of errors) if (e.message !== '' && !NOTHING.test(e.message)) told.set(JSON.stringify([e.message, e.path, e.line]), e)
  return [...told.values()].slice(0, kept)
}

/** The lines the panel gets of a failed step, and what it keeps of a very long one. */
export const LOG_LINES = 40
const LINE_MAX = 500

/** A log as plain text: without the terminal's codes, the times and the runner's mark on each line. */
const linesOf = (log: string) =>
  log
    .replace(/^\ufeff/, '')
    .replace(/\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007]*\u0007)/g, '')
    .trimEnd()
    .split(/\r?\n/)
    .map(l => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, ''))

const lastStarting = (lines: readonly string[], mark: string) => lines.reduce((last, l, i) => (l.startsWith(mark) ? i : last), -1)

/**
 * The end of the step that failed. A job's log on GitHub holds every step: each
 * starts with a group named `Run …`, and the one that failed ends on its last
 * error. `step` names it when the log is that step's alone.
 */
export const logEnd = (log: string, step: string | null = null): PullLog => {
  let lines = linesOf(log)
  const error = lastStarting(lines, '##[error]')
  let name = step
  if (error >= 0) lines = lines.slice(0, error + 1)
  if (step === null && error >= 0) {
    const start = lastStarting(lines, '##[group]Run ')
    if (start >= 0) {
      name = lines[start]!.slice('##[group]'.length)
      const head = lines.indexOf('##[endgroup]', start)
      lines = lines.slice((head < 0 ? start : head) + 1)
    }
  }
  const said = lines.filter(l => !/^##\[(?:endgroup|section)\]/.test(l)).map(l => l.replace(/^##\[error\]/, 'Error: ').replace(/^##\[\w+\]/, ''))
  return { step: name, lines: said.slice(-LOG_LINES).map(l => (l.length > LINE_MAX ? `${l.slice(0, LINE_MAX)}…` : l)), total: said.length }
}

/** A whole log as the person reads it. */
export const readable = (log: string): string => linesOf(log).join('\n')
