import { assert, test } from 'orca/testing'

import { noAnswers, settleAnswers, startAnswer } from '../src/approvals'
import type { Attention } from '../src/model'

const waits = (updatedAt: number, state: 'pending' | 'correcting' = 'pending', refusedAt?: number): Attention => ({
  id: 'r',
  kind: 'approval',
  sessionId: 'a',
  title: 'Merge it',
  detail: '',
  at: updatedAt,
  topic: null,
  url: null, pull: null,
  approval: { id: 3, action: 'Merge it', target: 'acme/shop#4', reason: 'loss', ifRefused: 'It stays open.', links: [], state, updatedAt },
  ...(refusedAt === undefined ? {} : { refusal: { at: refusedAt, action: 'approval' as const, reason: 'It changed', request: 3 } }),
})

test('an answer goes once, and an empty correction does not go', () => {
  const a = noAnswers()
  assert.equal(startAnswer(a, 'r', 'correct', 1, 10), null)
  assert.ok(startAnswer(a, 'r', 'approve', 1, 10))
  assert.equal(startAnswer(a, 'r', 'refuse', 1, 11), null)
  a.unopened.r = 'This file cannot be read'
  settleAnswers(a, [waits(1)])
  assert.ok(a.sent.r && a.unopened.r)
  settleAnswers(a, [])
  assert.deepEqual(a, noAnswers())
})

test('a correction stays in sight until the request is updated', () => {
  const a = noAnswers()
  a.writing = 'r'
  a.drafts.r = ' 5 days '
  assert.equal(startAnswer(a, 'r', 'correct', 1, 10)?.text, '5 days')
  assert.equal(a.writing, null)
  settleAnswers(a, [waits(2, 'correcting')])
  assert.equal(a.sent.r?.text, '5 days')
  settleAnswers(a, [waits(3)])
  assert.equal(a.sent.r, undefined)
})

test('a refused correction comes back to its field with the reason; an older refusal is another answer’s', () => {
  const a = noAnswers()
  a.drafts.r = '5 days'
  startAnswer(a, 'r', 'correct', 1, 10)
  settleAnswers(a, [waits(1, 'pending', 9)])
  assert.ok(a.sent.r)
  settleAnswers(a, [waits(1, 'pending', 12)])
  assert.deepEqual([a.sent.r, a.drafts.r, a.failed.r], [undefined, '5 days', 'It changed'])
})
