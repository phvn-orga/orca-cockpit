import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'

import { createTodoist, dueFields, toTask } from '../src/todoist'
import { task } from './worker-fixtures'

type Call = { method: string; path: string; auth: string | null; body: any }

/** What Todoist answers to one request: a body (null for an empty 204), or a status that refuses. */
type Answer = (call: Call) => unknown

const raw = (over: Record<string, unknown> = {}) => ({ id: 't1', content: 'Task', priority: 1, labels: [], due: null, description: '', project_id: 'inbox', section_id: null, parent_id: null, child_order: 1, ...over })
const INBOX = { id: 'inbox', name: 'Inbox', color: 'charcoal', inbox_project: true, order_key: 'z' }

/** A Todoist that never leaves the test: a token file of its own, a fetch that records each request and answers from `answer`, and a count of the changes told. */
const mock = async (answer: Answer = () => null) => {
  const dir = await mkdtemp(join(tmpdir(), 'orca-todoist-'))
  const before = process.env.TODOIST_TOKEN_FILE
  process.env.TODOIST_TOKEN_FILE = join(dir, 'token')
  await writeFile(join(dir, 'token'), 'test-token\n')
  const calls: Call[] = []
  let told = 0
  const fetcher = (async (url: string, init: RequestInit = {}) => {
    const call: Call = {
      method: init.method ?? 'GET',
      path: String(url).replace('https://api.todoist.com/api/v1', ''),
      auth: (init.headers as Record<string, string>)?.Authorization ?? null,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : undefined,
    }
    calls.push(call)
    const out = answer(call)
    if (typeof out === 'number') return new Response('refused', { status: out })
    return out === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(out), { status: 200 })
  }) as typeof fetch
  return {
    todoist: createTodoist({ fetcher, onWrite: () => void told++ }),
    calls,
    told: () => told,
    writes: () => calls.filter(c => c.method !== 'GET').map(c => [c.method, c.path, c.body]),
    async done() {
      if (before === undefined) delete process.env.TODOIST_TOKEN_FILE
      else process.env.TODOIST_TOKEN_FILE = before
      await rm(dir, { recursive: true, force: true })
    },
  }
}

/** Answers each sync from `answers`, in order, and records the token each one started from. */
const syncing = async (...answers: unknown[]) => {
  const m = await mock(() => answers.shift() ?? 500)
  return { ...m, tokens: () => m.calls.map(c => c.body.sync_token) }
}

/** A reading that must succeed. */
const reading = async ({ todoist }: Pick<Awaited<ReturnType<typeof mock>>, 'todoist'>) => {
  const r = await todoist.read()
  if (typeof r === 'string') throw new Error(`no reading: ${r}`)
  return r
}

const FULL = {
  full_sync: true,
  sync_token: 'one',
  items: [raw({ id: 'a', due: { date: '2026-12-20' } }), raw({ id: 'b', project_id: 'p1', section_id: 's1' }), raw({ id: 'gone', project_id: 'old' })],
  projects: [
    { id: 'p1', name: 'Garden', color: 'blue', order_key: 'b' },
    INBOX,
    { id: 'p2', name: 'Greenhouse', color: 'new_colour', parent_id: 'p1' },
    { id: 'old', name: 'Old', is_archived: true },
  ],
  sections: [{ id: 's1', project_id: 'p1', name: 'Spring' }],
  labels: [{ id: 'l1', name: 'outside', color: 'blue' }],
  user: { id: 'me', lang: 'de' },
}
const step = (sync_token: string, over: Record<string, unknown> = {}) => ({ full_sync: false, sync_token, items: [], projects: [], sections: [], labels: [], user: {}, ...over })

test('reads the whole account once, then only what changed', async () => {
  const m = await syncing(FULL, step('two'), step('three', { items: [raw({ id: 'a', checked: true }), raw({ id: 'c', content: 'New' })], labels: [{ id: 'l1', is_deleted: true }] }))
  const r = await reading(m)
  // A task of an archived project is left out.
  assert.deepEqual(r.tasks.map(t => [t.id, t.due, t.projectId, t.sectionId]), [['a', '2026-12-20', 'inbox', null], ['b', null, 'p1', 's1']])
  // The Inbox first, a sub-project after its parent and named with it, an unknown colour as charcoal.
  assert.deepEqual(r.projects.map(p => [p.id, p.name, p.color, p.isInbox]), [['inbox', 'Inbox', '#9a9aa3', true], ['p1', 'Garden', '#6fa8f5', false], ['p2', 'Garden / Greenhouse', '#9a9aa3', false]])
  assert.deepEqual(r.sections, [{ id: 's1', projectId: 'p1', name: 'Spring' }])
  assert.deepEqual(r.labels, [{ name: 'outside', color: '#6fa8f5' }])
  const next = await reading(m)
  assert.deepEqual([next.tasks.map(t => t.id), next.labels], [['b', 'c'], []])
  // The whole account may come from a late copy: an increment follows it at once.
  assert.deepEqual(m.tokens(), ['*', 'one', 'two'])
  assert.deepEqual(m.calls.map(c => [c.method, c.path, c.auth]), Array(3).fill(['POST', '/sync', 'Bearer test-token']))
  assert.equal(m.told(), 0)
  await m.done()
})

