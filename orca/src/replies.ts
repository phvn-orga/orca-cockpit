// The replies to the topics: what is being typed, what was sent, and what came
// back, for the whole of a topic or for one of its questions. Once the session
// tells of a reply on its topic, that is what shows. The session says when it
// refuses one, which can be long after: a reply waits for the running turn to
// end. Pure, so the tests cover it.

import type { SessionRefusal, SessionTopic, TopicAnswer } from './api'

type Ask = SessionTopic['asks'][number]

/** `ask`: the question it answers, absent for a reply to the whole topic. `isSending` until the worker took it; `isTold` while the session tells of it, which an older topics mod never does; `isRead` once the agent read it, and no refusal is about it then. */
export type SentReply = { text: string; at: number; ask?: Ask; isSending: boolean; isTold?: boolean; isRead?: boolean }

/** What the person has for one question and has not sent: what is being typed, and the answer kept until they send them all; null for none. */
export type OwnAnswer = { draft: string; kept: string | null }

/** All by `replyKey`, the answers then by the step of their question. */
export type Replies = {
  /** The topic whose reply field is open. */
  replying: string | null
  /** The question whose field is open. */
  answering: { key: string; step: string } | null
  drafts: Record<string, string>
  own: Record<string, Map<string, OwnAnswer>>
  sent: Record<string, SentReply[]>
  /** Why the last ones did not go, and their text; `isBack` when the fields got it back. */
  failed: Record<string, { text: string; reason: string; isBack: boolean }>
}

export const noReplies = (): Replies => ({ replying: null, answering: null, drafts: {}, own: {}, sent: {}, failed: {} })

export const replyKey = (sessionId: string, topic: string) => `${sessionId}:${topic}`

/** Whether each of the topic's questions takes its own answer: an older topics mod, or an older session, takes a reply to the whole only. */
export const takesAnswers = (t: SessionTopic) => t.state !== 'done' && t.answers !== undefined && t.asks.length > 0

/** The person's answer to a question the agent has yet to take into account. */
export const answerTo = (t: SessionTopic, step: string) => t.answers?.filter(a => a.step === step).at(-1)

/** The questions still without an answer. */
export const openAsks = (t: SessionTopic) => t.asks.filter(a => !answerTo(t, a.step))

/** Whether the person replied to an open topic, or answered all it asks, and the agent has yet to take it into account. */
export const isAnswered = (t: SessionTopic) => t.state !== 'done' && (!!t.replies?.length || (!!t.answers?.length && !openAsks(t).length))

/** Whether an open topic asks the person something, answered or not: a question is enough, whatever state the agent gave. */
export const isAsking = (t: SessionTopic) => t.state !== 'done' && (t.state === 'awaiting' || t.asks.length > 0)

/** Whether the topic waits for the person: the one rule of Needs you, of the topic's row and of the session picker. */
export const isAwaiting = (t: SessionTopic) => isAsking(t) && !isAnswered(t)

/** The same text, sent to the same question, or to the whole topic, that the session tells of. */
const toldOf = (t: SessionTopic | undefined, { text, ask }: SentReply) => (ask ? (t?.answers ?? []).filter(a => a.step === ask.step) : (t?.replies ?? [])).filter(s => s.text === text)

/** Those the session does not tell of, to one question or, without `step`, to the whole topic. An older topics mod never does: the agent moves the topic once it has read them. */
export const untold = (r: Replies, key: string, updatedAt: number, step?: string) => (r.sent[key] ?? []).filter(s => updatedAt <= s.at && !s.isTold && s.ask?.step === step)

const EMPTY: OwnAnswer = { draft: '', kept: null }
export const ownAnswer = (r: Replies, key: string, step: string): OwnAnswer => r.own[key]?.get(step) ?? EMPTY

function setOwn(r: Replies, key: string, step: string, own: OwnAnswer): void {
  const all = (r.own[key] ??= new Map())
  if (own.draft || own.kept !== null) all.set(step, own)
  else all.delete(step)
}

/** Whether a question's field shows: the one opened, or one that holds text. */
export const isFieldOpen = (r: Replies, key: string, step: string) => isAnswering(r, key, step) || ownAnswer(r, key, step).draft.trim() !== ''
const isAnswering = ({ answering }: Replies, key: string, step: string) => answering?.key === key && answering.step === step

