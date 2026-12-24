import type { PluginRequestInput, PluginRequestOutput, PluginRequests } from 'orca'
import { assert, test } from 'orca/testing'

import { EMPTY_TODO } from '../src/model'
import type { Task, Todo } from '../src/model'
import { changed } from '../src/sync'
import { POST_MAX, TASKS_SENT, startTasks, todoForPanel } from '../src/tasks'
import type { TasksOptions } from '../src/tasks'
import type { Failure, Reading, Todoist } from '../src/todoist'
import { task, wait } from './worker-fixtures'

const reading = (tasks: Task[] = []): Reading => ({ tasks, projects: [], sections: [], labels: [] })

/** The Todoist side over a Todoist that only remembers what it was asked. */
const side = async (tasks: Task[], refuse: Partial<Record<keyof Todoist, boolean>> = {}, over: Partial<TasksOptions> = {}) => {
  let stored = tasks
  let failure: Failure | null = null
  const asked: unknown[][] = []
  const note = async <T,>(name: keyof Todoist, args: unknown[], ok: T, apply: () => void = () => {}): Promise<T | null> => {
    asked.push([name, ...args])
    if (refuse[name]) return null
    apply()
    return ok
  }
  const isOk = async (done: Promise<boolean | null>) => (await done) === true
  const without = (id: string) => () => (stored = stored.filter(t => t.id !== id))
  const adding = (t: Task) => () => (stored = [...stored, t])
  const todoist: Todoist = {
    read: async () => (asked.push(['read']), failure ?? reading(stored)),
    closeTask: id => isOk(note('closeTask', [id], true, without(id))),
    reopenTask: id => isOk(note('reopenTask', [id], true)),
    quickAdd: text => note('quickAdd', [text], task({ id: 'q', content: text }), adding(task({ id: 'q', content: text }))),
    addTask: n => note('addTask', [n], task({ id: 'n', content: n.content }), adding(task({ id: 'n', content: n.content }))),
    updateTask: (id, change) => isOk(note('updateTask', [id, change], true, () => (stored = stored.map(t => (t.id === id ? changed(t, change) : t))))),
    deleteTask: id => isOk(note('deleteTask', [id], true, without(id))),
  }
  const handlers = new Map<string, (input: any) => Promise<any>>()
  const posts: Todo[] = []
  const notices: string[] = []
  const active: string[][] = []
  const closed: string[] = []
  const running = startTasks({
    todoist,
    handle: (name, handler) => void handlers.set(name, handler),
    post: t => posts.push(t),
    notice: t => notices.push(t),
    onTasks: ids => active.push([...ids]),
    onClosed: id => closed.push(id),
    undoMs: 30,
    ...over,
  })
  await wait()
  const request = <K extends keyof PluginRequests>(name: K, ...[input]: PluginRequestInput<K> extends void ? [] : [PluginRequestInput<K>]): Promise<PluginRequestOutput<K>> => handlers.get(name)!(input)
  const ids = () => running.view().tasks!.map(t => t.id)
  const reads = () => asked.filter(a => a[0] === 'read').length
  return { running, request, posts, notices, active, closed, asked, ids, reads, todoist, fail: (f: Failure | null) => void (failure = f) }
}

test('reads Todoist at the start, and gives the panel what it read', async () => {
  const w = await side([task({ id: 'a' }), task({ id: 'b', due: '2026-12-20' })])
  assert.deepEqual([w.reads(), w.posts.length, w.ids(), w.active], [1, 1, ['a', 'b'], [['a', 'b']]])
  assert.deepEqual((await w.request('todoist')).tasks!.map(t => t.id), ['a', 'b'])
  assert.equal((await w.request('task.get', { id: 'b' }))!.due, '2026-12-20')
  assert.equal(await w.request('task.get', { id: 'gone' }), null)
  await w.running.stop()
})

test('a reading that fails says why and keeps the tasks last read', async () => {
  const w = await side([task({ id: 'a' })])
  const before = w.running.view()
  assert.deepEqual([w.reads(), before.status], [1, 'ok'])
  w.fail('refused')
  assert.deepEqual(await w.request('todoist.sync'), { ok: false })
  assert.deepEqual([w.posts.at(-1), w.active.length], [{ ...before, status: 'refused' }, 1])
  w.fail(null)
  assert.deepEqual([await w.request('todoist.sync'), w.running.view().status], [{ ok: true }, 'ok'])
  await w.running.stop()
})

