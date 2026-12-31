// Asking an agent about what the Machine tab shows: the button each target
// has, and what it opens. HTML text only, so the tests cover it.

import { esc } from '../format'
import { icon } from '../icons'
import type { Inquiry, SendTargets, Subject } from '../model'
import type { SendTo } from '../protocol'
import { subjectKey } from '../subject'
import type { Target } from '../subject'
import { spinner, tip } from '../ui'
import { nameIn } from './send'

export type AskUi = {
  /** The subject whose question is open, by its key. */
  open: string | null
  /** The questions asked, by the key of their subject. */
  asked: ReadonlyMap<string, Inquiry>
}

const STATE: Record<Inquiry['state'], [mark: string, label: string]> = {
  working: [spinner(), 'Working'],
  blocked: [icon('user', 13, 2.2), 'Needs you'],
  answered: [icon('check', 13, 2.2), 'Answered'],
}

/** The `data-f` of the button of a subject. */
export const askName = (subject: Subject) => `ak-${subjectKey(subject)}`

/** The button of a target named `name`: it shows under the pointer or the focus, and stays once an agent was asked. `cls` says where it stands. */
export const askButton = (subject: Subject, name: string, ui: AskUi, cls: string) => {
  const key = subjectKey(subject)
  const asked = ui.asked.get(key)
  const [mark, label] = asked ? STATE[asked.state] : [icon('bot', 14), '']
  return (
    `<button class="akb ${cls}${asked ? ` on ${asked.state}` : ''}" data-a="ask" data-v="${esc(key)}" data-f="${esc(askName(subject))}" aria-expanded="${ui.open === key}" ` +
    `aria-label="${esc(asked ? `${label}: agent asked about ${name}` : `Ask an agent about ${name}`)}" ${tip(asked ? `${label}: ${asked.question}` : 'Ask an agent')}>${mark}</button>`
  )
}

/** A destination in the words of its chip. */
const destination = (targets: SendTargets | null, to: SendTo | null) => {
  if (!to) return targets ? 'Choose an agent' : 'New agent'
  const name = nameIn(targets, to)
  return to.kind === 'agent' ? name : to.kind === 'newAgent' ? `New ${name} agent` : `New workspace of ${name}`
}

export type AskBox = {
  target: Target
  /** The question being typed. */
  text: string
  /** Null until the worker answered. */
  targets: SendTargets | null
  to: SendTo | null
  asked: Inquiry | undefined
}

export const askBox = ({ target, text, targets, to, asked }: AskBox) => {
  const where = destination(targets, to)
  const last = asked
    ? `<button class="op" data-a="agent"><span class="akm ${asked.state}">${STATE[asked.state][0]}</span><span class="akl">${esc(asked.question)}<small>${STATE[asked.state][1]} · show its terminal</small></span>${icon('terminal', 14)}</button><hr>`
    : ''
  return (
    `<div class="akh">${icon(target.icon, 14)}<b class="el">${esc(target.name)}</b><span>${esc(target.value)}</span></div>${last}` +
    `<div class="akq" data-f="ak-field"><textarea data-in="question" data-f="ak-question" rows="2" placeholder="${asked ? 'Ask something else' : 'Ask a question'}" aria-label="Your question about ${esc(target.name)}">${esc(text)}</textarea></div>` +
    `<div class="akf" data-f="ak-foot"><button class="chip" data-a="where" data-f="ak-where" aria-label="Send to: ${esc(where)}. Change">${icon(to?.kind === 'newWorkspace' ? 'git-branch' : 'bot', 13)}<span class="el">${esc(where)}</span>${icon('chevron-down', 12)}</button>` +
    `<button class="b pri" data-a="start" data-f="ak-start"${text.trim() && (to || !targets) ? '' : ' disabled'}>Ask</button></div>`
  )
}
