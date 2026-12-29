// The answers to the requests for approval: what is being typed, what was sent
// and what came back. The session's state settles each one: the request leaves
// it, changes, or a refusal names it. Pure, so the tests cover it.

import type { ApprovalLink } from './api'
import type { Attention } from './model'

export type Answer = 'approve' | 'correct' | 'refuse'

/** `updatedAt` is the request's as the person answered it. */
export type SentAnswer = { answer: Answer; text: string | null; updatedAt: number; at: number }

/** All by the id of the Needs you entry. */
export type Answers = {
  /** The one whose correction is being typed. */
  writing: string | null
  drafts: Record<string, string>
  sent: Record<string, SentAnswer>
  /** Why the last answer did not go. */
  failed: Record<string, string>
  /** Why the last link pressed did not open. */
  unopened: Record<string, string>
}

/** Whether a file is read formatted, in Orca's editor. */
export const isMarkdown = (path: string): boolean => /\.(md|markdown)$/i.test(path)

/** Whether a link always opens in the browser: a page, or an HTML file, which is read as one. */
export const isPage = (link: ApprovalLink): boolean => link.kind === 'url' || /\.html?$/i.test(link.path)

export const noAnswers = (): Answers => ({ writing: null, drafts: {}, sent: {}, failed: {}, unopened: {} })

/** Whether an answer is on its way: the request is still as it was when it was given. */
export const isOnItsWay = (sent: SentAnswer | undefined, updatedAt: number) => sent !== undefined && sent.updatedAt === updatedAt

/** Null when there is nothing to send: an answer is on its way already, or the correction is empty. */
export function startAnswer(a: Answers, id: string, answer: Answer, updatedAt: number, now: number): SentAnswer | null {
  const text = answer === 'correct' ? (a.drafts[id]?.trim() ?? '') : null
  if (text === '' || isOnItsWay(a.sent[id], updatedAt)) return null
  const sent = { answer, text, updatedAt, at: now }
  a.sent[id] = sent
  delete a.failed[id]
  if (answer === 'correct') delete a.drafts[id]
  if (a.writing === id) a.writing = null
  return sent
}

/** The answer did not go: a correction goes back to its field, unless something was typed there since. */
export function takeAnswerBack(a: Answers, id: string, reason: string): void {
  const text = a.sent[id]?.text
  delete a.sent[id]
  a.failed[id] = reason
  if (text && !a.drafts[id]?.trim()) a.drafts[id] = text
}

/** Follows what the sessions say of the requests that wait. */
export function settleAnswers(a: Answers, attention: readonly Attention[]): void {
  const waiting = new Map(attention.flatMap(x => (x.approval ? [[x.id, x] as const] : [])))
  for (const id of new Set([...Object.keys(a.drafts), ...Object.keys(a.sent), ...Object.keys(a.failed), ...Object.keys(a.unopened), ...(a.writing === null ? [] : [a.writing])])) {
    const found = waiting.get(id)
    const sent = a.sent[id]
    if (!found) {
      delete a.drafts[id]
      delete a.sent[id]
      delete a.failed[id]
      delete a.unopened[id]
      if (a.writing === id) a.writing = null
    } else if (sent && isOnItsWay(sent, found.approval!.updatedAt)) {
      if (found.refusal && found.refusal.at >= sent.at) takeAnswerBack(a, id, found.refusal.reason)
    } else if (sent && found.approval!.state === 'pending') delete a.sent[id]
  }
}
