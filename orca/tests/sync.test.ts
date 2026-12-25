import { assert, test } from 'orca/testing'

import type { Task } from '../src/model'
import { changed, createSync } from '../src/sync'
import type { Failure, Reading } from '../src/todoist'
import { task, until, wait } from './worker-fixtures'

const reading = (tasks: Task[] = []): Reading => ({ tasks, projects: [], sections: [], labels: [] })

/** A reader that counts its readings and holds each one until `release`. */
const reader = (everyMs = 60_000) => {
  let waiting: ((r: Reading | Failure) => void)[] = []
  const got: (Reading | Failure)[] = []
  let count = 0
  const sync = createSync({
    read: () => {
      count++
      return new Promise<Reading | Failure>(done => waiting.push(done))
    },
    on: r => got.push(r),
    everyMs,
  })
  const release = async (r: Reading | Failure = reading()) => {
    const all = waiting
    waiting = []
    for (const done of all) done(r)
    await wait()
  }
  return { sync, got, count: () => count, release }
}

test('one reading runs at a time: asked during one, another follows, once', async () => {
  const r = reader()
  let isOver = false
  void r.sync.read()
  void r.sync.read()
  void r.sync.read().then(() => (isOver = true))
  assert.equal(r.count(), 1)
  await r.release()
  // The reading under way may have come before the change: one more follows it, and whoever asked waits for it.
  assert.deepEqual([r.count(), isOver], [2, false])
  await r.release()
  assert.deepEqual([r.count(), r.got.length, isOver], [2, 2, true])
  r.sync.stop()
})

test('reads on its own at each period, a failed reading included, until stopped', async () => {
  const r = reader(15)
  await until(() => r.count() === 1)
  await r.release('unreachable')
  assert.deepEqual(r.got, ['unreachable'])
  await until(() => r.count() === 2)
  await r.release()
  assert.equal(r.got.length, 2)
  r.sync.stop()
  await r.release()
  const count = r.count()
  await wait(40)
  assert.equal(r.count(), count)
})

test('a change is drawn as Todoist will give it back', () => {
  const t = task({ id: 'a', due: '2026-12-20T08:00:00', isRecurring: true, recurrence: 'every day at 8:00', labels: ['x'] })
  assert.deepEqual(changed(t, {}), t)
  assert.deepEqual(changed(t, { content: 'New', description: 'd', labels: [], priority: 4, place: { projectId: 'p1', sectionId: null } }), { ...t, content: 'New', description: 'd', labels: [], priority: 4, projectId: 'p1', sectionId: null })
  assert.deepEqual(changed(t, { due: null }), { ...t, due: null, isRecurring: false, recurrence: null })
  assert.deepEqual(changed(t, { due: { date: '2026-12-24', time: '', recurrence: '' } }), { ...t, due: '2026-12-24', isRecurring: false, recurrence: null })
  assert.deepEqual(changed(t, { due: { date: '2026-12-24', time: '09:00', recurrence: 'every week' } }), { ...t, due: '2026-12-24T09:00:00', recurrence: 'every week' })
})