/** The questions nothing was sent for. */
const unsent = (r: Replies, key: string, t: SessionTopic) => openAsks(t).filter(a => !untold(r, key, t.updatedAt, a.step).length)

/** The answers kept, not sent yet, in the order of the questions; as they read in their field when it is open again. */
export const keptAnswers = (r: Replies, key: string, t: SessionTopic): TopicAnswer[] =>
  t.asks.flatMap(({ step, question }) => {
    const { draft, kept } = ownAnswer(r, key, step)
    return kept === null ? [] : [{ step, question, text: draft.trim() || kept }]
  })

/** The question to answer next, nothing sent nor kept for it: the first after `step`, else the first of all. */
export function nextAsk(r: Replies, key: string, t: SessionTopic, step?: string): string | null {
  const left = unsent(r, key, t).filter(a => ownAnswer(r, key, a.step).kept === null)
  const from = t.asks.findIndex(a => a.step === step)
  return (left.find(a => t.asks.indexOf(a) > from) ?? left[0])?.step ?? null
}

/** Whether an answer goes at once: no other question waits for one. */
export const isOnlyAsk = (r: Replies, key: string, t: SessionTopic, step: string) => unsent(r, key, t).every(a => a.step === step)

/** Opens the field of a question, on the answer kept for it if any. */
export function openAnswer(r: Replies, key: string, step: string): void {
  const { draft, kept } = ownAnswer(r, key, step)
  r.replying = null
  r.answering = { key, step }
  if (!draft && kept !== null) setOwn(r, key, step, { draft: kept, kept })
}

/** Keeps what the field of a question holds, to send later; false, the answer kept before gone, when it holds nothing. */
export function keepAnswer(r: Replies, key: string, step: string): boolean {
  const text = ownAnswer(r, key, step).draft.trim()
  setOwn(r, key, step, { draft: '', kept: text || null })
  if (isAnswering(r, key, step)) r.answering = null
  return text !== ''
}

/** The person puts the field of a question away: the answer kept before stays. */
export function dropAnswer(r: Replies, key: string, step: string): void {
  setOwn(r, key, step, { draft: '', kept: ownAnswer(r, key, step).kept })
  if (isAnswering(r, key, step)) r.answering = null
}

export function setDraft(r: Replies, key: string, step: string, draft: string): void {
  setOwn(r, key, step, { draft, kept: ownAnswer(r, key, step).kept })
}

const send = (r: Replies, key: string, sent: SentReply[], updatedAt: number) => {
  r.sent[key] = [...(r.sent[key] ?? []).filter(s => s.isTold || updatedAt <= s.at), ...sent]
  delete r.failed[key]
}

/** Takes the reply out of its field, which is free for the next one. Null when it holds none. */
export function startReply(r: Replies, key: string, now: number, updatedAt: number): SentReply | null {
  const text = r.drafts[key]?.trim()
  if (!text) return null
  const reply = { text, at: now, isSending: true }
  r.drafts[key] = ''
  send(r, key, [reply], updatedAt)
  return reply
}

/** Takes the answers kept, to send them together; none when none is. */
export function startAnswers(r: Replies, key: string, t: SessionTopic, now: number): SentReply[] {
  const sent = keptAnswers(r, key, t).map(({ step, question, text }) => ({ text, at: now, ask: { step, question }, isSending: true }))
  if (!sent.length) return []
  for (const { ask } of sent) {
    setOwn(r, key, ask.step, EMPTY)
    if (isAnswering(r, key, ask.step)) r.answering = null
  }
  send(r, key, sent, t.updatedAt)
  return sent
}

/** Takes these replies back, each into its own field, unless something was typed there since: an answer is kept again, not sent. */
export function takeBack(r: Replies, key: string, replies: readonly SentReply[], reason: string): void {
  r.sent[key] = (r.sent[key] ?? []).filter(s => !replies.includes(s))
  const whole = replies.filter(s => !s.ask)
  const text = whole.map(s => s.text).join('\n\n')
  const isFree = !r.drafts[key]?.trim()
  if (whole.length && isFree) r.drafts[key] = text
  const lost = whole.length && !isFree ? [text] : []
  for (const s of replies) {
    if (!s.ask) continue
    const { draft, kept } = ownAnswer(r, key, s.ask.step)
    if (kept === null && !draft.trim()) setOwn(r, key, s.ask.step, { draft: '', kept: s.text })
    else lost.push(asReply(s.ask.step, s.text))
  }
  r.failed[key] = { text: lost.join('\n\n') || text, reason, isBack: !lost.length }
}

