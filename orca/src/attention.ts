// What waits for the person across the sessions of every workspace. Pure.

import type { SessionPlace } from './api'
import { isMarkdown } from './approvals'
import { isIn } from './files'
import type { Attention, Place } from './model'
import { isAnswered } from './replies'
import type { Entries, Session } from './sessions'

const ORDER: Attention['kind'][] = ['question', 'approval', 'checks', 'topic']

/** The jobs that failed, in words: `lint failed on #66`, `lint and 2 more failed on main`. */
const failedOf = (p: Place) => {
  const failed = p.checks!.jobs.filter(j => j.state === 'failed').map(j => j.name)
  const what = failed.length ? failed[0]! + (failed.length > 1 ? ` and ${failed.length - 1} more` : '') : 'Checks'
  return `${what} failed on ${p.pr && !p.pr.hasMoved ? `#${p.pr.number}` : p.branch}`
}

/** `sessions` are the live ones; `place` gives what the forge says of a place; `folders` the folder of each workspace of this machine. */
export const attentionOf = (sessions: readonly Session[], entries: Entries, place: (p: SessionPlace) => Place, folders: ReadonlyMap<string, string> = new Map()): Attention[] => {
  const found = new Map<string, Attention>()
  const add = (a: Attention) => void (found.has(a.id) || found.set(a.id, a))
  for (const s of sessions) {
    const state = entries.get(s.sessionId)?.state
    const folder = folders.get(s.workspaceId)
    const base = { sessionId: s.sessionId, detail: s.workspace, topic: null, url: null }
    // A dialog the session cannot put in words, such as a permission, shows in Orca's status only.
    if (state?.question) add({ ...base, id: `question:${s.sessionId}`, kind: 'question', title: state.question.text, at: state.question.at })
    else if (s.agentState === 'blocked' || s.agentState === 'waiting') add({ ...base, id: `question:${s.sessionId}`, kind: 'question', title: s.title, at: s.stateStartedAt })
    for (const r of state?.approvals ?? []) {
      const copies = folder ? r.links.flatMap((l, i) => (l.kind === 'file' && isMarkdown(l.path) && !isIn(l.path, folder) ? [i] : [])) : []
      add({ ...base, id: `approval:${s.sessionId}:${r.id}`, kind: 'approval', title: r.action, at: r.updatedAt, approval: r, ...(state?.refusal?.request === r.id ? { refusal: state.refusal } : {}), ...(copies.length ? { copies } : {}) })
    }
    for (const t of state?.topics ?? []) {
      if (t.state === 'done' || isAnswered(t) || (t.state !== 'awaiting' && !t.asks.length)) continue
      const asked = t.asks.length ? `${t.asks.length} ${t.asks.length === 1 ? 'answer' : 'answers'} awaited` : 'Awaits you'
      add({ ...base, id: `topic:${s.sessionId}:${t.label}`, kind: 'topic', title: t.label, detail: `${asked} · ${s.workspace}`, at: t.updatedAt, topic: t.label })
    }
    for (const raw of state?.places ?? []) {
      // A branch the session only read is not its work, nor is one already merged or given up,
      // unless it got commits since.
      if (!raw.isWritten && !raw.isCurrent) continue
      const p = place(raw)
      if (p.checks?.state !== 'failed' || (p.pr && p.pr.state !== 'open' && !p.pr.hasMoved)) continue
      // Two sessions on one branch wait for one fix, in two clones by different remotes too.
      add({ ...base, id: `checks:${p.repo ?? p.path}:${p.branch}`, kind: 'checks', title: failedOf(p), at: p.checks.finishedAt, url: p.checks.url })
    }
  }
  return [...found.values()].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (a.at ?? 0) - (b.at ?? 0))
}