test('a task given to someone else in a shared project is theirs', async () => {
  const items = [raw({ id: 'mine', responsible_uid: 'me' }), raw({ id: 'theirs', responsible_uid: 'other' }), raw({ id: 'nobody', responsible_uid: null })]
  const m = await syncing({ ...FULL, items }, step('two'))
  assert.deepEqual((await reading(m)).tasks.map(t => t.id), ['mine', 'nobody'])
  await m.done()
})

test('a failed reading goes on from the last sync, a refused one starts over, and each says why', async () => {
  const m = await syncing(FULL, step('two'), 503, 429, step('three'), 401, { ...FULL, sync_token: 'new', items: [] }, step('newer'))
  await m.todoist.read()
  assert.deepEqual([await m.todoist.read(), await m.todoist.read()], ['unreachable', 'unreachable'])
  assert.equal((await reading(m)).tasks.length, 2)
  assert.equal(await m.todoist.read(), 'refused')
  // A whole answer replaces what was kept.
  assert.deepEqual((await reading(m)).tasks, [])
  assert.deepEqual(m.tokens(), ['*', 'one', 'two', 'two', 'two', 'three', '*', 'new'])
  await m.done()
})

test('no token is no request', async () => {
  const m = await mock()
  await rm(process.env.TODOIST_TOKEN_FILE!)
  assert.deepEqual([await m.todoist.read(), await m.todoist.closeTask('t1'), m.calls.length], ['no_token', false, 0])
  await m.done()
})

test('checks a task off and takes the check back, telling it each time', async () => {
  const m = await mock()
  assert.equal(await m.todoist.closeTask('t 1'), true)
  assert.equal(m.told(), 1)
  assert.equal(await m.todoist.reopenTask('t1'), true)
  assert.deepEqual(m.writes(), [['POST', '/tasks/t%201/close', undefined], ['POST', '/tasks/t1/reopen', undefined]])
  assert.equal(m.told(), 2)
  await m.done()
})

test('a change Todoist refuses tells no one', async () => {
  const m = await mock(() => 403)
  const t = m.todoist
  const results = [await t.closeTask('t1'), await t.reopenTask('t1'), await t.deleteTask('t1'), await t.updateTask('t1', { content: 'x' }, null), await t.quickAdd('x'), await t.addTask({ content: 'x', projectId: null, sectionId: null, labels: [], priority: 1, due: null })]
  assert.deepEqual(results, [false, false, false, false, null, null])
  assert.equal(m.told(), 0)
  await m.done()
})

test('quick add hands the line to Todoist, a filed task goes with each field', async () => {
  const m = await mock(({ path, body }) => raw({ id: path === '/tasks/quick' ? 'q' : 'n', content: body.text ?? body.content }))
  assert.equal((await m.todoist.quickAdd('Water the plants every friday 9am'))!.id, 'q')
  const added = await m.todoist.addTask({ content: 'Sow the beans', description: '', projectId: 'p1', sectionId: 's1', labels: ['outside', 'short'], priority: 3, due: { date: '2026-12-22', time: '14:30', recurrence: '' } })
  assert.equal(added!.id, 'n')
  await m.todoist.addTask({ content: 'To the Inbox', projectId: null, sectionId: null, labels: [], priority: 1, due: null })
  await m.todoist.addTask({ content: 'To a project', projectId: 'p1', sectionId: null, labels: [], priority: 1, due: { date: '2026-12-22', time: '', recurrence: '' } })
  assert.deepEqual(m.writes(), [
    ['POST', '/tasks/quick', { text: 'Water the plants every friday 9am' }],
    // A section says its project; a day with an hour goes as a floating time.
    ['POST', '/tasks', { content: 'Sow the beans', section_id: 's1', labels: ['outside', 'short'], priority: 3, due_string: '2026-12-22 14:30' }],
    ['POST', '/tasks', { content: 'To the Inbox', labels: [], priority: 1 }],
    ['POST', '/tasks', { content: 'To a project', project_id: 'p1', labels: [], priority: 1, due_date: '2026-12-22' }],
  ])
  assert.equal(m.told(), 4)
  await m.done()
})

/** Answers a task's reading with `due`, and takes every sync command. */
const withDue = (due: unknown): Answer => ({ path, body }) => (path === '/sync' ? { sync_status: { [body.commands[0].uuid]: 'ok' } } : raw({ due }))
type Write = [string, string, any]

