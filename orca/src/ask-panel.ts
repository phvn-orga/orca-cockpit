// Asking an agent from the Machine tab: the menu open next to what it is about,
// where a press on a destination sends. What it draws is in view/ask, what the
// agent gets is the worker's.

import './protocol'
import { $, byName } from './dom'
import { NO_TARGETS } from './model'
import type { ProcessRow, SendTargets, Subject } from './model'
import type { SendTo } from './protocol'
import { programOf, subjectKey } from './subject'
import type { Target } from './subject'
import type { PanelContext } from './ui'
import { askMenu, askName } from './view/ask'
import type { AskUi } from './view/ask'
import { destinationOf, nameIn } from './view/send'

/** What is being asked about. */
type Asking = {
  subject: Subject
  key: string
  /** The subject as it was last shown. */
  target: Target
  /** What the person typed in the place of the target's own question. */
  text: string
  /** The program it is about, as it was when the menu opened. */
  program: ProcessRow | null
  targets: SendTargets | null
  /** `targets`, once the worker answered. */
  coming: Promise<SendTargets>
  /** The agent a new workspace starts with, null outside that step. */
  agentType: string | null
}

export type AskPanel = {
  ui(): AskUi
  /** The programs, with the one asked about when it left them: its menu would close with its row. */
  withAsked(rows: ProcessRow[] | null): ProcessRow[] | null
  /** The key of the program asked about: it keeps its place. */
  program(): string | null
  /** Opens the menu of a subject, by its key. */
  open(key: string): void
  /** Gives back a question that could not leave after all. */
  giveBack(subject: Subject, question: string): void
  /** Events under the menu; true when handled. */
  onEvent(e: Event): boolean
}

export function createAskPanel(ctx: PanelContext, look: (subject: Subject) => Target | null): AskPanel {
  let asking: Asking | null = null
  let closeFloat: (() => void) | null = null
  /** What was typed and not sent, by subject: a press beside the menu closes it. */
  const drafts = new Map<string, string>()

  const askedOf = (key: string) => ctx.live().inquiries.find(q => subjectKey(q.subject) === key)
  const refused = (reason: string | null | undefined, otherwise: string) => ctx.toast(reason ?? otherwise, undefined, 'bad')

  const html = () => {
    const a = asking
    if (!a) return ''
    a.target = look(a.subject) ?? a.target
    return askMenu({ ...a, asked: askedOf(a.key), now: ctx.now() })
  }

  /** To the choices, unless the person is typing. */
  const enterChoice = () => {
    ctx.drawNow()
    if (!(document.activeElement instanceof HTMLTextAreaElement)) ($('.pop [aria-current=true]') ?? $('.pop .op:enabled'))?.focus({ preventScroll: true })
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

  const send = async (a: Asking, to: SendTo) => {
    const { subject, key, targets } = a
    const typed = a.text.trim()
    close()
    drafts.delete(key)
    ctx.drawNow()
    byName(askName(subject))?.focus({ preventScroll: true })
    const { ok, reason } = await orca.plugin.request('machine.ask', { subject, question: typed || a.target.question, to }).catch(() => ({ ok: false, reason: null }))
    if (!ok) {
      if (typed) drafts.set(key, typed)
      return refused(reason, 'It was not sent')
    }
    const name = nameIn(targets, to)
    ctx.toast(to.kind === 'agent' ? `Sent to ${name}` : to.kind === 'newAgent' ? `New ${name} agent started` : `New workspace of ${name} started`, () => void show(subject), 'good', false, 'Show')
  }

  /** Enter in the field: what is typed goes to a new agent, the person's default one. */
  const sendTyped = async (a: Asking) => {
    // It may be typed before the destinations are read.
    const targets = await a.coming
    const [type] = targets.types
    if (asking !== a || !a.text.trim()) return
    if (type && targets.isHere) await send(a, { kind: 'newAgent', type: type.id })
    else refused(null, 'No agent can start here: choose where it goes')
  }

  const onClick = (target: Element): boolean => {
    const a = asking
    const el = target.closest<HTMLElement>('[data-a]')
    if (!a || !el) return false
    const { a: action = '', v: value = '' } = el.dataset
    const to = destinationOf(action, value, a.agentType)
    if (to) {
      void send(a, to)
      return true
    }
    switch (action) {
      case 'workspace':
        a.agentType = value || null
        enterChoice()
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
      const coming = orca.plugin.request('task.targets').catch(() => NO_TARGETS)
      const program = 'program' in subject ? (ctx.live().processes?.find(p => programOf(p) === subject.program) ?? null) : null
      const mine: Asking = { subject, key, target, text: drafts.get(key) ?? '', program, targets: null, coming, agentType: null }
      asking = mine
      // Its row, once a part is no longer told apart.
      const anchor = () => byName(askName(subject)) ?? ('program' in subject ? byName(askName({ program: subject.program })) : null)
      closeFloat = ctx.float(anchor, html, () => {
        if (mine.text.trim()) drafts.set(key, mine.text)
        else drafts.delete(key)
        if (asking !== mine) return
        asking = closeFloat = null
        ctx.draw()
      }, true)
      void coming.then(targets => {
        mine.targets = targets
        if (asking === mine) enterChoice()
      })
      ctx.draw()
    },

    giveBack(subject, question) {
      const key = subjectKey(subject)
      // The target's own question comes with it.
      if (!drafts.has(key) && question !== look(subject)?.question) drafts.set(key, question)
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
      void sendTyped(asking)
      return true
    },
  }
}