test('before the first reading is over the panel is told it is under way, then why it failed', async () => {
  const posts: Todo[] = []
  const running = startTasks({ todoist: { ...({} as Todoist), read: async () => 'no_token' }, handle() {}, post: t => posts.push(t), notice() {}, onTasks() {}, onClosed() {} })
  assert.deepEqual(running.view(), EMPTY_TODO)
  await wait()
  assert.deepEqual(posts, [{ ...EMPTY_TODO, status: 'no_token' }])
  await running.stop()
})

test('reads again when the panel asks, and at each period', async () => {
  const w = await side([task({ id: 'a' })], {}, { everyMs: 20 })
  assert.deepEqual(await w.request('todoist.sync'), { ok: true })
  assert.equal(w.reads(), 2)
  await wait(50)
  assert.ok(w.reads() > 2)
  await w.running.stop()
  const reads = w.reads()
  await wait(40)
  assert.equal(w.reads(), reads)
})

test('every change is drawn at once, then Todoist is read again', async () => {
  const w = await side([task({ id: 'a' }), task({ id: 'b', due: '2026-12-20T08:00:00' })])
  const step = async (run: () => Promise<{ ok: boolean }>, expected: unknown) => {
    const before = { reads: w.reads(), posts: w.posts.length }
    assert.equal((await run()).ok, true)
    // Drawn before the reading comes back.
    assert.ok(w.posts.length > before.posts)
    await wait()
    assert.equal(w.reads(), before.reads + 1)
    assert.deepEqual(w.running.view().tasks!.map(t => [t.id, t.content, t.due]), expected)
  }
  await step(() => w.request('task.update', { id: 'b', change: { due: { date: '2026-12-24', time: '', recurrence: '' } } }), [['a', 'Task', null], ['b', 'Task', '2026-12-24']])
  await step(() => w.request('task.update', { id: 'a', change: { content: 'Renamed' } }), [['a', 'Renamed', null], ['b', 'Task', '2026-12-24']])
  await step(() => w.request('task.close', { id: 'b' }), [['a', 'Renamed', null]])
  await step(() => w.request('task.reopen', { id: 'b' }), [['a', 'Renamed', null]])
  await step(() => w.request('task.add', { text: 'Quick' }), [['a', 'Renamed', null], ['q', 'Quick', null]])
  await step(() => w.request('task.add', { task: { content: 'Filed', projectId: 'p1', sectionId: null, labels: [], priority: 1, due: null } }), [['a', 'Renamed', null], ['q', 'Quick', null], ['n', 'Filed', null]])
  await step(() => w.request('task.delete', { id: 'q', isNow: true }), [['a', 'Renamed', null], ['n', 'Filed', null]])
  assert.deepEqual(w.closed, ['b'])
  await w.running.stop()
})

test('a reading that began before a change does not undo it, and another follows', async () => {
  const w = await side([task({ id: 'a' }), task({ id: 'b' })])
  const { read } = w.todoist
  let give = () => {}
  // What Todoist held when it was asked, given once the test says so.
  w.todoist.read = async () => {
    const held = await read()
    await new Promise<void>(done => (give = done))
    return held
  }
  const synced = w.request('todoist.sync')
  await wait()
  await w.request('task.close', { id: 'b' })
  await w.request('task.add', { text: 'New' })
  const before = { posts: w.posts.length, active: w.active.length }
  give()
  await wait()
  assert.deepEqual([w.ids(), w.posts.length, w.active.length, w.reads()], [['a', 'q'], before.posts, before.active, 3])
  give()
  assert.deepEqual([await synced, w.ids(), w.active.at(-1)], [{ ok: true }, ['a', 'q'], ['a', 'q']])
  await w.running.stop()
})

test('a refused change draws nothing new', async () => {
  const w = await side([task({ id: 'a' })], { closeTask: true, quickAdd: true, deleteTask: true })
  assert.deepEqual([await w.request('task.close', { id: 'a' }), await w.request('task.add', { text: 'x' }), await w.request('task.delete', { id: 'a', isNow: true })], [{ ok: false }, { ok: false, task: null }, { ok: false }])
  assert.deepEqual([w.ids(), w.reads(), w.closed], [['a'], 1, []])
  await w.running.stop()
})

