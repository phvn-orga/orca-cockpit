// What the panel's parts share: what the shell gives a tab and asks of it, and
// the pieces of markup every tab draws with. HTML text only, so the tests
// cover it.
//
// `data-f` names an element across redraws, for the morphing and the focus;
// `data-x` is the key of what a button folds; `data-tip` its tooltip.

import type { SessionApproval } from './api'
import type { SentAnswer } from './approvals'
import type { Action, SessionState } from './api'
import type { Asked, AskedKey } from './asked'
import { esc } from './format'
import { icon } from './icons'
import type { Live, Todo } from './model'

export type TabId = 'session' | 'tasks' | 'machine' | 'reads'

/** One row of Needs you. */
export type Need = {
  id: string
  icon: string
  tone: 'warn' | 'bad'
  title: string
  detail: string
  button: string
  run(): void
  /** A request for approval: its own answers and links replace the button. */
  approval?: { request: SessionApproval; copies?: readonly number[]; isOpen: boolean; isWriting: boolean; draft: string; sent: SentAnswer | null; failed: string | null; unopened: string | null }
}

export type PanelContext = {
  live(): Live
  todo(): Todo
  now(): number
  /** Draws the panel again, soon. */
  draw(): void
  /** Draws at once: what a fold opens must be on the page before it slides. */
  drawNow(): void
  /** Says a word for a moment, with a button when `act` is given: `Undo` unless `label` says otherwise. */
  toast(text: string, act?: () => void, tone?: 'good' | 'bad', isKept?: boolean, label?: string): void
  /** Queues an action on the session shown, or on any live one for `coachRefresh`. */
  act(action: Action): Promise<{ ok: boolean }>
  /** The same for what the session's state will show: awaited until it does, or until it refuses. */
  choose(key: AskedKey, value: string, action: Action): void
  /** What the session shown is still to do of it. */
  asked(): Asked
  /** Opens a menu next to an element; `html` is asked again at each draw; the returned function closes it. With `isFollowing` it stays when the page scrolls. */
  float(anchor: () => Element | null, html: () => string, onClose?: () => void, isFollowing?: boolean): () => void
  /** Shows a tab, and scrolls to an element inside it. */
  show(tab: TabId, selector?: string): void
}

export type TabPart = {
  html(): string
  /** The number on the tab, null for none. */
  badge(): number | null
  needs(): Need[]
  /** Shows a task where it is, whatever hides it: a folded band, the backlog, a filter. */
  reveal(taskId: string): void
  /** Events under the tab and its floating menus; true when handled. */
  onEvent(e: Event): boolean
  /** View state to keep across restarts, and its restoring. */
  save(): unknown
  restore(saved: unknown): void
}

/** Whether what `key` folds is open; `byDefault` until the person touched it. */
export type IsOpen = (key: string, byDefault?: boolean) => boolean

export const chevron = `<span class="cv">${icon('chevron-down', 14)}</span>`
export const spinner = (color = '') => `<i class="sp"${color ? ` style="color:${color}"` : ''}></i>`
export const tip = (text: string) => `data-tip="${esc(text)}"`
/** When what was asked of a session applies: its commands wait for the turn to end. */
export const whenAsked = (state: Pick<SessionState, 'turn'> | null) => (state?.turn?.isRunning ? 'after this turn' : 'in a moment')
/** A small label; `html` is markup. */
export const tag = (html: string, color = '') => `<span class="t"${color ? ` style="--c:${color}"` : ''}>${html}</span>`
export const count = (n: number) => `<span class="n">${n}</span>`
export const dot = (color: string) => `<i class="dot" style="--c:${color}"></i>`
export const meter = (percent: number, color = '') => `<div class="mtr"${color ? ` style="--c:${color}"` : ''}><i style="width:${Math.max(0, Math.min(100, percent))}%"></i></div>`

/** A button and what it folds; `body` is one element, right after the button. */
export const fold = (isOpen: boolean, key: string, inner: string, body: string, cls = 'row', attributes = '') =>
  `<button class="${cls}" data-x="${esc(key)}" data-f="x-${esc(key)}" aria-expanded="${isOpen}" ${attributes}>${inner}</button>${isOpen ? body : ''}`

/** A band with its name, a count, what it sums up to, and its rows under it. */
export const group = (isOpen: boolean, key: string, name: string, n: number | null, summary: string, body: string) =>
  `<div class="g" data-f="g-${key}">${fold(isOpen, `g-${key}`, `<b>${name}</b>${n === null ? '' : count(n)}<span class="sum">${summary}</span>${chevron}`, `<div class="gb">${body}</div>`, 'gh')}</div>`

/** One choice among a few: each a value and its label. `action` is the `data-a` of its buttons. */
export const choice = (options: readonly (readonly [value: string, label: string])[], chosen: string | null, action: string, label: string, isDisabled = false) =>
  `<div class="pk" role="group" aria-label="${label}">${options
    .map(([v, l]) => `<button data-a="${action}" data-v="${v}" data-f="${action}-${v}" aria-pressed="${v === chosen}"${isDisabled ? ' disabled' : ''}>${l}</button>`)
    .join('')}</div>`

/** Attributes of a button that opens a page. */
export const opens = (url: string) => `data-a="open" data-url="${esc(url)}"`

/** What a part says when it has nothing to show, and what to do about it; `title` may be empty. */
export const empty = (title: string, html: string) => `<div class="empty">${title && `<b>${title}</b>`}${html}</div>`
