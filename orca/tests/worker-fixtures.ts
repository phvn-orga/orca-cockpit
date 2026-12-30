// What the worker's tests build on: one plain value of each kind, to change by field.

import type { SessionPlace, SessionState, SessionTopic } from '../src/api'
import type { Place, PlaceChecks, PlacePr, Task } from '../src/model'
import type { AgentRow, Entry, Roster } from '../src/sessions'

export const task = (over: Partial<Task> = {}): Task => ({
  id: '1',
  content: 'Task',
  priority: 1,
  labels: [],
  due: null,
  isRecurring: false,
  description: '',
  recurrence: null,
  projectId: 'inbox',
  sectionId: null,
  parentId: null,
  order: 0,
  ...over,
})

export const state = (over: Partial<SessionState> = {}): SessionState => ({
  workspace: 'raw-w1',
  at: 1,
  title: null,
  model: null,
  effort: null,
  turn: null,
  workMs: 0,
  question: null,
  autoModel: null,
  cache: null,
  topics: [],
  context: { percent: null, tokens: null, window: null, categories: [] },
  usage: null,
  quotas: null,
  places: [],
  coach: null,
  reads: null,
  refusal: null,
  focus: 'unknown',
  focusedAt: null,
  ...over,
})

export const entry = (over: Partial<SessionState> = {}, rest: Partial<Entry> = {}): Entry => ({ state: state(over), receivedAt: 1, isEnded: false, ...rest })

export const topic = (over: Partial<SessionTopic> = {}): SessionTopic => ({
  label: 'Topic',
  state: 'active',
  history: [],
  next: [],
  asks: [],
  model: 'sonnet',
  effort: 'medium',
  waitingOn: null,
  wait: null,
  updatedAt: 1,
  ...over,
})

export const place = (over: Partial<SessionPlace> = {}): SessionPlace => ({
  path: '/w/shop',
  name: 'shop',
  branch: 'feature',
  remote: 'https://github.com/acme/shop.git',
  isCurrent: true,
  isWritten: true,
  staged: 0,
  modified: 0,
  untracked: 0,
  ...over,
})

export const checks = (over: Partial<PlaceChecks> = {}): PlaceChecks => ({ state: 'passed', startedAt: 1, finishedAt: 2, url: 'https://github.com/acme/shop/actions/runs/1', jobs: [], moreJobs: 0, ...over })

export const pr = (over: Partial<PlacePr> = {}): PlacePr => ({ number: 66, title: 'Pay in three parts', state: 'open', isDraft: false, base: 'main', url: `https://github.com/acme/shop/pull/${over.number ?? 66}`, head: null, openedAt: null, updatedAt: null, closedAt: null, ...over })

/** A place no forge says anything of. */
export const unread = (p: SessionPlace): Place => ({ ...p, forge: null, repo: null, pr: null, checks: null, status: null })

export const agent = (sessionId: string | null, over: Partial<AgentRow> = {}): AgentRow => ({
  terminalId: `term-${sessionId}`,
  title: `Agent ${sessionId}`,
  agent: 'claude',
  state: 'working',
  stateStartedAt: 100,
  sessionId,
  ...over,
})

export const roster = (workspaces: Record<string, AgentRow[]>): Roster => new Map(Object.entries(workspaces).map(([id, agents]) => [id, { name: `Name of ${id}`, project: `Project of ${id}`, agents }]))

export const wait = (ms = 0) => new Promise<void>(done => setTimeout(done, ms))

/** Resolves once `isTrue`, or fails after 5 s. */
export const until = async (isTrue: () => boolean, what = 'the condition') => {
  for (const end = Date.now() + 5000; !isTrue(); await wait(5)) if (Date.now() > end) throw new Error(`never happened: ${what}`)
}
