// The worktrees and folders of the session's trail, with what git says of
// each. A git reading is kept, and taken again beside the post that found it
// old: after the main thread's turn, and in the places a tool call may have
// changed.

import type { EngineInterface, PluginState } from 'claude-code'

import { MAX_BRANCHES, MAX_FILES, type PlaceFile, type SessionPlace, type SessionTemporary } from './api'

type $ = EngineInterface
type Entry = PluginState['session-trail']['trail']['entries'][number]
type Reading = Pick<SessionPlace, 'name' | 'branch' | 'remote' | 'staged' | 'modified' | 'untracked' | 'files' | 'branches'> & { at: number }

/** How many places are sent, those written in before those only read: each costs a git status. */
const MAX_PLACES = 12
const GIT_TIMEOUT_MS = 10_000
/** Past this time or this many untracked files, a new folder counts as one and is not walked. */
const WALK_TIMEOUT_MS = 2_000
export const MAX_UNTRACKED = 1_000
/** How far back git's log of a worktree is read for what the session committed. */
const MAX_MOVES = 500
/** The trail dates a place at the end of the tool call that went there, which can have committed: a call lasts ten minutes at most. */
const CALL_MS = 10 * 60_000
const MAX_TEMPORARY = 100
const MAX_TEMPORARY_FOLDERS = 20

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
    const { at: _, branches, ...facts } = r
    // Outside git the files are the trail's, which changes without a git reading.
    const files = e.repo === null ? writtenIn(e) : facts.files
    return [{ path: e.path, ...facts, ...(files && { files }), ...(branches && { branches: e.writers.length > 0 ? branches : [] }), isCurrent: e.active, isWritten: e.writers.length > 0 }]
  })
}

/** The entries sent, of a trail most recent first: the current one leads, the others keep their order. */
export function chosenFrom(entries: readonly Entry[]): Entry[] {
  const rank = (e: Entry) => (e.active ? 0 : e.writers.length > 0 ? 1 : 2)
  const places = entries.filter(e => e.active || !isScratch(e))
  const kept = new Set([...places].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_PLACES))
  return [...places.filter(e => e.active), ...places.filter(e => !e.active && kept.has(e))]
}

/** A temporary folder is no place to show; a repository cloned in one is, with its branch and pull request. */
const isScratch = (e: Entry) => e.temporary === true && e.repo === null

/** What was written in the temporary folders left out of the places, of a trail most recent first. */
export function temporaryFrom(entries: readonly Entry[]): SessionTemporary {
  const written = entries.filter(e => isScratch(e) && !e.active && e.writers.length > 0)
  return {
    files: written.flatMap(e => e.files ?? []).slice(0, MAX_TEMPORARY),
    folders: written.filter(e => !e.files?.length).map(e => e.path).slice(0, MAX_TEMPORARY_FOLDERS),
  }
}

const writtenIn = (e: Entry): PlaceFile[] =>
  (e.files ?? []).slice(0, MAX_FILES).map(f => ({ path: f.slice(e.path.length).replace(/^[/\\]+/, ''), change: 'written', isStaged: false }))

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
    const [copy, status, moves] = await Promise.all([$.vcs.detect({ path: e.path }).catch(() => null), changes($, e.path), movesOf($, e.path)])
    // What git did not tell this time stays as it last did.
    const was = readings.get(e.path)
    const { branch, remote } = copy ?? was ?? { branch: null, remote: null }
    const { staged, modified, untracked, files } = status ?? was ?? { staged: null, modified: null, untracked: null, files: undefined }
    const branches = moves === null ? (was?.branches ?? []) : committedIn(moves, branch, e.firstAt - CALL_MS)
    readings.set(e.path, { at, name: nameOf(e, remote), branch, remote, staged, modified, untracked, files, branches })
  } finally {
    reading.delete(e.path)
  }
}

// Null when git did not answer. `$.vcs.status` answers only for the session's own repository, and does not tell staged from modified.
async function changes($: $, path: string) {
  // `all` lists the files of a new folder, not the folder.
  const whole = await statusOf($, path, WALK_TIMEOUT_MS, ['--untracked-files=all'])
  return whole && whole.untracked <= MAX_UNTRACKED ? whole : statusOf($, path, GIT_TIMEOUT_MS)
}

