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
    choose: () => {},
    asked: () => ({}),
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

// What the tab reads of the page: an element, the card it is in, and its data.
class FakeElement {
  constructor(readonly dataset: Record<string, string>, readonly value = '') {}
  closest(selector: string) {
    if (selector === '[data-card]') return this.dataset.card === undefined ? null : this
    if (selector.startsWith('.cmp')) return this.dataset.card === undefined ? null : this
    return this.dataset.a === undefined ? null : this
  }
}
class FakeInput extends FakeElement {}
Object.assign(globalThis, { Element: FakeElement, HTMLElement: FakeElement, HTMLInputElement: FakeInput, HTMLTextAreaElement: FakeInput, document: { activeElement: null, querySelector: () => null }, CSS: { escape: (s: string) => s } })

/** The tab, and what the person does in it. `requests` are what it asks of the worker, answered by `answer`. */
const used = (tasks: Task[], answer: (name: string, input: any) => unknown = () => ({ ok: true })) => {
  const { tab } = panel(tasks)
  const requests: [string, unknown][] = []
  const request = async (name: string, input: any) => (requests.push([name, input]), name === 'task.get' ? tasks.find(t => t.id === input.id) : answer(name, input))
  Object.assign(globalThis, { orca: { plugin: { request } } })
  const fire = async (type: string, target: FakeElement, more = {}) => {
    tab.onEvent({ type, target, preventDefault() {}, ...more } as unknown as Event)
    await new Promise(done => setTimeout(done))
  }
  return {
    tab,
    requests,
    press: (a: string, data: Record<string, string> = {}) => fire('click', new FakeElement({ a, ...data })),
    pressBeside: () => fire('click', new FakeElement({})),
    type: (card: string | null, value: string, name = 'title') => fire('input', new FakeInput({ in: name, ...(card === null ? {} : { card }) }, value)),
    focusAdd: () => fire('focusin', new FakeInput({ in: 'title' })),
    enter: (name: string) => fire('keydown', new FakeInput({ in: name }), { key: 'Enter' }),
    escape: (card?: string) => fire('keydown', new FakeElement(card === undefined ? {} : { card }), { key: 'Escape' }),
    cards: () => [...tab.html().matchAll(/data-card="([^"]+)"/g)].map(m => m[1]),
  }
}

test('what was typed in a card stays when another opens', async () => {
  const u = used([OLD, NOW_DUE])
  await u.press('edit', { id: 'old' })
  await u.press('edit', { id: 'now' })
  assert.deepEqual(u.cards(), ['now'], 'nothing was typed in the first')
  await u.type('now', 'Longer', 'description')
  await u.focusAdd()
  await u.type('new', 'Half a ti')
  await u.press('edit', { id: 'old' })
  assert.deepEqual(u.cards().sort(), ['new', 'now', 'old'])
  assert.ok(u.tab.html().includes('>Longer</textarea>') && u.tab.html().includes('>Half a ti</textarea>'))
  // Another view and back: the one where nothing was typed is gone.
  await u.press('view', { v: 'backlog' })
  await u.press('view', { v: 'today' })
  assert.deepEqual(u.cards().sort(), ['new', 'now'])
  // Escape closes the card it is typed in, and none of them from elsewhere.
  await u.escape()
  await u.escape('new')
  assert.deepEqual(u.cards(), ['now'])
  await u.press('submit', { card: 'now' })
  assert.deepEqual(u.requests.at(-1), ['task.update', { id: 'now', change: { description: 'Longer' } }])
  assert.deepEqual(u.cards(), [])
})

test('a click beside a new task closes it only while nothing was entered', async () => {
  const u = used([OLD])
  await u.focusAdd()
  await u.type('new', 'Details first', 'description')
  await u.pressBeside()
  assert.deepEqual(u.cards(), ['new'])
  await u.type('new', '', 'description')
  await u.pressBeside()
  assert.deepEqual(u.cards(), [])
})

test('an edit Todoist refuses comes back, whatever else was opened', async () => {
  const u = used([OLD, NOW_DUE], () => ({ ok: false }))
  await u.press('edit', { id: 'old' })
  await u.press('edit', { id: 'now' })
  await u.type('now', 'Feed the cats')
  await u.press('edit', { id: 'old' })
  await u.press('submit', { card: 'now' })
  assert.deepEqual(u.cards().sort(), ['now', 'old'])
  assert.ok(u.tab.html().includes('>Feed the cats</textarea>'))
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

test('a repeat picked for a task of the list keeps its date and hour', async () => {
  const asked = async (over: Partial<Task>, ...done: ((u: ReturnType<typeof used>) => Promise<unknown>)[]) => {
    const u = used([task({ id: 'x', ...over })])
    await u.press('menu', { v: 'date', id: 'x' })
    for (const act of done) await act(u)
    return u.requests.filter(r => r[0] === 'task.update').map(r => (r[1] as { change: unknown }).change)
  }
  const due = (date: string, time: string, recurrence: string) => [{ due: { date, time, recurrence } }]
  const weekly = (u: ReturnType<typeof used>) => u.press('repeat', { v: 'every thursday', day: '2026-09-17' })
  assert.deepEqual(await asked({ due: '2026-09-17T09:00:00' }, weekly), due('2026-09-17', '09:00', 'every thursday'))
  assert.deepEqual(await asked({ due: '2026-09-17' }, weekly), due('2026-09-17', '', 'every thursday'))
  const repeating = { due: '2026-09-17T09:00:00', isRecurring: true, recurrence: 'every thursday' }
  // Stopped, the task keeps its date.
  assert.deepEqual(await asked(repeating, u => u.press('repeat', { v: '', day: '' })), due('2026-09-17', '09:00', ''))
  // Other words set the first day themselves, and take the hour unless they say one.
  const words = (text: string) => [(u: ReturnType<typeof used>) => u.type(null, text, 'repeat'), (u: ReturnType<typeof used>) => u.enter('repeat')]
  assert.deepEqual(await asked(repeating, ...words('every 3 days ')), due('', '09:00', 'every 3 days'))
  for (const said of ['every friday 9am', 'every day at 8', 'tous les jours à 18h', 'every day 18:00']) assert.deepEqual(await asked(repeating, ...words(said)), due('', '', said))
  // Nothing typed, or the words it already has: nothing is asked.
  assert.deepEqual(await asked(repeating, ...words('')), [])
  assert.deepEqual(await asked(repeating, ...words('every thursday')), [])
})

test('a repeat picked in a card is saved with it', async () => {
  const u = used([OLD])
  await u.focusAdd()
  await u.type('new', 'Water')
  await u.press('menu', { v: 'date', to: 'new' })
  await u.press('repeat', { v: 'every day', day: TODAY })
  await u.press('submit', { card: 'new' })
  const [name, input] = u.requests.at(-1)! as [string, { task: { due: unknown } }]
  assert.deepEqual([name, input.task.due], ['task.add', { date: TODAY, time: '', recurrence: 'every day' }])
  await u.press('edit', { id: 'old' })
  await u.press('menu', { v: 'date', to: 'old' })
  await u.type('old', 'every 2 weeks', 'repeat')
  await u.enter('repeat')
  await u.press('submit', { card: 'old' })
  assert.deepEqual(u.requests.at(-1), ['task.update', { id: 'old', change: { due: { date: '', time: '', recurrence: 'every 2 weeks' } } }])
})
