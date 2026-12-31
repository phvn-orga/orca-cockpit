import { assert, test } from 'orca/testing'

import type { SessionRefusal, SessionTopic } from '../src/api'
import { dropAnswer, dropReply, isAnswered, isFieldOpen, isOnlyAsk, keepAnswer, keptAnswers, nextAsk, noReplies, openAnswer, ownAnswer, refuseReply as refuse, setDraft, settleReplies, startAnswers, startReply, takeBack, takesAnswers, untold } from '../src/replies'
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

// ---- One question at a time ----

const ASKS = ['Label', 'Fees', 'Button'].map(step => ({ step, question: `${step}?` }))
type Told = NonNullable<SessionTopic['answers']>[number]
const told = (step: string, text: string, over: Partial<Told> = {}): Told => ({ step, question: `${step}?`, text, at: 11, readAt: null, ...over })
const asking = (over: Partial<SessionTopic> = {}) => topic({ label: 'One', state: 'awaiting', asks: ASKS, answers: [], updatedAt: 5, ...over })
const kept = (r: Replies, t = asking()) => keptAnswers(r, KEY, t).map(a => [a.step, a.text])
/** Types an answer and keeps it. */
const keep = (r: Replies, step: string, text: string) => {
  openAnswer(r, KEY, step)
  setDraft(r, KEY, step, text)
  return keepAnswer(r, KEY, step)
}
const sentTo = (r: Replies, step: string, updatedAt = 5) => untold(r, KEY, updatedAt, step).map(s => s.text)

test('a topic takes an answer to each question when its mod says so; it is answered once all are', () => {
  assert.deepEqual([takesAnswers(asking()), takesAnswers(asking({ answers: undefined })), takesAnswers(asking({ asks: [] })), takesAnswers(asking({ state: 'done' }))], [true, false, false, false])
  const answers = ASKS.map(a => told(a.step, 'Yes'))
  assert.deepEqual([[], answers.slice(1), answers].map(a => isAnswered(asking({ answers: a }))), [false, false, true])
  assert.ok(isAnswered(asking({ replies: [{ text: 'You choose', at: 11, readAt: null }] })))
})

test('answers are kept one after the other, then go together in the order of the questions', () => {
  const r = noReplies()
  const t = asking()
  assert.equal(nextAsk(r, KEY, t), 'Label')
  keep(r, 'Button', ' Pay now ')
  assert.equal(nextAsk(r, KEY, t, 'Button'), 'Label')
  keep(r, 'Label', 'In 3 parts')
  assert.deepEqual([nextAsk(r, KEY, t, 'Label'), isOnlyAsk(r, KEY, t, 'Fees')], ['Fees', false])
  assert.deepEqual(startAnswers(r, KEY, t, 10).map(s => [s.ask?.step, s.text, s.at]), [['Label', 'In 3 parts', 10], ['Button', 'Pay now', 10]])
  assert.deepEqual([kept(r), sentTo(r, 'Label'), sentTo(r, 'Fees'), untold(r, KEY, 5)], [[], ['In 3 parts'], [], []])
  // Alone to wait, the last one goes at once.
  assert.deepEqual([nextAsk(r, KEY, t), isOnlyAsk(r, KEY, t, 'Fees')], ['Fees', true])
  assert.deepEqual(startAnswers(r, KEY, t, 12), [])
})

test('an answer kept can be changed, left as it was, or emptied', () => {
  const r = noReplies()
  keep(r, 'Fees', 'Hide it')
  openAnswer(r, KEY, 'Fees')
  assert.equal(ownAnswer(r, KEY, 'Fees').draft, 'Hide it')
  setDraft(r, KEY, 'Fees', 'Hide it when')
  // Sent from there, it goes as it reads.
  assert.deepEqual(kept(r), [['Fees', 'Hide it when']])
  dropAnswer(r, KEY, 'Fees')
  assert.deepEqual([kept(r), isFieldOpen(r, KEY, 'Fees')], [[['Fees', 'Hide it']], false])
  assert.equal(keep(r, 'Fees', '  '), false)
  assert.deepEqual([kept(r), nextAsk(r, KEY, asking(), 'Label')], [[], 'Fees'])
})

test('one field is open at a time, but one that holds text stays', () => {
  const r = noReplies()
  openAnswer(r, KEY, 'Label')
  openAnswer(r, KEY, 'Fees')
  assert.deepEqual([isFieldOpen(r, KEY, 'Label'), isFieldOpen(r, KEY, 'Fees')], [false, true])
  setDraft(r, KEY, 'Fees', 'Hide')
  openAnswer(r, KEY, 'Button')
  assert.deepEqual([isFieldOpen(r, KEY, 'Fees'), isFieldOpen(r, KEY, 'Button')], [true, true])
})

