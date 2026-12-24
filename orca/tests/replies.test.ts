import { assert, test } from 'orca/testing'

import type { SessionRefusal } from '../src/api'
import { dropReply, noReplies, refuseReply, startReply, takeBack } from '../src/replies'

const KEY = 's1:One'
const typed = (text: string) => ({ ...noReplies(), replying: KEY, drafts: { [KEY]: text } as Record<string, string> })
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
