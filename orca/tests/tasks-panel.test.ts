import { assert, test } from 'orca/testing'

import type { SessionCoach } from '../src/api'
import { EMPTY_LIVE, EMPTY_TODO } from '../src/model'
import type { Live, Task, Todo } from '../src/model'
import { createTasksPanel } from '../src/tasks-panel'
import { ACCOUNT, NOW, TODAY, task } from './tasks-fixture'

/** The tab over a reading of Todoist and a session whose coach blocks these ids. */
const panel = (tasks: Task[] | null, blocking: string[] = [], over: Partial<Todo> = {}) => {
  const coach: SessionCoach = { blocking: blocking.map(id => ({ id, title: id, since: null, rule: 'timed' })), readAt: null, pausedUntil: null, isFree: false, block: 'timed', except: '' }
  const session = { isEnded: false, state: { coach } } as unknown as Live['session']
  const todo: Todo = { ...EMPTY_TODO, status: 'ok', projects: [...ACCOUNT.projects], tasks, ...over }
  const shown: string[] = []
  const tab = createTasksPanel({
    live: () => ({ ...EMPTY_LIVE, session }),
    todo: () => todo,
    now: () => NOW,
    draw: () => {},
    drawNow: () => {},
    toast: () => {},
    act: async () => ({ ok: true }),
    float: () => () => {},
    show: (to, selector) => shown.push(`${to} ${selector ?? ''}`),
  })
  return { tab, shown }
}

const LATE = task({ id: 'late', content: 'Mow the lawn', due: '2026-09-14' })
const OLD = task({ id: 'old', due: '2026-09-15' })
const NOW_DUE = task({ id: 'now', content: 'Feed the cat', due: `${TODAY}T18:00:00` })

test('what blocks and what is late need the person, each task once', () => {
  const needs = (tasks: Task[], blocking: string[]) => panel(tasks, blocking).tab.needs().map(n => [n.title, n.detail, n.button].join(' | '))
  assert.deepEqual(needs([LATE, OLD, NOW_DUE], ['now']), ['Feed the cat | Blocks your prompts | Done', '2 more tasks late | Oldest is 2 days overdue | Show'])
  assert.deepEqual(needs([LATE, OLD, NOW_DUE], ['now', 'late']), ['2 tasks block your prompts | Mow the lawn, and 1 more | Show', '1 more task late | Oldest is 1 day overdue | Show'])
  assert.deepEqual(needs([OLD], []), ['1 task late | Oldest is 1 day overdue | Show'])
  assert.deepEqual(needs([NOW_DUE], []), [])
})

test('showing what is late unfolds its band', () => {
  const { tab, shown } = panel([OLD])
  tab.restore({ folded: ['g-late', 'p-admin', 3] })
  assert.ok(!tab.html().includes('data-f="t-old"'))
  tab.needs()[0]!.run()
  assert.deepEqual(shown, ['tasks [data-f="t-old"]'])
  assert.ok(tab.html().includes('data-f="t-old"'))
  assert.deepEqual(tab.save(), { folded: ['p-admin'] })
  // Nothing kept yet, or something else than what it saves.
  tab.restore(null)
  assert.deepEqual(tab.save(), { folded: ['p-admin'] })
})

test('a link to a task opens what hides it', () => {
  const FILED = task({ id: 'filed', projectId: 'admin' })
  const { tab, shown } = panel([OLD, FILED])
  tab.restore({ folded: ['g-late', 'p-admin', 'p-home'] })
  tab.reveal('filed')
  assert.ok(tab.html().includes('data-f="t-filed"'))
  tab.reveal('old')
  assert.ok(tab.html().includes('data-f="t-old"'))
  assert.deepEqual(tab.save(), { folded: ['p-home'] })
  // One that is gone from Todoist still leads to the tab.
  tab.reveal('gone')
  assert.deepEqual(shown, ['filed', 'old', 'gone'].map(id => `tasks [data-f="t-${id}"]`))
})

test('says why there is no task, and how to get them', () => {
  const says = (status: Todo['status']) => panel(null, [], { status }).tab.html()
  assert.match(says('reading'), /Reading/)
  assert.match(says('no_token'), /Connect Todoist.*api-token/)
  assert.match(says('refused'), /refuses the token.*api-token/)
  assert.match(says('unreachable'), /does not answer/)
  const { tab } = panel(null, [], { status: 'no_token' })
  assert.deepEqual([tab.badge(), tab.needs()], [null, []])
  assert.equal(panel([]).tab.badge(), 0)
})

test('keeps the tasks last read when Todoist stops answering, with their age', () => {
  const html = panel([OLD], [], { status: 'unreachable', tasksAt: NOW - 5 * 60_000 }).tab.html()
  assert.ok(html.includes('data-f="t-old"') && html.includes('Todoist does not answer. Read 5 min ago.'))
  assert.ok(!panel([OLD], [], { tasksAt: NOW - 5 * 60_000 }).tab.html().includes(' ago'))
})