test('once the session tells of an answer, the panel leaves it to the session', () => {
  const r = noReplies()
  keep(r, 'Label', 'In 3 parts')
  startAnswers(r, KEY, asking(), 10)
  settleReplies(r, 's1', [asking({ answers: [told('Fees', 'In 3 parts')] })])
  assert.deepEqual(sentTo(r, 'Label'), ['In 3 parts'], 'the same text to another question')
  settleReplies(r, 's1', [asking({ answers: [told('Label', 'In 3 parts')] })])
  assert.deepEqual(sentTo(r, 'Label'), [])
  settleReplies(r, 's1', [asking({ updatedAt: 12 })])
  assert.deepEqual(r.sent[KEY], [])
})

test('refused answers come back each on its question, not sent, the reason once', () => {
  const r = noReplies()
  keep(r, 'Label', 'In 3 parts')
  keep(r, 'Fees', 'Hide it')
  startAnswers(r, KEY, asking(), 10)
  const said = refusal(20, { text: 'Answer to…', answers: [told('Label', 'In 3 parts'), told('Fees', 'Hide it')] })
  assert.equal(refuseReply(r, 's1', said, [asking()], 0), 'Label: In 3 parts\n\nFees: Hide it')
  assert.deepEqual([kept(r), r.sent[KEY], r.failed[KEY]?.reason, r.failed[KEY]?.isBack, r.drafts[KEY]], [[['Label', 'In 3 parts'], ['Fees', 'Hide it']], [], said.reason, true, undefined])
  assert.equal(refuseReply(r, 's1', said, [asking()], 20), null)
  startAnswers(r, KEY, asking(), 30)
  assert.equal(r.failed[KEY], undefined)
})

test('answers sent before the panel was loaded come back on their questions too', () => {
  const r = noReplies()
  refuse(r, 's1', refusal(20, { text: 'Answer to…', answers: [told('Fees', 'Hide it')] }), [asking({ answers: [told('Label', 'In 3 parts')] })], undefined)
  assert.deepEqual([kept(r), r.drafts[KEY]], [[['Fees', 'Hide it']], undefined])
})

test('an answer that comes back on a question with another one is shown beside it', () => {
  const r = noReplies()
  keep(r, 'Fees', 'Hide it')
  const sent = startAnswers(r, KEY, asking(), 10)
  keep(r, 'Fees', 'Keep it')
  takeBack(r, KEY, sent, 'The session does not answer')
  assert.deepEqual([kept(r), r.failed[KEY]], [[['Fees', 'Keep it']], { text: 'Fees: Hide it', reason: 'The session does not answer', isBack: false }])
})

test('what is typed for a question outlives an update of the topic, and goes to the whole topic when the question goes', () => {
  const r = noReplies()
  keep(r, 'Label', 'In 3 parts')
  openAnswer(r, KEY, 'Fees')
  setDraft(r, KEY, 'Fees', 'Hide')
  // The agent words the questions anew.
  settleReplies(r, 's1', [asking({ asks: ASKS.map(a => ({ ...a, question: 'Anew?' })), updatedAt: 6 })])
  assert.deepEqual([kept(r), ownAnswer(r, KEY, 'Fees').draft, r.answering?.step], [[['Label', 'In 3 parts']], 'Hide', 'Fees'])
  settleReplies(r, 's1', [asking({ asks: [ASKS[2]!], updatedAt: 7 })])
  assert.deepEqual([r.drafts[KEY], r.answering, r.replying, r.own[KEY]?.size], ['Label: In 3 parts\n\nFees: Hide', null, KEY, 0])
})

test('a refusal heard late leaves alone the questions answered since', () => {
  const r = noReplies()
  const said = refusal(20, { text: 'Answer to…', answers: [told('Label', 'Old'), told('Fees', 'Hide it')] })
  refuse(r, 's1', said, [asking({ answers: [told('Label', 'New', { at: 30 })] })], undefined)
  assert.deepEqual(kept(r), [['Fees', 'Hide it']])
  assert.equal(refuse(noReplies(), 's1', { ...said, answers: [told('Label', 'Old')] }, [asking({ answers: [told('Label', 'New', { at: 30 })] })], undefined), null)
})

test('answers not sent when the agent closes the topic are told, with their text', () => {
  const r = noReplies()
  keep(r, 'Label', 'In 3 parts')
  assert.deepEqual(settleReplies(r, 's1', [asking()]), [])
  assert.deepEqual(settleReplies(r, 's1', [asking({ state: 'done', asks: [] })]), ['One'])
  assert.deepEqual([r.drafts[KEY], r.failed[KEY]], ['Label: In 3 parts', { text: 'Label: In 3 parts', reason: 'The agent closed the topic', isBack: true }])
  assert.deepEqual(settleReplies(r, 's1', [asking({ state: 'done', asks: [] })]), [])
})
