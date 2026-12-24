// The worktrees and folders of the session's trail, with what git says of
// each. A git reading is kept, and taken again beside the post that found it
// old: after the main thread's turn, and in the places a tool call may have
// changed.

import type { EngineInterface, PluginState } from 'claude-code'

import type { SessionPlace } from './api'

type $ = EngineInterface
type Entry = PluginState['session-trail']['trail']['entries'][number]
type Reading = Pick<SessionPlace, 'name' | 'branch' | 'remote' | 'staged' | 'modified' | 'untracked'> & { at: number }

/** How many places are sent, those written in before those only read: each costs a git status. */
const MAX_PLACES = 12
const GIT_TIMEOUT_MS = 10_000

const readings = new Map<string, Reading>()
const reading = new Set<string>()
/** When every place, and when the places being worked in, may last have changed (ms). */
let turnEndedAt = 0
let toolEndedAt = 0

export async function placesMayHaveChanged($: $, by: 'turn' | 'tool'): Promise<void> {
  const now = await $.clock.now()
  if (by === 'turn') turnEndedAt = now
  else toolEndedAt = now
}

/** The places to show, the current one first; `onRead` runs once a reading taken meanwhile changes them. One not read yet is left out until then. */
export function placesFrom($: $, entries: readonly Entry[], onRead: () => void): SessionPlace[] {
  const chosen = chosenFrom(entries)
  for (const e of chosen) if (isOld(e) && !reading.has(e.path)) void readPlace($, e).then(onRead, () => undefined)
  return chosen.flatMap(e => {
    const r = readings.get(e.path)
    if (r === undefined) return []
    const { at: _, ...facts } = r
    return [{ path: e.path, ...facts, isCurrent: e.active, isWritten: e.writers.length > 0 }]
  })
}

/** The entries sent, of a trail most recent first: the current one leads, the others keep their order. */
export function chosenFrom(entries: readonly Entry[]): Entry[] {
  const rank = (e: Entry) => (e.active ? 0 : e.writers.length > 0 ? 1 : 2)
  const kept = new Set([...entries].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_PLACES))
  return [...entries.filter(e => e.active), ...entries.filter(e => !e.active && kept.has(e))]
}

function isOld(e: Entry): boolean {
  const at = readings.get(e.path)?.at
  return at === undefined || turnEndedAt > at || (toolEndedAt > at && e.lastAt > at)
}

async function readPlace($: $, e: Entry): Promise<void> {
  reading.add(e.path)
  try {
    const at = await $.clock.now()
    if (e.repo === null) {
      // Outside git there is nothing to read but the name.
      readings.set(e.path, { at, name: nameOf(e, null), branch: null, remote: null, staged: 0, modified: 0, untracked: 0 })
      return
    }
    const [copy, counts] = await Promise.all([$.vcs.detect({ path: e.path }).catch(() => null), changes($, e.path)])
    // What git did not tell this time stays as it last did.
    const was = readings.get(e.path)
    const { branch, remote } = copy ?? was ?? { branch: null, remote: null }
    const { staged, modified, untracked } = counts ?? was ?? { staged: null, modified: null, untracked: null }
    readings.set(e.path, { at, name: nameOf(e, remote), branch, remote, staged, modified, untracked })
  } finally {
    reading.delete(e.path)
  }
}

// Null when git did not answer. `$.vcs.status` answers only for the session's own repository, and does not tell staged from modified.
async function changes($: $, path: string) {
  try {
    const r = await $.process.run(['git', '--no-optional-locks', 'status', '--porcelain'], { cwd: path, timeoutMs: GIT_TIMEOUT_MS })
    return r.exitCode === 0 ? countsFrom(String(r.stdout)) : null
  } catch {
    return null
  }
}

/** The files `git status --porcelain` lists, counted; one in conflict counts as modified. */
export function countsFrom(porcelain: string) {
  const codes = porcelain.split(/\r?\n/).map(l => l.slice(0, 2))
  const isConflict = (c: string) => /U|AA|DD/.test(c)
  return {
    staged: codes.filter(c => /^[MTADRC]/.test(c) && !isConflict(c)).length,
    modified: codes.filter(c => /^.[MTADRC]/.test(c) || isConflict(c)).length,
    untracked: codes.filter(c => c === '??').length,
  }
}

/** The repository's name: its remote's, else that of the folder holding its git directory; outside git, the folder's own. */
export function nameOf({ path, repo }: Pick<Entry, 'path' | 'repo'>, remote: string | null): string {
  const last = (parts: string[], back = 1) => parts.filter(Boolean).at(-back) ?? path
  if (remote !== null) return last(remote.split(/[/:\\]/)).replace(/\.git$/, '')
  return repo === null ? last(path.split('/')) : last(repo.split('/'), 2)
}
