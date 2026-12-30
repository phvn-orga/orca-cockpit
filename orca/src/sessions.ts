// The Claude Code sessions of every workspace, which one the panel shows, and
// what it shows of it. Pure, so the tests cover it.
//
// The panel follows the session the person is in, in the focused workspace,
// unless they picked another, in any workspace: a pick holds until they go to
// another terminal. Two sources say where they are. A session with our
// companion says whether its own terminal has the focus, and when it last
// gained it. For the others there is what Orca shows (./sources/front): the
// terminal in front of each group of tabs, and when each one came there.
// A session's own word is worth more than Orca's, which names a group's first
// terminal while a file or a page is in front of it.
// Before Orca has said, a session that does not say counts as used when it
// was last active: its agent's last change of status, or the start of its
// last turn.

import type { SessionState, TerminalFocus } from './api'
import type { AgentState, AwaitedPrs, Place, SessionChoice, SessionPull, SessionView } from './model'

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
export type Roster = ReadonlyMap<string, { name: string; project: string | null; agents: readonly AgentRow[] }>

/** What the worker keeps of a session that posts to the local API. */
export type Entry = {
  state: SessionState
  /** When the last post arrived (ms). */
  receivedAt: number
  /** The session said it ended (DELETE), and has not posted since. */
  isEnded: boolean
}
export type Entries = ReadonlyMap<string, Entry>

/** The terminals in front of a workspace, one per group of tabs, and when each terminal seen there came (ms), 0 for those of the first reading. */
export type Front = { inFront: readonly string[]; cameAt: ReadonlyMap<string, number> }
/** By workspace, those read so far. */
export type Fronts = ReadonlyMap<string, Front>

/** A pick made in the panel's picker, when, and the workspace that had the focus. */
export type Pick = { sessionId: string; at: number; workspaceId: string }

/** A session with where it runs, which the panel does not need. */
export type Session = SessionChoice & { terminalId: string | null; workspaceId: string }

/** A session Orca no longer lists is dropped from the store once silent for this long. */
export const ENTRY_KEEP_MS = 24 * 3600_000

/** `entries` with `state` posted by `sessionId` at `now`; a session that posts again is no longer ended. */
export const withState = (entries: Entries, sessionId: string, state: SessionState, now: number, roster: Roster): Map<string, Entry> => {
  // A session posts when something changes: one that waits for the person can be silent for days.
  const open = new Set([...roster.values()].flatMap(w => w.agents.map(a => a.sessionId)))
  return new Map([...entries].filter(([id, e]) => open.has(id) || now - e.receivedAt < ENTRY_KEEP_MS)).set(sessionId, { state, receivedAt: now, isEnded: false })
}

/** `entries` with `sessionId` marked ended; a session that never posted stays unknown. */
export const withEnd = (entries: Entries, sessionId: string): Map<string, Entry> => {
  const next = new Map(entries)
  const e = next.get(sessionId)
  if (e) next.set(sessionId, { ...e, isEnded: true })
  return next
}

/** `fronts` with the terminals in front of `workspaceId` read at `now`; the same ones when nothing moved. */
export const withFront = (fronts: Fronts, workspaceId: string, inFront: readonly string[], now: number): Fronts => {
  const last = fronts.get(workspaceId)
  if (last && last.inFront.join() === inFront.join()) return fronts
  const cameAt = new Map(last?.cameAt)
  for (const id of inFront) if (!last?.inFront.includes(id)) cameAt.set(id, last ? now : 0)
  return new Map(fronts).set(workspaceId, { inFront, cameAt })
}

/** Whether only Orca can say if the person is in the terminal of `s`. */
export const isSilent = (s: SessionChoice & { terminalId: string | null }) => s.terminalId !== null && s.focus !== 'focused' && s.focus !== 'blurred'

/** When the person last came to the terminal of `s`, 0 for before anyone looked; null when nobody saw them there. */
const cameTo = (s: Session, front: Front | undefined): number | null => s.focusedAt ?? front?.cameAt.get(s.terminalId ?? '') ?? null

/**
 * Where a session stands among its workspace's, the higher first: the one
 * whose terminal has the focus, then those in front, then those the person
 * was in, the last one first, then the others. One session's activity never
 * passes the terminal the person is in. `lastFocus` is when a session of the
 * workspace last said that it gained the focus: one that says it lacks it and
 * had it before that is not in front, whatever Orca says.
 */
