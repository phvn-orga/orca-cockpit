// Asking an agent from the Machine tab: the question open next to what it is
// about, and where it goes. What it draws is in view/ask, what the agent gets
// is the worker's.

import './protocol'
import { $, byName } from './dom'
import { NO_TARGETS } from './model'
import type { ProcessRow, SendTargets, Subject } from './model'
import type { SendTo } from './protocol'
import { programOf, subjectKey } from './subject'
import type { Target } from './subject'
import type { PanelContext } from './ui'
import { askBox, askName } from './view/ask'
import type { AskUi } from './view/ask'
import { destinationOf, nameIn, sendMenu } from './view/send'

/** The question being typed. */
type Asking = {
  subject: Subject
  key: string
  /** The subject as it was last shown. */
  target: Target
  /** The question made ready, empty when one was asked already. */
  ready: string
  text: string
  /** The program it is about, as it was when the question opened. */
  program: ProcessRow | null
  targets: SendTargets | null
  /** `targets`, once the worker answered. */
  coming: Promise<SendTargets>
  /** Null until known, or when no agent can start in the focused workspace. */
  to: SendTo | null
  /** The destinations take the place of the question. */
  isChoosing: boolean
  /** The agent a new workspace starts with, null outside that step. */
  agentType: string | null
}

export type AskPanel = {
  ui(): AskUi
  /** The programs, with the one asked about when it left them: its question would close with its row. */
  withAsked(rows: ProcessRow[] | null): ProcessRow[] | null
  /** The key of the program asked about: it keeps its place. */
  program(): string | null
  /** Opens the question of a subject, by its key. */
  open(key: string): void
  /** Gives back a question that could not leave after all. */
  giveBack(subject: Subject, question: string): void
  /** Events under the question; true when handled. */
  onEvent(e: Event): boolean
}