test("a new routine gets its repeat in Todoist's words, then the day asked for", async () => {
  const m = await mock(withDue({ date: '2026-12-21', string: 'every week', is_recurring: true }))
  await m.todoist.addTask({ content: 'Water', projectId: 'p1', sectionId: 's1', labels: [], priority: 1, due: { date: '2026-12-23', time: '', recurrence: 'every week' } })
  const writes = m.writes() as Write[]
  assert.deepEqual(writes[0], ['POST', '/tasks', { content: 'Water', section_id: 's1', labels: [], priority: 1, due_string: 'every week' }])
  assert.deepEqual([writes[1]![1], writes[1]![2].commands[0].args.due.date], ['/sync', '2026-12-23'])
  await m.done()
})

test('a new routine keeps the hour its words give when none was picked', async () => {
  const m = await mock(withDue({ date: '2026-12-21T09:00:00', string: 'every weekday at 9:00', is_recurring: true }))
  await m.todoist.addTask({ content: 'Water', projectId: null, sectionId: null, labels: [], priority: 1, due: { date: '2026-12-28', time: '', recurrence: 'every weekday at 9:00' } })
  assert.equal((m.writes() as Write[])[1]![2].commands[0].args.due.date, '2026-12-28T09:00:00')
  await m.done()
})

test('a date fixed to a timezone is read on the local clock, and stays fixed when it moves', async () => {
  const fixed = new Date(2026, 11, 21, 0, 30, 0).toISOString().replace('.000Z', '.000000Z')
  assert.equal(toTask(raw({ due: { date: fixed } }))!.due, '2026-12-21T00:30:00')
  assert.equal(toTask(raw({ due: { date: '2026-12-20T23:30:00' } }))!.due, '2026-12-20T23:30:00')
  const m = await mock(withDue({ date: fixed, timezone: 'UTC', string: 'every day', is_recurring: true }))
  const was = task({ due: '2026-12-21T00:30:00', isRecurring: true, recurrence: 'every day' })
  await m.todoist.updateTask('t1', { due: { date: '2026-12-24', time: '00:30', recurrence: 'every day' } }, was)
  const date: string = (m.writes() as Write[])[0]![2].commands[0].args.due.date
  assert.equal(Date.parse(date), new Date(2026, 11, 24, 0, 30, 0).getTime())
  assert.ok(date.endsWith('Z'))
  await m.done()
})

test('writes a due date as a day, a floating time, a repeat, or none', () => {
  assert.deepEqual(dueFields({ date: '2026-12-22', time: '', recurrence: '' }), { due_date: '2026-12-22' })
  assert.deepEqual(dueFields({ date: '2026-12-22', time: '18:00', recurrence: '' }), { due_string: '2026-12-22 18:00' })
  assert.deepEqual(dueFields({ date: '2026-12-22', time: '18:00', recurrence: 'every weekday at 18:00' }), { due_string: 'every weekday at 18:00' })
  assert.deepEqual(dueFields(null), { due_string: 'no date' })
  assert.deepEqual(dueFields({ date: '', time: '', recurrence: '' }), { due_string: 'no date' })
})

test("a repeat goes in the account's language, unless it is in English", async () => {
  const repeat = (recurrence: string) => ({ date: '', time: '', recurrence })
  assert.deepEqual(dueFields(repeat('jeden Montag'), 'de'), { due_string: 'jeden Montag', due_lang: 'de' })
  assert.deepEqual(dueFields(repeat('every monday'), 'de'), { due_string: 'every monday' })
  // The account says it when it is read, and its own choice for dates comes first.
  const m = await syncing({ ...FULL, user: { id: 'me', lang: 'en', features: { dateist_lang: 'de' } } }, step('two'), raw())
  await m.todoist.read()
  await m.todoist.updateTask('t1', { due: repeat('jeden Montag') }, null)
  assert.deepEqual(m.calls.at(-1)!.body, { due_string: 'jeden Montag', due_lang: 'de' })
  await m.done()
})

test('updates only the fields given, then moves the task', async () => {
  const m = await mock(({ path }) => (path.endsWith('/move') ? raw({ section_id: 's1' }) : raw({ content: 'New name' })))
  const was = task({ id: 't1' })
  assert.equal(await m.todoist.updateTask('t1', { content: 'New name', description: 'More', labels: ['short'], priority: 4, due: null, place: { projectId: 'p1', sectionId: 's1' } }, was), true)
  assert.equal(await m.todoist.updateTask('t1', { place: { projectId: 'p2', sectionId: null } }, was), true)
  assert.equal(await m.todoist.updateTask('t1', { due: { date: '2026-12-22', time: '09:00', recurrence: '' } }, was), true)
  assert.deepEqual(m.writes(), [
    ['POST', '/tasks/t1', { content: 'New name', description: 'More', labels: ['short'], priority: 4, due_string: 'no date' }],
    ['POST', '/tasks/t1/move', { section_id: 's1' }],
    ['POST', '/tasks/t1/move', { project_id: 'p2' }],
    ['POST', '/tasks/t1', { due_string: '2026-12-22 09:00' }],
  ])
  assert.equal(m.told(), 3)
  await m.done()
})

