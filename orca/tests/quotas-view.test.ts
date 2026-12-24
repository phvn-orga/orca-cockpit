import { assert, test } from 'orca/testing'

import { EMPTY_LIVE } from '../src/model'
import type { Live, Sample } from '../src/model'
import { quotasFoot, quotasOf } from '../src/view/quotas'

const HOUR = 3_600_000
const now = new Date(2026, 0, 7, 12).getTime()
const live = (percent: number, resetsAt: number | null, over: { name?: string; at?: number; samples?: Sample[] } = {}): Live => {
  const { name = 'five_hour', at = now, samples = [] } = over
  return { ...EMPTY_LIVE, quotas: { at, windows: [{ name, percent, resetsAt }] }, quotaHistory: { [name]: samples } }
}
const first = (l: Live) => quotasOf(l, now)[0]!

test('foretells the end of a window at its pace', () => {
  const q = first(live(42, now + 2.5 * HOUR, { samples: [{ at: now - HOUR, percent: 20 }] }))
  assert.deepEqual([q.title, q.percent, q.elapsed, q.ahead], ['5 hours', 42, 50, 84])
  assert.equal(q.curve?.points.length, 3)
})

test('stops the forecast at the top of the scale', () => {
  const { curve, ahead } = first(live(80, now + 2.5 * HOUR, { samples: [{ at: now - HOUR, percent: 20 }] }))
  assert.equal(ahead, 160)
  assert.deepEqual(curve?.ahead, [0.625, 100])
})

test('foretells nothing on the first answer of a window', () => {
  assert.equal(first(live(3, now + 4.9 * HOUR)).ahead, null)
})

test('does not know what is used of a window reset since the reading', () => {
  const l = live(82, now - HOUR, { at: now - 3 * HOUR })
  assert.equal(first(l).percent, null)
  const html = quotasFoot(l, quotasOf(l, now), false, now)
  assert.ok(!html.includes('82%'))
  assert.ok(html.includes('Reset at 11:00'))
})

test('says the age of an old reading, unfolded or not', () => {
  const old = live(50, now + HOUR, { at: now - 3 * HOUR })
  assert.ok(quotasFoot(old, quotasOf(old, now), false, now).includes('3h 00m ago'))
  const fresh = live(50, now + HOUR)
  assert.ok(!quotasFoot(fresh, quotasOf(fresh, now), false, now).includes(' ago'))
})

test('shows a window it does not know by its name', () => {
  assert.equal(first(live(10, null, { name: 'seven_day_opus' })).title, 'Week, Opus')
  const other = first(live(10, now + HOUR, { name: 'one_day' }))
  assert.deepEqual([other.title, other.percent, other.elapsed], ['one day', 10, null])
})