const rank = (s: Session, front: Front | undefined, lastFocus: number): [number, number, number] => {
  const at = cameTo(s, front)
  const rest = [at ?? 0, s.activeAt] as const
  if (s.focus === 'focused') return [3, ...rest]
  if (front?.inFront.includes(s.terminalId ?? '') && (isSilent(s) || (at ?? 0) >= lastFocus)) return [2, ...rest]
  if (at !== null) return [1, ...rest]
  return s.focus === 'blurred' || (front && s.terminalId) ? [0, ...rest] : [1, s.activeAt, 0]
}

type Since = { state: AgentState; stateStartedAt: number }

/**
 * What an agent does and since when: Orca's word, but for a session that only
 * keeps background tasks, which Orca goes on calling `working`.
 */
export const agentStateOf = (a: Since, said: SessionState | undefined): Since =>
  a.state === 'working' && said?.background?.length ? { state: 'done', stateStartedAt: said.idleAt ?? a.stateStartedAt } : { state: a.state, stateStartedAt: a.stateStartedAt }

/** The live Claude Code sessions, those of the focused workspace first, then the one used last. */
export const sessionsOf = (roster: Roster, focused: string, entries: Entries, fronts: Fronts = new Map()): Session[] => {
  const sessions: Session[] = []
  for (const [workspaceId, { name, project, agents }] of roster) {
    for (const a of agents) {
      const e = a.sessionId ? entries.get(a.sessionId) : undefined
      // Orca names Claude Code `claude`; a session that posts to the API is one whatever Orca calls it.
      if (!a.sessionId || e?.isEnded || (a.agent !== 'claude' && !e)) continue
      const { state, stateStartedAt } = agentStateOf(a, e?.state)
      sessions.push({
        sessionId: a.sessionId,
        title: e?.state.title ?? a.title ?? 'Claude Code',
        workspace: name,
        project,
        agentState: state,
        background: e?.state.background ?? [],
        stateStartedAt,
        activeAt: Math.max(a.stateStartedAt, e?.state.turn?.startedAt ?? 0),
        focus: e?.state.focus ?? null,
        focusedAt: e?.state.focusedAt ?? null,
        terminalId: a.terminalId,
        workspaceId,
      })
    }
  }
  const lastFocus = (workspaceId: string) => Math.max(0, ...sessions.map(s => (s.workspaceId === workspaceId && s.focusedAt) || 0))
  const order = new Map(sessions.map(s => [s, [Number(s.workspaceId === focused), ...rank(s, fronts.get(s.workspaceId), lastFocus(s.workspaceId))]]))
  return sessions.sort((a, b) => {
    const [of, than] = [order.get(b)!, order.get(a)!]
    const i = of.findIndex((n, i) => n !== than[i])
    return i < 0 ? 0 : of[i]! - than[i]!
  })
}

/**
 * Whether the person went to the terminal of `s` after `at`: it has the focus
 * and gained it since, or, for a session of the focused workspace that does
 * not say, Orca showed it since or, before Orca has said, it was active
 * since. Losing the focus is no use of a terminal.
 */
const isUsedAfter = (s: Session, at: number, focused: string, front: Front | undefined) => {
  if (s.focus === 'focused') return (s.focusedAt ?? 0) > at
  if (s.focus === 'blurred' || s.workspaceId !== focused) return false
  return (front && s.terminalId ? (cameTo(s, front) ?? 0) : s.activeAt) > at
}

/**
 * The pick that still holds, or null once it is over: its session is gone,
 * another terminal was gone to, or the person left for another workspace than
 * the pick's own. Going to the pick's workspace makes it the one to leave.
 */
export const pickNow = (sessions: readonly Session[], focused: string, pick: Pick | null, fronts: Fronts = new Map()): Pick | null => {
  const picked = pick && sessions.find(s => s.sessionId === pick.sessionId)
  if (!pick || !picked) return null
  if (sessions.some(s => s !== picked && isUsedAfter(s, pick.at, focused, fronts.get(focused)))) return null
  if (focused === pick.workspaceId) return pick
  return focused === picked.workspaceId ? { ...pick, workspaceId: focused } : null
}

/** What the other sources say of a session. */
export type Around = { place: (p: SessionState['places'][number]) => Place; awaited: () => AwaitedPrs; pullsOf: (sessionId: string) => SessionPull[]; unfoundOf: (sessionId: string) => SessionView['unfound']; resourcesOf: (terminalId: string) => SessionView['resources'] }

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
    pulls: around.pullsOf(s.sessionId),
    unfound: around.unfoundOf(s.sessionId),
    awaited: Object.fromEntries((e ? awaitedOf(e.state) : []).flatMap(({ repo, pr }) => (all[`${repo}#${pr}`] ? [[`${repo}#${pr}`, all[`${repo}#${pr}`]]] : []))),
    isManual: !!picked,
  }
}