export function createAskPanel(ctx: PanelContext, look: (subject: Subject) => Target | null): AskPanel {
  let asking: Asking | null = null
  let closeFloat: (() => void) | null = null
  /** What was typed and not sent, by subject: a press beside the question closes it. */
  const drafts = new Map<string, string>()

  const askedOf = (key: string) => ctx.live().inquiries.find(q => subjectKey(q.subject) === key)
  const refused = (reason: string | null | undefined, otherwise: string) => ctx.toast(reason ?? otherwise, undefined, 'bad')

  const html = () => {
    const a = asking
    if (!a) return ''
    if (a.isChoosing) return sendMenu(a.targets, a.agentType, ctx.now(), { to: a.to })
    a.target = look(a.subject) ?? a.target
    return askBox({ ...a, asked: askedOf(a.key) })
  }

  const field = () => $<HTMLTextAreaElement>('.pop textarea')
  /** Back to the question, the caret after what is typed. */
  const enterField = () => {
    ctx.drawNow()
    const el = field()
    el?.focus({ preventScroll: true })
    el?.setSelectionRange(el.value.length, el.value.length)
  }
  /** To the destinations, on the one it has. */
  const enterChoice = () => {
    ctx.drawNow()
    ;($('.pop [aria-current=true]') ?? $('.pop .op:enabled'))?.focus({ preventScroll: true })
  }

  const close = () => {
    asking = null
    closeFloat?.()
    closeFloat = null
  }

  const show = async (subject: Subject) => {
    const { ok, reason } = await orca.plugin.request('machine.showAgent', { subject }).catch(() => ({ ok: false, reason: undefined }))
    if (ok) ctx.show('session')
    else refused(reason, 'Orca could not show its terminal')
  }

  const start = async () => {
    const a = asking
    const question = a?.text.trim()
    if (!a || !question || (a.targets && !a.to)) return
    const { subject, key } = a
    close()
    drafts.delete(key)
    ctx.drawNow()
    byName(askName(subject))?.focus({ preventScroll: true })
    // It may leave before the destinations are read: they give the agent it goes to.
    const targets = await a.coming
    const { ok, reason } = a.to
      ? await orca.plugin.request('machine.ask', { subject, question, to: a.to }).catch(() => ({ ok: false, reason: null }))
      : { ok: false, reason: 'No agent can start here: choose where the question goes' }
    if (!ok || !a.to) {
      drafts.set(key, question)
      return refused(reason, 'The question was not sent')
    }
    const name = nameIn(targets, a.to)
    ctx.toast(a.to.kind === 'agent' ? `Sent to ${name}` : a.to.kind === 'newAgent' ? `New ${name} agent started` : `New workspace of ${name} started`, () => void show(subject), 'good', false, 'Show')
  }

  const onClick = (target: Element): boolean => {
    const a = asking
    const el = target.closest<HTMLElement>('[data-a]')
    if (!a || !el) return false
    const { a: action = '', v: value = '' } = el.dataset
    const to = destinationOf(action, value, a.agentType)
    if (to || action === 'question') {
      Object.assign(a, { to: to ?? a.to, isChoosing: false, agentType: null })
      enterField()
      return true
    }
    switch (action) {
      case 'where':
        a.isChoosing = true
        enterChoice()
        return true
      case 'workspace':
        a.agentType = value || null
        enterChoice()
        return true
      case 'start':
        void start()
        return true
      case 'agent':
        close()
        void show(a.subject)
        return true
      default:
        return false
    }
  }

  return {
    ui: () => ({ open: asking?.key ?? null, asked: new Map(ctx.live().inquiries.map(q => [subjectKey(q.subject), q])) }),
    program: () => (asking && 'program' in asking.subject ? asking.subject.program : null),
    withAsked(rows) {
      const program = asking?.program
      return !rows || !program || rows.some(p => programOf(p) === programOf(program)) ? rows : [...rows, program]
    },

    open(key) {
      if (asking) {
        const isSame = asking.key === key
        close()
        if (isSame) return ctx.draw()
      }
      const subject = JSON.parse(key) as Subject
      const target = look(subject)
      if (!target) return
      const ready = askedOf(key) ? '' : target.question
      const coming = orca.plugin.request('task.targets').catch(() => NO_TARGETS)
      const program = 'program' in subject ? (ctx.live().processes?.find(p => programOf(p) === subject.program) ?? null) : null
      const mine: Asking = { subject, key, target, ready, text: drafts.get(key) ?? ready, program, targets: null, coming, to: null, isChoosing: false, agentType: null }
      asking = mine
      // Its row, once a part is no longer told apart.
      const anchor = () => byName(askName(subject)) ?? ('program' in subject ? byName(askName({ program: subject.program })) : null)
      closeFloat = ctx.float(anchor, html, () => {
        if (mine.text.trim() && mine.text !== ready) drafts.set(key, mine.text)
        else drafts.delete(key)
        if (asking !== mine) return
        asking = closeFloat = null
        ctx.draw()
      }, true)
      field()?.select()
      void coming.then(targets => {
        mine.targets = targets
        const [type] = targets.types
        if (type && targets.isHere) mine.to ??= { kind: 'newAgent', type: type.id }
        ctx.draw()
      })
      ctx.draw()
    },

    giveBack(subject, question) {
      const key = subjectKey(subject)
      if (!drafts.has(key)) drafts.set(key, question)
    },

    onEvent(e) {
      const el = e.target
      if (!asking || !(el instanceof Element)) return false
      if (e.type === 'click') return onClick(el)
      if (!(el instanceof HTMLTextAreaElement)) return false
      if (e.type === 'input') {
        asking.text = el.value
        ctx.draw()
        return true
      }
      const key = e as KeyboardEvent
      if (e.type !== 'keydown' || key.key !== 'Enter' || key.shiftKey || key.isComposing) return false
      e.preventDefault()
      void start()
      return true
    },
  }
}
