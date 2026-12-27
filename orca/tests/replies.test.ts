import { assert, test } from 'orca/testing'

import type { SessionRefusal, SessionTopic } from '../src/api'
import { dropReply, noReplies, refuseReply as refuse, settleReplies, startReply, takeBack, untold } from '../src/replies'
import type { Replies } from '../src/replies'
import { topic } from './worker-fixtures'

const KEY = 's1:One'
const typed = (text: string) => ({ ...noReplies(), replying: KEY, drafts: { [KEY]: text } as Record<string, string> })
/** A refusal by a topics mod that publishes no reply, heard after others. */
const refuseReply = (r: Replies, sessionId: string, x: SessionRefusal, topics: SessionTopic[] = [], heardAt: number | undefined = 1) => refuse(r, sessionId, x, topics, heardAt)
const refusal = (at: number, over: Partial<SessionRefusal> = {}): SessionRefusal => ({ at, action: 'reply', topic: 'One', reason: 'No open topic has this name', ...over })

test('a reply goes once, and what is typed after it stays', () => {
  const r = typed(' Go on ')
  assert.equal(startReply(r, KEY, 10, 0)?.text, 'Go on')
  assert.equal(startReply(r, KEY, 11, 0), null)
  r.drafts[KEY] = 'And then'
  assert.deepEqual([r.sent[KEY]!.map(s => s.text), r.drafts[KEY]], [['Go on'], 'And then'])
})

test('a reply refused long after comes back into its field', () => {
  const r = typed('Go on')
  startReply(r, KEY, 10, 0)
  assert.equal(refuseReply(r, 's1', refusal(9)), null, 'about an earlier one')
  assert.equal(refuseReply(r, 's2', refusal(900)), null)
  assert.equal(refuseReply(r, 's1', refusal(900, { action: 'pin', topic: undefined })), null)
  assert.equal(refuseReply(r, 's1', refusal(900)), 'Go on')
  assert.deepEqual([r.sent[KEY], r.drafts[KEY], r.failed[KEY]], [[], 'Go on', { text: 'Go on', reason: 'No open topic has this name', isBack: true }])
  // The session posts its last refusal again with every state.
  r.drafts[KEY] = 'Go on, please'
  assert.equal(refuseReply(r, 's1', refusal(900)), null)
  assert.equal(r.drafts[KEY], 'Go on, please')
  startReply(r, KEY, 901, 0)
  assert.deepEqual([r.failed[KEY], refuseReply(r, 's1', refusal(900))], [undefined, null])
})

test('what was typed since is kept, the refused text beside it', () => {
  const r = typed('Go on')
  startReply(r, KEY, 10, 0)
  r.drafts[KEY] = 'Another'
  refuseReply(r, 's1', refusal(20))
  assert.deepEqual([r.drafts[KEY], r.failed[KEY]?.text, r.failed[KEY]?.isBack], ['Another', 'Go on', false])
  dropReply(r, KEY)
  assert.deepEqual([r.replying, r.drafts[KEY], r.failed[KEY]], [null, '', undefined])
})

test('the replies still waiting come back together, not one the agent has read', () => {
  const r = typed('Read')
  startReply(r, KEY, 10, 0)
  for (const [text, at] of [['First', 30], ['Second', 40]] as const) {
    r.drafts[KEY] = text
    startReply(r, KEY, at, 20)
  }
  assert.equal(refuseReply(r, 's1', refusal(50)), 'First\n\nSecond')
})

test('one the worker did not take comes back alone', () => {
  const r = typed('First')
  startReply(r, KEY, 10, 0)
  r.drafts[KEY] = 'Second'
  takeBack(r, KEY, [startReply(r, KEY, 20, 0)!], 'The session does not answer')
  assert.deepEqual([r.sent[KEY]!.map(s => s.text), r.drafts[KEY]], [['First'], 'Second'])
})

