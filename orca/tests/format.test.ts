import { assert, test } from 'orca/testing'

import { ago, compact, countdown, dayClock, esc, modelName, partOf, plural, rate, size, spent } from '../src/format'

const MIN = 60_000

test('writes a length of time as precisely as its size calls for', () => {
  assert.deepEqual([48_000, 72_000, 26 * MIN, 128 * MIN, 72 * 60 * MIN, -5].map(spent), ['48s', '1m 12s', '26 min', '2h 08m', '3 days', '0s'])
  assert.deepEqual([30_000, 4.5 * MIN, 180 * MIN].map(ago), ['just now', '4 min ago', '3h 00m ago'])
  assert.equal(countdown(41 * MIN + 18_000), '41:18')
})

test('names the day of an hour unless it is today', () => {
  const now = new Date(2026, 0, 7, 12).getTime()
  assert.equal(dayClock(new Date(2026, 0, 7, 20, 50).getTime(), now), '20:50')
  assert.equal(dayClock(new Date(2026, 0, 9, 14).getTime(), now), 'Fri 14:00')
})

test('writes counts and sizes in the unit that suits them', () => {
  assert.deepEqual([940, 8200, 346_400, 999_600, 1_200_000].map(compact), ['940', '8.2k', '346k', '1M', '1.2M'])
  assert.deepEqual([620, 1434, 968_704, 3_774_874].map(size), ['620 MiB', '1.4 GiB', '946 GiB', '3.6 TiB'])
  assert.equal(partOf(39_212, 64_512), '38.3 of 63 GiB')
  assert.equal(partOf(920, 8192), '920 MiB of 8 GiB')
  assert.deepEqual([310, 2458].map(rate), ['310 KiB/s', '2.4 MiB/s'])
  assert.deepEqual([plural(1, 'process', 'processes'), plural(2, 'task')], ['1 process', '2 tasks'])
})

test('names a model from its id', () => {
  assert.deepEqual(['claude-opus-5-5', 'opus', 'claude-haiku-4-5-20251001', 'claude-opus-5-5[1m]', 'Some Model'].map(modelName), ['Opus 5.5', 'Opus', 'Haiku 4.5', 'Opus 5.5', 'Some Model'])
})

test('leaves nothing of a text that HTML would read', () => {
  assert.ok(!/[<>"']/.test(esc(`<img src="x" onerror='y'>`)))
})
