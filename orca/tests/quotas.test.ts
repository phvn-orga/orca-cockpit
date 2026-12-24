import { assert, test } from 'orca/testing'

import { KEEP_MS, NO_QUOTAS, STEP_MS, addSample, historyFrom, withQuotas } from '../src/quotas'

const T = 1_000_000_000
const reading = (at: number, percent: number) => ({ at, windows: [{ name: 'five_hour', percent, resetsAt: null }] })

test('keeps the newest reading any session posted, with the history of each window', () => {
  const one = withQuotas(NO_QUOTAS, reading(T, 10))
  const two = withQuotas(one, { at: T + STEP_MS, windows: [...reading(0, 12).windows, { name: 'seven_day', percent: 3, resetsAt: 5 }] })
  assert.equal(two.quotas!.at, T + STEP_MS)
  assert.deepEqual(two.quotaHistory, { five_hour: [{ at: T, percent: 10 }, { at: T + STEP_MS, percent: 12 }], seven_day: [{ at: T + STEP_MS, percent: 3 }] })
  // A session that answered earlier knows less, and one that answered nothing knows nothing.
  assert.equal(withQuotas(two, reading(T, 11)), two)
  assert.equal(withQuotas(two, null), two)
})

test('a history holds six hours, a sample a minute, and no run of equal ones', () => {
  const add = (history: { at: number; percent: number }[], ...next: [number, number][]) => next.reduce((h, [at, percent]) => addSample(h, at, percent), history)
  assert.deepEqual(add([], [T, 1], [T + 1000, 2], [T + 2000, 3]), [{ at: T, percent: 1 }, { at: T + 2000, percent: 3 }])
  assert.deepEqual(add([], [T, 1], [T + STEP_MS, 1], [T + 2 * STEP_MS, 1], [T + 3 * STEP_MS, 4]), [{ at: T, percent: 1 }, { at: T + 2 * STEP_MS, percent: 1 }, { at: T + 3 * STEP_MS, percent: 4 }])
  assert.deepEqual(add([{ at: T, percent: 1 }], [T + KEEP_MS + 1, 2]), [{ at: T + KEEP_MS + 1, percent: 2 }])
  // Read every ten seconds for six hours, it stays a sample a minute.
  let long: { at: number; percent: number }[] = []
  for (let i = 0; i <= KEEP_MS / 10_000; i++) long = addSample(long, T + i * 10_000, i / 100)
  assert.ok(long.length > 300 && long.length <= KEEP_MS / STEP_MS + 2, String(long.length))
})

test('what the storage holds is read back, and anything else is left out', () => {
  const history = { five_hour: [{ at: T, percent: 1 }] }
  assert.deepEqual(historyFrom(JSON.parse(JSON.stringify(history))), history)
  assert.deepEqual([historyFrom(null), historyFrom('x'), historyFrom({ a: 1, b: [{ at: 'x' }, 2] })], [{}, {}, { b: [] }])
})
