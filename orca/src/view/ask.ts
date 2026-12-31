// Asking an agent about what the Machine tab shows: the button each target
// has, and the menu it opens. HTML text only, so the tests cover it.

import { esc } from '../format'
import { icon } from '../icons'
import type { Inquiry, SendTargets, Subject } from '../model'
import { subjectKey } from '../subject'
import type { Target } from '../subject'
import { spinner, tip } from '../ui'
import { sendMenu } from './send'

export type AskUi = {
  /** The subject whose menu is open, by its key. */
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

export type AskMenu = {
  target: Target
  /** What the person typed, empty for the question the target comes with. */
  text: string
  targets: SendTargets | null
  /** As `sendMenu` has it. */
  agentType: string | null
  asked: Inquiry | undefined
  now: number
}

/** The menu a task has: a press on a destination sends. The field at its end is for who wants to ask something else. */
export const askMenu = ({ target, text, targets, agentType, asked, now }: AskMenu) => {
  const head = `<div class="akh">${icon(target.icon, 14)}<b class="el">${esc(target.name)}</b><span>${esc(target.value)}</span></div>`
  const ways = `<div data-f="ak-ways">${sendMenu(targets, agentType, now, true)}</div>`
  if (agentType !== null) return head + ways
  const last = asked
    ? `<button class="op" data-a="agent"><span class="akm ${asked.state}">${STATE[asked.state][0]}</span><span class="akl">${esc(asked.question)}<small>${STATE[asked.state][1]} · show its terminal</small></span>${icon('terminal', 14)}</button><hr>`
    : ''
  return `${head}${last}${ways}<div class="akq" data-f="ak-field"><textarea data-f="ak-question" rows="1" placeholder="Or ask something else" aria-label="Ask something else about ${esc(target.name)}. Enter sends it to a new agent">${esc(text)}</textarea></div>`
}
