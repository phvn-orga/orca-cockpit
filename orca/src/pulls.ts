// Which pull requests are a session's: those of the branches it worked on,
// kept once found, as a worktree goes before its pull request does. Pure.

import type { SessionPlace } from './api'
import type { Place, SessionPull, Unfound } from './model'
import type { Followed } from './sources/forge'

/** A branch the session worked on whose pull request was found. `isOver`: it is merged or closed. */
export type KeptPull = { path: string; name: string; remote: string; branch: string; isOver: boolean }
/** By session; `at` is when it last changed (ms). */
export type Kept = Record<string, { at: number; pulls: KeptPull[] }>

/** How long the pull requests of a session that is not seen again are kept, and how many a session has. */
const KEPT_MS = 30 * 24 * 3_600_000
const PULLS_MAX = 50

/** A place on one branch the session worked on there; `isOwn` when it worked on the branch, rather than only stand on it. */
export type Worked = { place: Followed; isOwn: boolean }

/** Whether git says of a place that it has changes, or that it does not know. */
export const isDirty = (p: SessionPlace) => p.staged === null || !!(p.staged + (p.modified ?? 0) + (p.untracked ?? 0))

/**
 * The branches of a place that are the session's work: those it committed on,
 * and the one checked out when it holds changes of the session. A branch only
 * checked out to be read is not, nor do files git does not track say anything:
 * they follow from one branch to the next. An older session does not tell its commits:
 * one it wrote on counts then.
 */
export const ownBranches = (p: SessionPlace): string[] => {
  const isChanged = p.isWritten && (p.branches === undefined || !!((p.staged ?? 0) + (p.modified ?? 0)))
  return [...new Set([...(p.branch !== null && isChanged ? [p.branch] : []), ...(p.branches ?? [])])]
}

/** Every branch a session worked on, and the one it stands on, in the order of its places; then those kept, whose place left it. */
export const workedOn = (places: readonly SessionPlace[], kept: readonly KeptPull[] = []): Worked[] => {
  const found = new Map<string, Worked>()
  const add = (w: Worked) => {
    const key = `${w.place.remote}\n${w.place.branch}`
    const same = found.get(key)
    if (!same) found.set(key, w)
    else if (w.isOwn) same.isOwn = true
  }
  // The place where a branch is checked out tells more than one where it was, the current one first.
  const there = (p: SessionPlace, branch: string): SessionPlace | undefined => {
    const on = places.filter(o => o.branch === branch && o.remote === p.remote)
    return on.find(o => o.isCurrent) ?? on.find(o => o === p) ?? on[0]
  }
  for (const p of places) {
    const own = ownBranches(p)
    const standing = p.isCurrent && p.branch !== null && !own.includes(p.branch) ? [p.branch] : []
    for (const branch of [...standing, ...own]) {
      const at = there(p, branch)
      const isOver = !at && kept.some(k => k.isOver && k.branch === branch && k.remote === p.remote)
      add({ place: { ...(at ?? p), branch, ...(isOver && { isOver }) }, isOwn: own.includes(branch) })
    }
  }
  for (const { path, name, remote, branch, isOver } of kept)
    if (!found.has(`${remote}\n${branch}`)) add({ place: { path, name, remote, branch, isOver, staged: 0, modified: 0, untracked: 0, isCurrent: false, isWritten: true }, isOwn: true })
  return [...found.values()]
}

/** Merged or closed, and nothing was pushed since. */
export const isOver = ({ pr }: Pick<SessionPull, 'pr'>) => pr.state !== 'open' && !pr.hasMoved

/** The pull requests of `worked`; `read` gives what the forge says of a place, `isHeld` whether a workspace shows it on that branch. */
export const pullsOf = (worked: readonly Worked[], read: (p: SessionPlace) => Place, isHeld: (p: SessionPlace) => boolean): SessionPull[] => {
  const found = new Map<string, SessionPull>()
  for (const { place } of worked) {
    const { name, repo, forge, branch, pr, checks, status } = read(place)
    if (pr === null || repo === null || forge === null || branch === null) continue
    const key = `${repo}@${branch}`
    const same = found.get(key)
    // Two clones of one repository have one pull request.
    found.set(key, { key, name, repo, forge, branch, pr, checks, status: status ?? 'ok', hasWorkspace: same?.hasWorkspace || isHeld(place) })
  }
  const all = [...found.values()]
  return [...all.filter(p => !isOver(p)), ...all.filter(isOver).sort((a, b) => (b.pr.closedAt ?? 0) - (a.pr.closedAt ?? 0))]
}

/** Why no pull request was found on `worked`: what the person can act on first, that one is still read last. */
export const unfoundOf = (worked: readonly Worked[], read: (p: SessionPlace) => Place): Unfound => {
  const said = worked.flatMap(({ place }) => {
    const { forge, status } = read(place)
    return status === null || status === 'ok' ? [] : [{ forge: forge ?? ('github' as const), status }]
  })
  return said.find(s => s.status !== 'reading') ?? said[0] ?? null
}

/** `kept` without what a session kept of a place the person stopped following. */
export const withoutPlace = (kept: Kept, sessionId: string, path: string): Kept => {
  const before = kept[sessionId]
  return before?.pulls.some(p => p.path === path) ? { ...kept, [sessionId]: { ...before, pulls: before.pulls.filter(p => p.path !== path) } } : kept
}

/** `kept` with the pull requests now found on the branches of a session; the same value when nothing changed. */
export const withPulls = (kept: Kept, sessionId: string, worked: readonly Worked[], read: (p: SessionPlace) => Place, now: number): Kept => {
  const before = kept[sessionId]
  const next = new Map((before?.pulls ?? []).map(p => [`${p.remote}\n${p.branch}`, p]))
  for (const { place, isOwn } of worked) {
    if (!isOwn || place.remote === null || place.branch === null) continue
    const { pr } = read(place)
    if (pr) next.set(`${place.remote}\n${place.branch}`, { path: place.path, name: place.name, remote: place.remote, branch: place.branch, isOver: isOver({ pr }) })
  }
  const pulls = [...next.values()].slice(-PULLS_MAX)
  // Written once a day at least, for a session that goes on to be told from one that is gone.
  if (JSON.stringify(pulls) === JSON.stringify(before?.pulls ?? []) && (!before || now - before.at < 24 * 3_600_000)) return kept
  return { ...kept, [sessionId]: { at: now, pulls } }
}

/** What was kept, as the storage gives it back: without what does not read, nor the sessions not seen for a month. */
export const keptFrom = (value: unknown, now: number): Kept => {
  const isPull = (p: any): p is KeptPull => [p?.path, p?.name, p?.remote, p?.branch].every(v => typeof v === 'string') && typeof p.isOver === 'boolean'
  return Object.fromEntries(
    Object.entries((value && typeof value === 'object' ? value : {}) as Record<string, any>).flatMap(([id, s]) =>
      typeof s?.at === 'number' && now - s.at < KEPT_MS && Array.isArray(s.pulls) ? [[id, { at: s.at, pulls: s.pulls.filter(isPull) }]] : [],
    ),
  )
}
