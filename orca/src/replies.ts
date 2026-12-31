// The replies to the topics: what is being typed, what was sent, and what came
// back. Once the session tells of a reply on its topic, that is what shows. The
// session says when it refuses one, which can be long after: a reply waits for
// the running turn to end. Pure, so the tests cover it.

import type { SessionRefusal, SessionTopic } from './api'

/** `isSending` until the worker took it; `isTold` while the session tells of it, which an older topics mod never does; `isRead` once the agent read it, and no refusal is about it then. */
export type SentReply = { text: string; at: number; isSending: boolean; isTold?: boolean; isRead?: boolean }

/** All by `replyKey`. */
export type Replies = {
  /** The one whose field is open. */
  replying: string | null
  drafts: Record<string, string>
  sent: Record<string, SentReply[]>
  /** Why the last ones did not go, and their text; `isBack` when the field got it back. */
  failed: Record<string, { text: string; reason: string; isBack: boolean }>
}

export const noReplies = (): Replies => ({ replying: null, drafts: {}, sent: {}, failed: {} })

export const replyKey = (sessionId: string, topic: string) => `${sessionId}:${topic}`

/** Whether the person replied to an open topic and the agent has yet to take it into account. */
export const isAnswered = (t: SessionTopic) => t.state !== 'done' && !!t.replies?.length

/** Whether an open topic asks the person something, answered or not: a question is enough, whatever state the agent gave. */
export const isAsking = (t: SessionTopic) => t.state !== 'done' && (t.state === 'awaiting' || t.asks.length > 0)

/** Whether the topic waits for the person: the one rule of Needs you, of the topic's row and of the session picker. */
export const isAwaiting = (t: SessionTopic) => isAsking(t) && !isAnswered(t)

const isOn = (t: SessionTopic | undefined, text: string) => !!t?.replies?.some(s => s.text === text)

/** Those the session does not tell of. An older topics mod never does: the agent moves the topic once it has read them. */
export const untold = (r: Replies, key: string, updatedAt: number) => unread(r, key, updatedAt).filter(s => !s.isTold)

const unread = (r: Replies, key: string, updatedAt: number) => (r.sent[key] ?? []).filter(s => updatedAt <= s.at)

/** Takes the reply out of its field, which is free for the next one. Null when it holds none. */
export function startReply(r: Replies, key: string, now: number, updatedAt: number): SentReply | null {
  const text = r.drafts[key]?.trim()
  if (!text) return null
  const reply = { text, at: now, isSending: true }
  r.sent[key] = [...(r.sent[key] ?? []).filter(s => s.isTold || updatedAt <= s.at), reply]
  r.drafts[key] = ''
  delete r.failed[key]
  return reply
}

/** Takes these replies back: into the field, unless something was typed there since. */
export function takeBack(r: Replies, key: string, replies: readonly SentReply[], reason: string): void {
  const text = replies.map(s => s.text).join('\n\n')
  const isBack = !r.drafts[key]?.trim()
  r.sent[key] = (r.sent[key] ?? []).filter(s => !replies.includes(s))
  r.failed[key] = { text, reason, isBack }
  if (isBack) r.drafts[key] = text
}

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
  const refused = (r.sent[key] ?? []).filter(s => !s.isRead && s.at <= refusal.at && !isOn(topic, s.text))
  const isNews = heardAt === undefined ? topic !== undefined && !isAnswered(topic) && topic.updatedAt <= refusal.at : refusal.at > heardAt
  if (!refused.length && refusal.text !== undefined && isNews) refused.push({ text: refusal.text, at: refusal.at, isSending: false })
  if (!refused.length) return null
  takeBack(r, key, refused, refusal.reason)
  return refused.map(s => s.text).join('\n\n')
}

/**
 * Leaves to the session the replies it tells of, and forgets those the agent
 * took into account: it read them, or moved the topic since. One gone
 * otherwise was refused: it shows as sent again until its refusal is heard.
 * After `refuseReply`, which takes back the ones refused.
 */
export function settleReplies(r: Replies, sessionId: string, topics: readonly SessionTopic[]): void {
  for (const t of topics) {
    const key = replyKey(sessionId, t.label)
    const sent = r.sent[key]
    if (!sent) continue
    r.sent[key] = sent.filter(s => !s.isTold || isOn(t, s.text) || (!s.isRead && t.updatedAt <= s.at))
    for (const s of r.sent[key]) {
      const told = (t.replies ?? []).filter(x => x.text === s.text)
      s.isTold = told.length > 0
      if (s.isTold) s.isRead = told.every(x => x.readAt !== null)
    }
  }
}

/** The person puts the reply away. */
export function dropReply(r: Replies, key: string): void {
  if (r.replying === key) r.replying = null
  r.drafts[key] = ''
  delete r.failed[key]
}