const one = (texts: string[], over: Partial<SessionTopic> = {}) => [topic({ label: 'One', updatedAt: 5, ...(texts.length ? { replies: texts.map((text, i) => ({ text, at: 11 + i, readAt: null })) } : {}), ...over })]
const shown = (r: Replies, updatedAt = 5) => untold(r, KEY, updatedAt).map(s => s.text)

test('once the session tells of a reply, the panel leaves it to the session, and forgets it with it', () => {
  const r = typed('Go on')
  const reply = startReply(r, KEY, 10, 5)!
  settleReplies(r, 's1', one([]))
  assert.deepEqual(shown(r), ['Go on'], 'not told of yet')
  settleReplies(r, 's1', one(['Go on']))
  assert.deepEqual(shown(r), [])
  // The worker answers after the session did.
  reply.isSending = false
  assert.equal(r.sent[KEY]!.length, 1)
  settleReplies(r, 's1', one([], { updatedAt: 12 }))
  assert.deepEqual(r.sent[KEY], [])
})

test('a reply the agent read is not given back by the refusal of a later one, once the topic no longer holds it', () => {
  const r = typed('First')
  startReply(r, KEY, 10, 5)
  r.drafts[KEY] = 'Second'
  startReply(r, KEY, 11, 5)
  const read = [{ text: 'First', at: 11, readAt: 12 }]
  settleReplies(r, 's1', one([], { replies: [...read, { text: 'Second', at: 13, readAt: null }] }))
  const said = refusal(20, { text: 'Second' })
  assert.equal(refuseReply(r, 's1', said, one([], { replies: read }), 0), 'Second')
  settleReplies(r, 's1', one([], { replies: read }))
  // The session posts its last refusal again with every state.
  assert.equal(refuseReply(r, 's1', said, one([], { updatedAt: 30 }), 20), null)
  settleReplies(r, 's1', one([], { updatedAt: 30 }))
  assert.deepEqual([r.sent[KEY], r.drafts[KEY], r.failed[KEY]?.text], [[], 'Second', 'Second'])
})

test('a reply gone from its topic unread, before its refusal is heard, stays until it is', () => {
  const r = typed('Go on')
  startReply(r, KEY, 10, 5)
  settleReplies(r, 's1', one(['Go on']))
  settleReplies(r, 's1', one([]))
  assert.deepEqual(shown(r), ['Go on'])
  assert.equal(refuseReply(r, 's1', refusal(20, { text: 'Go on' }), one([]), 0), 'Go on')
  assert.deepEqual(r.sent[KEY], [])
})

test('a refusal gives back the replies the topic no longer holds', () => {
  const r = typed('First')
  startReply(r, KEY, 10, 5)
  r.drafts[KEY] = 'Second'
  startReply(r, KEY, 11, 5)
  settleReplies(r, 's1', one(['First', 'Second']))
  // Updated meanwhile by an agent that has not read them.
  assert.equal(refuseReply(r, 's1', refusal(20, { text: 'Second' }), one([], { updatedAt: 15 })), 'First\n\nSecond')
  settleReplies(r, 's1', one([]))
  assert.equal(r.drafts[KEY], 'First\n\nSecond')
  assert.equal(refuseReply(r, 's1', refusal(20, { text: 'Second' }), one([]), 20), null)
})

test('a reply sent before the panel was loaded comes back with its text, unless the topic moved on', () => {
  const said = refusal(20, { text: 'Go on' })
  const back = (topics: SessionTopic[], heardAt?: number) => {
    const r = noReplies()
    return [refuse(r, 's1', said, topics, heardAt), r.drafts[KEY]]
  }
  assert.deepEqual(back(one([])), ['Go on', 'Go on'])
  assert.deepEqual(back(one([]), 9), ['Go on', 'Go on'])
  // The first refusal of a session whose state the panel already had.
  assert.deepEqual(back(one(['Another']), 0), ['Go on', 'Go on'])
  for (const [topics, heardAt] of [[one([]), 20], [one([], { updatedAt: 21 }), undefined], [one(['Another']), undefined], [[], undefined]] as const) assert.deepEqual(back([...topics], heardAt), [null, undefined])
})