test('a deleted task leaves the panel at once and Todoist after the undo delay', async () => {
  const w = await side([task({ id: 'a' }), task({ id: 'b' })])
  assert.deepEqual(await w.request('task.delete', { id: 'a' }), { ok: true })
  assert.deepEqual([w.ids(), w.asked.some(a => a[0] === 'deleteTask')], [['b'], false])
  // Taken back in time: Todoist never heard of it.
  assert.deepEqual(await w.request('task.undelete', { id: 'a' }), { ok: true })
  await wait(60)
  assert.deepEqual([w.ids(), w.asked.some(a => a[0] === 'deleteTask')], [['a', 'b'], false])
  assert.deepEqual(await w.request('task.undelete', { id: 'a' }), { ok: false })

  await w.request('task.delete', { id: 'b' })
  await wait(60)
  assert.deepEqual([w.ids(), w.asked.filter(a => a[0] === 'deleteTask')], [['a'], [['deleteTask', 'b']]])
  assert.deepEqual(await w.request('task.undelete', { id: 'b' }), { ok: false })
  await w.running.stop()
})

test('an undo arriving while Todoist deletes the task is told it came too late', async () => {
  const w = await side([task({ id: 'a' })])
  let undo: Promise<{ ok: boolean }> | null = null
  const deleteTask = w.todoist.deleteTask
  w.todoist.deleteTask = id => {
    undo = w.request('task.undelete', { id })
    return deleteTask(id)
  }
  await w.request('task.delete', { id: 'a' })
  await wait(60)
  assert.deepEqual([await undo, w.ids()], [{ ok: false }, []])
  await w.running.stop()
})

test('a delete Todoist refuses brings the task back, with a word', async () => {
  const w = await side([task({ id: 'a' })], { deleteTask: true })
  await w.request('task.delete', { id: 'a' })
  assert.deepEqual(w.ids(), [])
  await wait(60)
  assert.deepEqual([w.ids(), w.notices], [['a'], ['Todoist refused to delete the task']])
  await w.running.stop()
})

test('a delete still waiting when the worker stops is done before it goes', async () => {
  const w = await side([task({ id: 'a' })])
  await w.request('task.delete', { id: 'a' })
  await w.running.stop()
  assert.deepEqual(w.asked.filter(a => a[0] === 'deleteTask'), [['deleteTask', 'a']])
})

test('the whole task is asked for before the first reading is over: it waits for one', async () => {
  let give: (r: Reading) => void = () => {}
  const handlers = new Map<string, (input: any) => Promise<any>>()
  const todoist = { ...({} as Todoist), read: () => new Promise<Reading>(done => (give = done)) }
  const running = startTasks({ todoist, handle: (name, handler) => void handlers.set(name, handler), post() {}, notice() {}, onTasks() {}, onClosed() {} })
  const got = handlers.get('task.get')!({ id: 'a' })
  give(reading([task({ id: 'a', description: 'Line one\nline two' })]))
  assert.equal((await got).description, 'Line one\nline two')
  await running.stop()
})

test('the panel gets every dated task, the first undated ones, and one line of a description', () => {
  const undated = Array.from({ length: TASKS_SENT + 3 }, (_, i) => task({ id: `u${i}` }))
  const todo: Todo = { ...EMPTY_TODO, ...reading([...undated, task({ id: 'dated', due: '2026-12-20', description: 'Line one\nline two' })]), tasksAt: 1 }
  const sent = todoForPanel(todo)
  assert.deepEqual([sent.tasks!.length, sent.moreTasks, sent.tasks!.at(-1)!.description], [TASKS_SENT + 1, 3, 'Line one'])
  assert.deepEqual(todoForPanel(todo, new Set(['u0', 'dated'])).tasks!.map(t => t.id).slice(0, 2), ['u1', 'u2'])
  const long = { ...todo, tasks: undated.map(t => ({ ...t, content: 'x'.repeat(1000), description: 'y' })) }
  const short = todoForPanel(long)
  assert.ok(Buffer.byteLength(JSON.stringify(short)) <= POST_MAX)
  assert.equal(short.tasks!.length + short.moreTasks, undated.length)
  assert.ok(short.tasks!.length > 0)
})
