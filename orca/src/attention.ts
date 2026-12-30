// What waits for the person across the sessions of every workspace. Pure.

import type { SessionPlace } from './api'
import { prName } from './format'
import type { Attention, Place } from './model'
import type { Worked } from './pulls'
import { isAnswered } from './replies'
import type { Entries, Session } from './sessions'

const ORDER: Attention['kind'][] = ['question', 'approval', 'checks', 'topic']

/** The jobs that failed, in words: `lint failed on #66`, `lint and 2 more failed on main`. */
const failedOf = (p: Place) => {
  const failed = p.checks!.jobs.filter(j => j.state === 'failed').map(j => j.name)
  const what = failed.length ? failed[0]! + (failed.length > 1 ? ` and ${failed.length - 1} more` : '') : 'Checks'
  return `${what} failed on ${p.pr && !p.pr.hasMoved ? prName(p.forge, p.pr.number) : p.branch}`
}

/** `sessions` are the live ones; `place` gives what the forge says of a place; `worked` the branches a session works on; `isCopied` whether a file opens as a copy in a workspace. */
export const attentionOf = (sessions: readonly Session[], entries: Entries, place: (p: SessionPlace) => Place, worked: (sessionId: string) => readonly Worked[], isCopied: (path: string, workspaceId: string) => boolean = () => false): Attention[] => {
  const found = new Map<string, Attention>()
  const add = (a: Attention) => {
    const same = found.get(a.id)
    if (!same) found.set(a.id, a)
    else if (same.sessionId !== a.sessionId && !same.sharedWith?.includes(a.sessionId)) same.sharedWith = [...(same.sharedWith ?? []), a.sessionId]
  }
  for (const s of sessions) {
    const state = entries.get(s.sessionId)?.state
    const base = { sessionId: s.sessionId, detail: s.workspace, topic: null, url: null, pull: null }
    // A dialog the session cannot put in words, such as a permission, shows in Orca's status only.
    if (state?.question) add({ ...base, id: `question:${s.sessionId}`, kind: 'question', title: state.question.text, at: state.question.at })
    else if (s.agentState === 'blocked' || s.agentState === 'waiting') add({ ...base, id: `question:${s.sessionId}`, kind: 'question', title: s.title, at: s.stateStartedAt })
    for (const r of state?.approvals ?? []) {
      const copies = r.links.flatMap((l, i) => (l.kind === 'file' && isCopied(l.path, s.workspaceId) ? [i] : []))
      add({ ...base, id: `approval:${s.sessionId}:${r.id}`, kind: 'approval', title: r.action, at: r.updatedAt, approval: r, ...(state?.refusal?.request === r.id ? { refusal: state.refusal } : {}), ...(copies.length ? { copies } : {}) })
    }
    for (const t of state?.topics ?? []) {
      if (t.state === 'done' || isAnswered(t) || (t.state !== 'awaiting' && !t.asks.length)) continue
      const asked = t.asks.length ? `${t.asks.length} ${t.asks.length === 1 ? 'answer' : 'answers'} awaited` : 'Awaits you'
      add({ ...base, id: `topic:${s.sessionId}:${t.label}`, kind: 'topic', title: t.label, detail: `${asked} · ${s.workspace}`, at: t.updatedAt, topic: t.label })
    }
    for (const w of worked(s.sessionId)) {
      const p = place(w.place)
      // One already merged or given up waits for nobody, unless it got commits since.
      if (p.checks?.state !== 'failed' || (p.pr && p.pr.state !== 'open' && !p.pr.hasMoved)) continue
      // Two sessions on one branch wait for one fix, in two clones by different remotes too.
      add({ ...base, id: `checks:${p.repo ?? p.path}:${p.branch}`, kind: 'checks', title: failedOf(p), at: p.checks.finishedAt, url: p.checks.url, pull: p.pr && p.repo ? `${p.repo}@${p.branch}` : null })
    }
  }
  return [...found.values()].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (a.at ?? 0) - (b.at ?? 0))
}
