// The replies to the topics: what is being typed, what was sent, and what came
// back. Once the session tells of a reply on its topic, that is what shows. The
// session says when it refuses one, which can be long after: a reply waits for
// the running turn to end. Pure, so the tests cover it.

import type { SessionRefusal, SessionTopic } from './api'

/** `isSending` until the worker took it; `isTold` once the session told of it, which an older topics mod never does. */
export type SentReply = { text: string; at: number; isSending: boolean; isTold?: true }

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
 * topic no longer holds. `heardAt`: the session's last refusal heard, 0 or
 * undefined before the first. A reply it does not know of, sent
 * before it was loaded, then comes back unless its topic moved on.
 */
export function refuseReply(r: Replies, sessionId: string, refusal: SessionRefusal, topics: readonly SessionTopic[], heardAt: number | undefined): string | null {
  if (refusal.action !== 'reply' || refusal.topic === undefined) return null
  const key = replyKey(sessionId, refusal.topic)
  const topic = topics.find(t => t.label === refusal.topic)
  const refused = (r.sent[key] ?? []).filter(s => s.at <= refusal.at && !isOn(topic, s.text))
  const isNews = !heardAt ? topic !== undefined && !isAnswered(topic) && topic.updatedAt <= refusal.at : refusal.at > heardAt
  if (!refused.length && refusal.text !== undefined && isNews) refused.push({ text: refusal.text, at: refusal.at, isSending: false })
  if (!refused.length) return null
  takeBack(r, key, refused, refusal.reason)
  return refused.map(s => s.text).join('\n\n')
}

/** Leaves to the session the replies it tells of, and forgets those the agent took into account. After `refuseReply`, which takes back the others. */
export function settleReplies(r: Replies, sessionId: string, topics: readonly SessionTopic[]): void {
  for (const t of topics) {
    const key = replyKey(sessionId, t.label)
    const sent = r.sent[key]
    if (!sent) continue
    r.sent[key] = sent.filter(s => !s.isTold || isOn(t, s.text))
    for (const s of sent) if (isOn(t, s.text)) s.isTold = true
  }
}

/** The person puts the reply away. */
export function dropReply(r: Replies, key: string): void {
  if (r.replying === key) r.replying = null
  r.drafts[key] = ''
  delete r.failed[key]
}
