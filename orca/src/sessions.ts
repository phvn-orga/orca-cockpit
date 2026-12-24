// The Claude Code sessions of every workspace, which one the panel shows, and
// what it shows of it. Pure, so the tests cover it.
//
// Orca tells a plugin which workspace is focused, not which terminal. Each
// session says whether its own terminal has the focus, and when it last
// gained it: the panel follows the session of the focused workspace whose
// terminal has it, else the one that gained it last, unless the person picked
// another, in any workspace, and a pick holds until another terminal gains
// the focus.
// A session that does not say (a terminal that reports no focus, or one
// started in the tab in front, which hears of the focus only once it changes)
// counts as used when it was last active: its agent's last change of status,
// or the start of its last turn. One that says its terminal is without the
// focus and cannot date it comes after the others.

import type { SessionState, TerminalFocus } from './api'
import type { AgentState, AwaitedPrs, Place, SessionChoice, SessionView } from './model'

/** An agent of a workspace, as Orca's `agents.list` gives it. */
export type AgentRow = {
  terminalId: string | null
  title: string | null
  agent: string | null
  state: AgentState
  stateStartedAt: number
  sessionId?: string | null
}

/** The workspaces that run agents, by the id Orca's `workspace.list` gives them. */
export type Roster = ReadonlyMap<string, { name: string; agents: readonly AgentRow[] }>

/** What the worker keeps of a session that posts to the local API. */
export type Entry = {
  state: SessionState
  /** When the last post arrived (ms). */
  receivedAt: number
  /** The session said it ended (DELETE), and has not posted since. */
  isEnded: boolean
}
export type Entries = ReadonlyMap<string, Entry>

/** A pick made in the panel's picker, when, and the workspace that had the focus. */
export type Pick = { sessionId: string; at: number; workspaceId: string }

/** A session with where it runs, which the panel does not need. */
export type Session = SessionChoice & { terminalId: string | null; workspaceId: string }

/** A session silent for this long is dropped from the store. */
export const ENTRY_KEEP_MS = 24 * 3600_000

/** `entries` with `state` posted by `sessionId` at `now`; a session that posts again is no longer ended. */
export const withState = (entries: Entries, sessionId: string, state: SessionState, now: number): Map<string, Entry> =>
  new Map([...entries].filter(([, e]) => now - e.receivedAt < ENTRY_KEEP_MS)).set(sessionId, { state, receivedAt: now, isEnded: false })

/** `entries` with `sessionId` marked ended; a session that never posted stays unknown. */
export const withEnd = (entries: Entries, sessionId: string): Map<string, Entry> => {
  const next = new Map(entries)
  const e = next.get(sessionId)
  if (e) next.set(sessionId, { ...e, isEnded: true })
  return next
}

/**
 * Where a session stands among the others, the higher first: the one whose
 * terminal has the focus, then those used last (the terminal's last gain of
 * the focus, or the last activity of a session that does not say), then
 * those whose terminal is without the focus since nobody knows when. One
 * session's activity never passes the terminal the person is in.
 */
const rank = (c: SessionChoice): [number, number] => {
  if (c.focus === 'focused') return [2, c.focusedAt ?? c.activeAt]
  if (c.focus === 'blurred' && c.focusedAt === null) return [0, c.activeAt]
  return [1, c.focusedAt ?? c.activeAt]
}

/** The live Claude Code sessions, those of the focused workspace first, then the one used last. */
export const sessionsOf = (roster: Roster, focused: string, entries: Entries): Session[] => {
  const sessions: Session[] = []
  for (const [workspaceId, { name, agents }] of roster) {
    for (const a of agents) {
      const e = a.sessionId ? entries.get(a.sessionId) : undefined
      // Orca names Claude Code `claude`; a session that posts to the API is one whatever Orca calls it.
      if (!a.sessionId || e?.isEnded || (a.agent !== 'claude' && !e)) continue
      sessions.push({
        sessionId: a.sessionId,
        title: e?.state.title ?? a.title ?? 'Claude Code',
        workspace: name,
        agentState: a.state,
        stateStartedAt: a.stateStartedAt,
        activeAt: Math.max(a.stateStartedAt, e?.state.turn?.startedAt ?? 0),
        focus: e?.state.focus ?? null,
        focusedAt: e?.state.focusedAt ?? null,
        terminalId: a.terminalId,
        workspaceId,
      })
    }
  }
  const isHere = (s: Session) => Number(s.workspaceId === focused)
  return sessions.sort((a, b) => isHere(b) - isHere(a) || rank(b)[0] - rank(a)[0] || rank(b)[1] - rank(a)[1])
}

/**
 * Whether the person went to the terminal of `s` after `at`: it has the focus
 * and gained it since, or, in the focused workspace, a session that does not
 * say was active since. Losing the focus is no use of a terminal.
 */
const isUsedAfter = (s: Session, at: number, focused: string) =>
  s.focus === 'focused' ? (s.focusedAt ?? 0) > at : s.focus !== 'blurred' && s.workspaceId === focused && s.activeAt > at

/**
 * The pick that still holds, or null once it is over: its session is gone,
 * another terminal was gone to, or the person left for another workspace than
 * the pick's own. Going to the pick's workspace makes it the one to leave.
 */
export const pickNow = (sessions: readonly Session[], focused: string, pick: Pick | null): Pick | null => {
  const picked = pick && sessions.find(s => s.sessionId === pick.sessionId)
  if (!pick || !picked) return null
  if (sessions.some(s => s !== picked && isUsedAfter(s, pick.at, focused))) return null
  if (focused === pick.workspaceId) return pick
  return focused === picked.workspaceId ? { ...pick, workspaceId: focused } : null
}

/** What the other sources say of a session. */
export type Around = { place: (p: SessionState['places'][number]) => Place; awaited: () => AwaitedPrs; resourcesOf: (terminalId: string) => SessionView['resources'] }

/** The pull requests the topics of a session wait on. */
export const awaitedOf = (state: SessionState): { repo: string; pr: number }[] =>
  state.topics.flatMap(t => (t.state === 'waiting' && (t.wait?.kind === 'ci' || t.wait?.kind === 'review') ? [{ repo: t.wait.repo, pr: t.wait.pr }] : []))

/**
 * What the panel shows: the pick, else the session of the focused workspace
 * used last. `sessions` as `sessionsOf` orders them. When the workspace has
 * none left, `last`, which it showed before, stays, marked ended.
 */
export const viewOf = (sessions: readonly Session[], focused: string, pick: Pick | null, entries: Entries, last: SessionView | null, around: Around): SessionView | null => {
  const picked = pick && sessions.find(s => s.sessionId === pick.sessionId)
  const s = picked || (sessions[0]?.workspaceId === focused ? sessions[0] : null)
  if (!s) return last && { ...last, isEnded: true, isManual: false, resources: null }
  const e = entries.get(s.sessionId)
  const all = around.awaited()
  const { workspaceId: _, ...choice } = s
  return {
    ...choice,
    isEnded: false,
    state: e?.state ?? null,
    receivedAt: e?.receivedAt ?? null,
    resources: s.terminalId ? around.resourcesOf(s.terminalId) : null,
    places: e?.state.places.map(around.place) ?? [],
    awaited: Object.fromEntries((e ? awaitedOf(e.state) : []).flatMap(({ repo, pr }) => (all[`${repo}#${pr}`] ? [[`${repo}#${pr}`, all[`${repo}#${pr}`]]] : []))),
    isManual: !!picked,
  }
}