test('a routine whose repeat stays keeps it when its day or hour moves', async () => {
  const due = { date: '2026-12-20T08:00:00', string: 'every day at 8:00', is_recurring: true }
  const m = await mock(withDue(due))
  const was = task({ id: 't1', due: due.date, isRecurring: true, recurrence: due.string })
  const update = (date: string, time: string, recurrence = due.string) => m.todoist.updateTask('t1', { due: { date, time, recurrence } }, was)
  // The same repeat, another day and hour: the due string is not sent again.
  assert.equal(await update('2026-12-22', '09:30'), true)
  const writes = m.writes() as Write[]
  assert.deepEqual([writes.length, writes[0]![1], writes[0]![2].commands[0].type, writes[0]![2].commands[0].args], [1, '/sync', 'item_update', { id: 't1', due: { ...due, date: '2026-12-22T09:30:00' } }])
  // Nothing moved: nothing is asked.
  assert.equal(await update('2026-12-20', '08:00'), true)
  assert.equal(m.writes().length, 1)
  // Another repeat goes in Todoist's words.
  await update('', '', 'every weekday')
  assert.deepEqual(m.writes()[1], ['POST', '/tasks/t1', { due_string: 'every weekday' }])
  // The hour removed, the repeat kept: the date is written without it.
  assert.equal(await update('2026-12-20', ''), true)
  assert.deepEqual([m.writes().length, (m.writes()[2] as Write)[2].commands[0].args.due.date], [3, '2026-12-20'])
  await m.done()
})

test('a sync command Todoist did not take is a refusal', async () => {
  const m = await mock(({ path }) => (path === '/sync' ? { sync_status: {} } : raw()))
  const was = task({ isRecurring: true, recurrence: 'every day', due: '2026-12-20' })
  assert.deepEqual([await m.todoist.updateTask('t1', { due: { date: '2026-12-24', time: '', recurrence: 'every day' } }, was), m.told()], [false, 0])
  await m.done()
})

test('a change taken in part is still told, and says it failed', async () => {
  const m = await mock(({ path }) => (path.endsWith('/move') ? 400 : raw()))
  assert.equal(await m.todoist.updateTask('t1', { content: 'x', place: { projectId: 'p1', sectionId: null } }, task()), false)
  assert.equal(m.told(), 1)
  await m.done()
})

test('deletes a task', async () => {
  const m = await mock()
  assert.equal(await m.todoist.deleteTask('t1'), true)
  assert.deepEqual([m.writes(), m.told()], [[['DELETE', '/tasks/t1', undefined]], 1])
  await m.done()
})

test('a picked repeat goes as its words, then the hour on the date; stopped, the date is written alone', async () => {
  const m = await mock(withDue({ date: '2026-12-22', string: 'every day', is_recurring: true }))
  const was = task({ id: 't1', due: '2026-12-22T09:00:00' })
  await m.todoist.updateTask('t1', { due: { date: '2026-12-22', time: '09:00', recurrence: 'every day' } }, was)
  const [first, second] = m.writes() as Write[]
  assert.deepEqual(first, ['POST', '/tasks/t1', { due_string: 'every day' }])
  assert.equal(second![2].commands[0].args.due.date, '2026-12-22T09:00:00')
  await m.todoist.updateTask('t1', { due: { date: '2026-12-22', time: '', recurrence: '' } }, task({ isRecurring: true, recurrence: 'every day', due: '2026-12-22' }))
  assert.deepEqual(m.writes().slice(2), [['POST', '/tasks/t1', { due_date: '2026-12-22' }]])
  await m.done()
})

test('words that set their own first day still take the hour asked for, on that day', async () => {
  const m = await mock(withDue({ date: '2026-12-24', string: 'every 3 days', is_recurring: true }))
  const due = { date: '', time: '09:00', recurrence: 'every 3 days' }
  await m.todoist.updateTask('t1', { due }, task())
  await m.todoist.addTask({ content: 'Water', projectId: null, sectionId: null, labels: [], priority: 1, due })
  const moved = (m.writes() as Write[]).filter(w => w[1] === '/sync').map(w => w[2].commands[0].args.due.date)
  assert.deepEqual(moved, ['2026-12-24T09:00:00', '2026-12-24T09:00:00'])
  await m.done()
})