async function statusOf($: $, path: string, timeoutMs: number, more: string[] = []) {
  try {
    // `-z` leaves the names as they are.
    const r = await $.process.run(['git', '--no-optional-locks', 'status', '--porcelain', '-z', ...more], { cwd: path, timeoutMs })
    return r.exitCode === 0 && !r.isStdoutTruncated ? statusFrom(String(r.stdout)) : null
  } catch {
    return null
  }
}

/** Git's log of a worktree's `HEAD`, the last move first; null when git did not answer. */
async function movesOf($: $, path: string): Promise<string | null> {
  try {
    const r = await $.process.run(['git', '--no-optional-locks', 'log', '-g', '--date=unix', '--format=%gd %gs', '-n', String(MAX_MOVES), 'HEAD'], { cwd: path, timeoutMs: GIT_TIMEOUT_MS })
    return r.exitCode === 0 && !r.isStdoutTruncated ? String(r.stdout) : null
  } catch {
    return null
  }
}

/**
 * The branches that got commits in a worktree since `since` (ms), the last one
 * first, from git's log of its `HEAD`: a checkout or a pull is no commit.
 * `branch` is the one checked out now.
 */
export function committedIn(moves: string, branch: string | null, since: number): string[] {
  const found = new Set<string>()
  // Read backwards: what a branch was called then, and which one was checked out.
  const names = new Map<string, string>()
  const now = (name: string) => names.get(name) ?? name
  let at = branch
  for (const line of moves.split(/\r?\n/)) {
    const [, seconds, move = ''] = /^HEAD@\{(\d+)\} ?(.*)$/.exec(line) ?? []
    if (seconds === undefined) continue
    if (Number(seconds) * 1000 < since) break
    const renamed = /^Branch: renamed refs\/heads\/(\S+) to refs\/heads\/(\S+)$/.exec(move)
    const left = /^checkout: moving from (\S+) to /.exec(move)?.[1]
    if (renamed) names.set(renamed[1]!, now(renamed[2]!))
    // A commit's own name: no branch was checked out.
    else if (left !== undefined) at = /^[0-9a-f]{40,}$/.test(left) ? null : now(left)
    else if (at !== null && /^(commit|cherry-pick|revert|am)\b|^rebase \((?!start|finish|abort)/.test(move)) found.add(at)
  }
  return [...found].slice(0, MAX_BRANCHES)
}

const CHANGE: Record<string, PlaceFile['change']> = { A: 'added', C: 'added', D: 'deleted', R: 'renamed', M: 'modified', T: 'modified' }

/** What `git status --porcelain -z` lists, counted and named; a file in conflict counts as modified. */
export function statusFrom(porcelain: string) {
  const staged: PlaceFile[] = []
  const modified: PlaceFile[] = []
  const untracked: PlaceFile[] = []
  const fields = porcelain.split('\0')
  for (let i = 0; i < fields.length; i++) {
    const code = fields[i]!.slice(0, 2)
    const path = fields[i]!.slice(3)
    if (path === '') continue
    // A rename or a copy is followed by the path it comes from.
    if (/[RC]/.test(code)) i++
    const [index, tree] = [code[0]!, code[1]!]
    if (code === '??') untracked.push({ path, change: 'untracked', isStaged: false })
    else if (/U|AA|DD/.test(code)) modified.push({ path, change: 'modified', isStaged: false })
    else {
      if (CHANGE[index]) staged.push({ path, change: CHANGE[index], isStaged: true })
      if (CHANGE[tree]) modified.push({ path, change: CHANGE[tree], isStaged: false })
    }
  }
  return {
    staged: staged.length,
    modified: modified.length,
    untracked: untracked.length,
    files: [staged, modified, untracked].flatMap(list => list.slice(0, MAX_FILES)),
  }
}

/** The repository's name: its remote's, else that of the folder holding its git directory; outside git, the folder's own. */
export function nameOf({ path, repo }: Pick<Entry, 'path' | 'repo'>, remote: string | null): string {
  const last = (parts: string[], back = 1) => parts.filter(Boolean).at(-back) ?? path
  if (remote !== null) return last(remote.split(/[/:\\]/)).replace(/\.git$/, '')
  return repo === null ? last(path.split('/')) : last(repo.split('/'), 2)
}