/** An answer as it reads apart from its question. */
export const asReply = (step: string, text: string) => `${step}: ${text}`

/**
 * Takes back what the session refused, and returns its text; null when the
 * refusal is about no reply, or was already heard. Replies to one topic wait
 * for the same turn and are refused alike: one refusal is for all those the
 * topic no longer holds unread. `heardAt`: the session's last refusal heard, 0
 * without any, undefined before its state was. A reply the panel does not know
 * of, sent before it was loaded, then comes back unless its topic moved on.
 */
export function refuseReply(r: Replies, sessionId: string, refusal: SessionRefusal, topics: readonly SessionTopic[], heardAt: number | undefined): string | null {
  if (refusal.action !== 'reply' || refusal.topic === undefined) return null
  const key = replyKey(sessionId, refusal.topic)
  const topic = topics.find(t => t.label === refusal.topic)
  const refused = (r.sent[key] ?? []).filter(s => !s.isRead && s.at <= refusal.at && !toldOf(topic, s).length)
  const isNews = heardAt === undefined ? topic !== undefined && !isAnswered(topic) && topic.updatedAt <= refusal.at : refusal.at > heardAt
  if (!refused.length && isNews) {
    const base = { at: refusal.at, isSending: false }
    // Heard late, one may be about a question answered since.
    const answers = refusal.answers?.filter(a => heardAt !== undefined || !topic || !answerTo(topic, a.step))
    if (answers) refused.push(...answers.map(({ step, question, text }) => ({ ...base, text, ask: { step, question } })))
    else if (refusal.text !== undefined) refused.push({ ...base, text: refusal.text })
  }
  if (!refused.length) return null
  takeBack(r, key, refused, refusal.reason)
  return refused.map(s => (s.ask ? asReply(s.ask.step, s.text) : s.text)).join('\n\n')
}

/**
 * Leaves to the session the replies it tells of, and forgets those the agent
 * took into account: it read them, or moved the topic since. One gone
 * otherwise was refused: it shows as sent again until its refusal is heard.
 * What was typed for a question the agent took away goes to the field of the
 * whole topic; returns the topics closed on some, which show them as not sent.
 * After `refuseReply`, which takes back the ones refused.
 */
export function settleReplies(r: Replies, sessionId: string, topics: readonly SessionTopic[]): string[] {
  const closed: string[] = []
  for (const t of topics) {
    const key = replyKey(sessionId, t.label)
    settleSent(r, key, t)
    if (r.own[key] && moveOrphans(r, key, r.own[key], t) && t.state === 'done') {
      r.failed[key] = { text: r.drafts[key]!, reason: CLOSED, isBack: true }
      closed.push(t.label)
    }
    // Opened, nothing typed.
    if (r.answering?.key === key && !t.asks.some(a => a.step === r.answering!.step)) r.answering = null
  }
  return closed
}

export const CLOSED = 'The agent closed the topic'

function settleSent(r: Replies, key: string, t: SessionTopic): void {
  const sent = r.sent[key]
  if (!sent) return
  r.sent[key] = sent.filter(s => !s.isTold || toldOf(t, s).length || (!s.isRead && t.updatedAt <= s.at))
  for (const s of r.sent[key]) {
    const told = toldOf(t, s)
    s.isTold = told.length > 0
    if (s.isTold) s.isRead = told.every(x => x.readAt !== null)
  }
}

/** Whether any text moved. */
function moveOrphans(r: Replies, key: string, own: Map<string, OwnAnswer>, t: SessionTopic): boolean {
  let isMoved = false
  for (const [step, { draft, kept }] of own) {
    if (t.asks.some(a => a.step === step)) continue
    own.delete(step)
    const text = draft.trim() || kept
    if (!text) continue
    r.drafts[key] = [r.drafts[key]?.trim(), asReply(step, text)].filter(Boolean).join('\n\n')
    if (isAnswering(r, key, step)) r.replying = key
    isMoved = true
  }
  return isMoved
}

/** The person puts the reply away. */
export function dropReply(r: Replies, key: string): void {
  if (r.replying === key) r.replying = null
  r.drafts[key] = ''
  delete r.failed[key]
}
