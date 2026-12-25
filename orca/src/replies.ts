// The replies to the topics: what is being typed, what was sent, and what came
// back. The session only says when it refuses one, which can be long after: a
// reply waits for the running turn to end. Pure, so the tests cover it.

import type { SessionRefusal } from './api'

/** `isSending` until the worker took it. */
export type SentReply = { text: string; at: number; isSending: boolean }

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

/** Those the agent has not read: it moves the topic once it did. */
export const unread = (r: Replies, key: string, updatedAt: number) => (r.sent[key] ?? []).filter(s => updatedAt <= s.at)

/** Takes the reply out of its field, which is free for the next one. Null when it holds none. */
export function startReply(r: Replies, key: string, now: number, updatedAt: number): SentReply | null {
  const text = r.drafts[key]?.trim()
  if (!text) return null
  const reply = { text, at: now, isSending: true }
  r.sent[key] = [...unread(r, key, updatedAt), reply]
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
 * refusal is about none of these replies, or was already heard. Replies to one
 * topic wait for the same turn and are refused alike: one refusal is for all.
 */
export function refuseReply(r: Replies, sessionId: string, refusal: SessionRefusal): string | null {
  if (refusal.action !== 'reply' || refusal.topic === undefined) return null
  const key = replyKey(sessionId, refusal.topic)
  const refused = (r.sent[key] ?? []).filter(s => s.at <= refusal.at)
  if (!refused.length) return null
  takeBack(r, key, refused, refusal.reason)
  return refused.map(s => s.text).join('\n\n')
}

/** The person puts the reply away. */
export function dropReply(r: Replies, key: string): void {
  if (r.replying === key) r.replying = null
  r.drafts[key] = ''
  delete r.failed[key]
}
