import { assert, test } from 'orca/testing'

import type { SessionCoach } from '../src/api'
import { draftOf, newDraft } from '../src/compose'
import type { Task } from '../src/model'
import { bandsOf } from '../src/today'
import type { Menu, TasksData, TasksUi } from '../src/view/tasks'
import { anchorOf, backlogView, dateMenu, labelMenu, openCount, priorityMenu, projectMenu, todayView } from '../src/view/tasks'
import { sendMenu } from '../src/view/send'
import { ACCOUNT, NOW, TODAY, task } from './tasks-fixture'

const coach: SessionCoach = { blocking: [], readAt: null, pausedUntil: null, isFree: false, block: 'timed', except: '' }
const data = (tasks: Task[], over: Partial<TasksData> = {}): TasksData => ({ account: ACCOUNT, bands: bandsOf(tasks, NOW), blocking: [], paused: [], sent: [], coach, pausing: undefined, more: 0, status: 'ok', readAt: NOW, now: NOW, ...over })
const ui = (over: Partial<TasksUi> = {}): TasksUi => ({ view: 'today', folded: new Set(), label: null, adding: null, editing: new Map(), menu: null, done: new Set(), ...over })
const menu = (over: Partial<Menu> = {}): Menu => ({ kind: 'date', to: { card: 'new' }, month: '2026-09-01', text: '', targets: null, agentType: null, ...over })
const fields = { projectId: 'inbox', sectionId: '', labels: [] as string[], priority: 1, date: '', time: '', recurrence: '' }
/** The names of the elements drawn, in order. */
const names = (html: string, of = 't-') => [...html.matchAll(/data-f="([^"]+)"/g)].map(m => m[1]!).filter(n => n.startsWith(of))
/** The text of the options, and whether each is the chosen one. */
const chosen = (html: string) => [...html.matchAll(/<button class="op[^>]*aria-(?:current|checked)="true"[^>]*>.*?<span>([^<]*)/g)].map(m => m[1])

const TASKS = [
  task({ id: 'late', due: '2026-09-14', priority: 4 }),
  task({ id: 'now', due: TODAY, description: 'Line one\nLine two', isRecurring: true, recurrence: 'every day' }),
  task({ id: 'later', due: `${TODAY}T20:00:00`, labels: ['errand'] }),
  task({ id: 'next', due: '2026-09-17' }),
  task({ id: 'someday' }),
]

test('today shows the bands that have tasks, and the way to the backlog', () => {
  const html = todayView(data(TASKS), ui())
  assert.deepEqual(names(html, 'g-'), ['g-late', 'g-now', 'g-later', 'g-upcoming'])
  assert.deepEqual(names(html), ['t-late', 't-now', 't-later', 't-next'])
  assert.match(html, /2 days late/)
  assert.match(html, /Line one<\/div>/)
  assert.match(html, /data-v="backlog"[^>]*>Backlog<span class="n">1</)
  assert.deepEqual(names(todayView(data(TASKS), ui({ folded: new Set(['g-late']) }))), ['t-now', 't-later', 't-next'])
  assert.match(todayView(data([]), ui()), /Nothing left for today/)
})

test('no name is drawn twice: focus and motion follow them', () => {
  for (const html of [todayView(data(TASKS), ui({ adding: newDraft(ACCOUNT) })), todayView(data(TASKS), ui({ adding: newDraft(ACCOUNT), editing: new Map([TASKS[1]!, TASKS[2]!].map(t => [t.id, draftOf(t, ACCOUNT)])) })), backlogView(data(TASKS), ui())]) {
    const all = names(html, '')
    assert.deepEqual(all, [...new Set(all)])
  }
})

test('a row says what stops prompts, who has the task, and its priority in its name', () => {
  const sent = { taskId: 'late', at: NOW, title: 'An agent', workspaceId: 'w', terminalId: null, sessionId: null }
  const row = todayView(data([TASKS[0]!], { blocking: [TASKS[0]!], sent: [sent] }), ui())
  assert.match(row, /Blocks prompts/)
  assert.match(row, /1 blocking/)
  assert.match(row, /aria-label="Complete A task, priority 1"/)
  // It opens the session once one is known.
  assert.match(row, /<span class="tto">.*An agent/)
  assert.match(todayView(data([TASKS[0]!], { sent: [{ ...sent, sessionId: 's1' }] }), ui()), /<button class="tto"[^>]*data-v="s1"/)
  // Checked off, it stops nothing and offers nothing.
  const done = todayView(data([TASKS[0]!], { blocking: [TASKS[0]!] }), ui({ done: new Set(['late']) }))
  assert.ok(!/Blocks prompts|class="acts"/.test(done))
  assert.match(done, /class="tsk gone"/)
})

test('while the coach is paused, the tasks it would hold say until when', () => {
  const html = todayView(data(TASKS, { paused: [TASKS[0]!], coach: { ...coach, pausedUntil: NOW + 3_600_000 } }), ui())
  assert.equal(html.match(/Paused until 19:42</g)?.length, 2)
  assert.ok(!html.includes('Blocks prompts'))
})

test('the coach row leaves with the coach, and waits for a session', () => {
  assert.ok(!todayView(data([], { coach: undefined }), ui()).includes('Coach'))
  assert.match(todayView(data([], { coach: null }), ui()), /Waiting for a Claude Code session/)
})

test('one card adds and edits', () => {
  const adding = (text: string) => todayView(data(TASKS), ui({ adding: newDraft(ACCOUNT, text) }))
  assert.match(adding(''), /data-f="qs-new" disabled>Add task/)
  assert.match(adding(''), /Try: tomorrow 9:00 #Home p1/)
  const read = adding('Call Ana #garden tomorrow 9:00 p2 @errand')
  for (const chip of ['🏠 Home / Garden', 'Tomorrow 09:00', 'errand', 'P2']) assert.ok(read.includes(`<span class="el">${chip}</span>`), chip)
  // The coach's rules say so before the task exists.
  assert.match(adding('Call Ana today 9:00'), /Will block prompts</)
  assert.match(adding('Call Ana today 20:00'), /Will block prompts from 20:00/)
  assert.ok(!adding('Call Ana today').includes('Will block'))
  assert.ok(!adding('Call Ana').includes('data-a="delete"'))
  const editing = todayView(data(TASKS), ui({ editing: new Map([[TASKS[1]!.id, draftOf(TASKS[1]!, ACCOUNT)]]) }))
  assert.deepEqual(names(editing), ['t-late', 't-later', 't-next'])
  assert.match(editing, /Line one\nLine two<\/textarea>/)
  assert.match(editing, /data-a="delete".*>Save</)
})

test('the backlog goes by project and section, in the order of Todoist', () => {
  const undated = [
    task({ id: 'b', projectId: 'admin', order: 2 }),
    task({ id: 'c', projectId: 'admin', sectionId: 'bills', labels: ['errand'] }),
    task({ id: 'a', projectId: 'admin', order: 1 }),
    task({ id: 'd', projectId: null }),
    task({ id: 'e', projectId: 'admin', sectionId: 'gone', order: 3 }),
  ]
  const html = backlogView(data(undated), ui())
  assert.deepEqual(names(html).concat(names(html, 's-')), ['t-d', 't-a', 't-b', 't-e', 't-c', 's-bills'])
  assert.deepEqual(names(backlogView(data(undated), ui({ label: 'errand' }))), ['t-c'])
  // A label no undated task has any more narrows nothing.
  assert.equal(names(backlogView(data(undated), ui({ label: 'info' }))).length, 5)
  assert.deepEqual(names(backlogView(data(undated), ui({ folded: new Set(['p-admin']) }))), ['t-d'])
  assert.match(backlogView(data(undated, { more: 3 }), ui()), /3 more undated tasks in Todoist/)
})

test('the tab counts what has a date and is not done', () => {
  assert.equal(openCount(bandsOf(TASKS, NOW), new Set(['late'])), 3)
})

test('each menu marks what is chosen, and names the button it opens from', () => {
  assert.equal(anchorOf(menu({ to: { taskId: 'x' } })), 'date-x')
  assert.deepEqual(chosen(dateMenu({ ...fields, date: '2026-09-17' }, menu(), NOW)), ['Tomorrow'])
  assert.deepEqual(chosen(dateMenu(fields, menu(), NOW)), ['No date'])
  assert.deepEqual(chosen(dateMenu({ ...fields, recurrence: 'every friday' }, menu(), NOW)), [])
  assert.deepEqual(chosen(priorityMenu({ ...fields, priority: 3 })), ['Priority 2'])
  assert.deepEqual(chosen(labelMenu({ ...fields, labels: ['info'] }, ACCOUNT)), ['info'])
  assert.deepEqual(chosen(projectMenu({ ...fields, projectId: 'admin', sectionId: 'bills' }, menu(), ACCOUNT)), ['To pay'])
  assert.equal(projectMenu(fields, menu({ text: 'gard' }), ACCOUNT).match(/class="op/g)?.length, 1)
})

test('the calendar starts on Monday and offers no day gone by', () => {
  const html = dateMenu({ ...fields, date: '2026-09-20' }, menu(), NOW)
  // Tuesday 1 September: one empty cell before it.
  assert.match(html, /<span>S<\/span><i><\/i><button/)
  assert.equal(html.match(/data-v="2026-09-\d\d" disabled/g)?.length, 15)
  assert.match(html, /data-v="2026-09-20" aria-pressed="true"/)
  assert.match(html, /aria-label="Previous month" disabled/)
  assert.ok(!dateMenu(fields, menu({ month: '2026-10-01' }), NOW).includes('disabled'))
})

test('a task goes to an open agent, a new one, or a new workspace once its agent is chosen', () => {
  const targets = {
    agents: [{ terminalId: 't1', title: 'Index <the> books', agent: 'claude', state: 'waiting' as const, stateStartedAt: NOW - 600_000 }],
    types: [{ id: 'claude', name: 'Claude' }, { id: 'codex', name: 'Codex' }],
    projects: [{ id: 'p1', name: 'shed' }],
  }
  const actions = (html: string) => [...html.matchAll(/data-a="([^"]+)" data-v="([^"]*)"/g)].map(m => `${m[1]} ${m[2]}`)
  assert.deepEqual(actions(sendMenu(targets, null, NOW)), ['send-agent t1', 'send-new claude', 'send-new codex', 'workspace claude'])
  assert.match(sendMenu(targets, null, NOW), /Needs you · 10 min/)
  assert.ok(!sendMenu(targets, null, NOW).includes('<the>'))
  assert.deepEqual(actions(sendMenu(targets, 'codex', NOW)), ['workspace ', 'workspace claude', 'workspace codex', 'send-workspace p1'])
  assert.deepEqual(chosen(sendMenu(targets, 'codex', NOW)), ['Codex'])
  assert.match(sendMenu(null, null, NOW), /Reading/)
  assert.match(sendMenu({ agents: [], types: [], projects: [] }, null, NOW), /No agent to send it to/)
})
