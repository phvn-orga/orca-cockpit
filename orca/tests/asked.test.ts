import { assert, test } from 'orca/testing'

import { stillAsked, withAsk } from '../src/asked'
import type { Asked } from '../src/asked'
import type { SessionState } from '../src/api'
import { autoModel, posted } from './sample'

const now = Date.now()
const HOUR = 3_600_000
const still = (asked: Asked, over: Partial<SessionState> = {}, isEnded = false) => Object.entries(stillAsked(asked, { state: posted(now, over), isEnded }, now)).map(([key, ask]) => `${key} ${ask!.value}`)
const refusal = (action: 'pin' | 'auto' | 'coachPause', at = now) => ({ at, action, reason: 'No' })

test('a choice is awaited until the session shows it, however long the turn', () => {
  const asked = withAsk({}, 'pin', 'opus', posted(now))
  assert.deepEqual(still(asked), ['pin opus'])
  assert.deepEqual(still(asked, { autoModel: autoModel(now, { pin: 'haiku' }) }), ['pin opus'])
  assert.deepEqual(still(asked, { autoModel: autoModel(now, { pin: 'opus' }) }), [])
  // Back to auto is one too, and a session that says nothing settles nothing.
  assert.deepEqual(still(withAsk({}, 'pin', '', null)), [])
  assert.equal(stillAsked(asked, { state: null, isEnded: false }, now), asked)
})

test('another choice made meanwhile takes the place of the first', () => {
  const asked = withAsk(withAsk({}, 'pin', 'opus', posted(now)), 'pin', 'sonnet', posted(now))
  assert.deepEqual(still(asked, { autoModel: autoModel(now, { pin: 'opus' }) }), ['pin sonnet'])
})

test('a refusal of that action ends it, not an older one nor that of another', () => {
  const before = posted(now, { refusal: refusal('pin', now - 9) })
  const asked = withAsk(withAsk({}, 'pin', 'opus', before), 'pause', 'on', before)
  assert.deepEqual(still(asked, { refusal: before.refusal }), ['pin opus', 'pause on'])
  assert.deepEqual(still(asked, { refusal: refusal('coachPause') }), ['pin opus'])
  assert.deepEqual(still(asked, { refusal: refusal('auto') }), ['pause on'])
})

test('nothing is awaited of a session that ended', () => {
  assert.deepEqual(still(withAsk({}, 'pin', 'opus', null), {}, true), [])
})

test('a pause and its end, and how long the cache is kept', () => {
  const coach = posted(now).coach!
  const paused = { coach: { ...coach, pausedUntil: now + HOUR } }
  assert.deepEqual([still(withAsk({}, 'pause', 'on', null)), still(withAsk({}, 'pause', 'on', null), paused)], [['pause on'], []])
  assert.deepEqual([still(withAsk({}, 'pause', 'off', null), paused), still(withAsk({}, 'pause', 'off', null))], [['pause off'], []])
  // A free conversation is not resumed yet.
  assert.deepEqual(still(withAsk({}, 'pause', 'off', null), { coach: { ...coach, isFree: true } }), ['pause off'])
  assert.deepEqual([still(withAsk({}, 'warm', '4h', null)), still(withAsk({}, 'warm', 'off', null))], [[], ['warm off']])
})
