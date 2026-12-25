import { assert, test } from 'orca/testing'

import type { SessionCoach } from '../src/api'
import { addDays, bandsOf, blockingIn, dayText, daysBetween, dueText, nextMonday, pausedIn, pressingOf } from '../src/today'
import { NOW, TODAY, task } from './tasks-fixture'

const ids = (tasks: { id: string }[]) => tasks.map(t => t.id)

test('each task goes in its band, the most pressing first', () => {
  const bands = bandsOf(
    [
      task({ id: 'yesterday', due: '2026-09-15' }),
      task({ id: 'older', due: '2026-09-14T09:00:00' }),
      task({ id: 'older-p1', due: '2026-09-14T09:00:00', priority: 4 }),
      task({ id: 'plain', due: TODAY }),
      task({ id: 'past-hour', due: '2026-09-16T18:00:00' }),
      task({ id: 'p2', due: TODAY, priority: 3 }),
      task({ id: 'this-minute', due: '2026-09-16T18:42:00', priority: 2 }),
      task({ id: 'night', due: '2026-09-16T21:30:00', priority: 4 }),
      task({ id: 'evening', due: '2026-09-16T20:00:00' }),
      task({ id: 'far', due: '2026-10-02' }),
      task({ id: 'tomorrow', due: '2026-09-17' }),
      task({ id: 'someday' }),
    ],
    NOW,
  )
  assert.deepEqual(ids(bands.late), ['older-p1', 'older', 'yesterday'])
  assert.deepEqual(ids(bands.now), ['p2', 'this-minute', 'plain', 'past-hour'])
  assert.deepEqual(ids(bands.later), ['evening', 'night'])
  assert.deepEqual(ids(bands.upcoming), ['tomorrow', 'far'])
  assert.deepEqual(ids(bands.undated), ['someday'])
})

test('a routine shows on its day, and its next date is not upcoming', () => {
  const routine = (due: string) => task({ id: due, due, isRecurring: true, recurrence: 'every day' })
  const bands = bandsOf([routine('2026-09-17'), routine('2026-09-16T20:00:00'), routine('2026-09-15')], NOW)
  assert.deepEqual([ids(bands.late), ids(bands.later), ids(bands.upcoming)], [['2026-09-15'], ['2026-09-16T20:00:00'], []])
})

test('what blocks is what the coach says, but for a task done, moved or unknown since', () => {
  const coach: SessionCoach = { blocking: ['a', 'gone', 'moved', 'undated'].map(id => ({ id, title: id, since: null, rule: 'timed' })), readAt: 0, pausedUntil: null, isFree: false, block: 'timed', except: '' }
  const tasks = [task({ id: 'a', due: TODAY }), task({ id: 'moved', due: '2026-09-17' }), task({ id: 'undated' }), task({ id: 'other', due: TODAY })]
  assert.deepEqual(ids(blockingIn(tasks, coach, NOW)), ['a'])
  assert.deepEqual(blockingIn(tasks, null, NOW), [])
  // Prompts go through while it is paused, or in a conversation it left free.
  assert.deepEqual(blockingIn(tasks, { ...coach, pausedUntil: NOW + 1 }, NOW), [])
  assert.deepEqual(ids(pausedIn(tasks, { ...coach, pausedUntil: NOW + 1 }, NOW)), ['a'])
  assert.deepEqual([pausedIn(tasks, coach, NOW), pausedIn(tasks, { ...coach, pausedUntil: NOW + 1, isFree: true }, NOW)], [[], []])
  assert.deepEqual(ids(blockingIn(tasks, { ...coach, pausedUntil: NOW }, NOW)), ['a'])
  assert.deepEqual(blockingIn(tasks, { ...coach, isFree: true }, NOW), [])
  // A late task that blocks counts once.
  const late = [task({ id: 'a', due: '2026-09-15' }), task({ id: 'b', due: '2026-09-15' })]
  const pressing = pressingOf(late, coach, NOW)
  assert.deepEqual([ids(pressing.blocking), ids(pressing.late)], [['a'], ['b']])
})

test('days add up over months and changes of the clocks', () => {
  assert.equal(addDays('2026-10-24', 2), '2026-10-26')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2)
  assert.deepEqual([nextMonday('2026-09-16'), nextMonday('2026-09-20'), nextMonday('2026-09-21')], ['2026-09-21', '2026-09-21', '2026-09-28'])
})

test('a date reads as near as it is', () => {
  const due = (day: string, time = '') => dueText(day, time, TODAY)
  assert.deepEqual([due(''), due('2026-09-14', '09:00'), due('2026-09-15'), due(TODAY), due(TODAY, '20:00')], ['', '2 days late', '1 day late', 'Today', '20:00'])
  assert.deepEqual([due('2026-09-17'), due('2026-09-18', '09:00'), due('2026-09-22')], ['Tomorrow', 'Friday 09:00', 'Tuesday'])
  assert.equal(dayText('2026-10-02', TODAY), '2 Oct')
  assert.equal(dayText('2027-10-02', TODAY), '2 Oct 2027')
})
