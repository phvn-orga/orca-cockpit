// The Tasks tab: the day in bands, the backlog, the card that creates and
// edits a task, and its menus. HTML text only, so the tests cover it.

import type { SessionCoach } from '../api'
import { inboxOf, ownName, readDraft, sectionsOf } from '../compose'
import type { Account, Draft, Fields } from '../compose'
import { ago, esc, plural } from '../format'
import { icon } from '../icons'
import type { IconName } from '../icons'
import type { SendTargets, SentTask, Task, TodoStatus } from '../model'
import { addDays, dueParts, dueText, localClock, monthName, nextMonday, repeatsOf, shortDay, weekday } from '../today'
import type { Bands } from '../today'
import { chevron, count, dot, empty, group, opens, tag, tip } from '../ui'
import { coachRow, pauseOf, rulesOf, verdictFor } from './coach'
import type { Pausing } from './coach'

export type MenuKind = 'project' | 'date' | 'label' | 'priority' | 'agent'
export type Menu = {
  kind: MenuKind
  /** What it changes: a card, `new` or the id of the task it edits, or a task of the list by its id. */
  to: { card: string } | { taskId: string }
  /** The month the calendar shows, by its first day. */
  month: string
  /** What is typed in the menu: the project looked for, or the hour. */
  text: string
  /** The date menu shows the repeats. */
  isRepeatOpen: boolean
  /** The words typed for a repeat, null while none is. */
  repeat: string | null
  targets: SendTargets | null
  /** The agent a new workspace starts with, null outside that step. */
  agentType: string | null
}

export type TasksUi = {
  view: 'today' | 'backlog'
  /** The bands and projects folded, by the `data-x` of their button. */
  folded: ReadonlySet<string>
  /** The label the backlog is narrowed to. */
  label: string | null
  adding: Draft | null
  /** The cards open on a task, by its id: one that holds changes stays when another opens. */
  editing: ReadonlyMap<string, Draft>
  menu: Menu | null
  /** Checked off, still shown for a moment. */
  done: ReadonlySet<string>
}

export type TasksData = {
  account: Account
  bands: Bands
  blocking: readonly Task[]
  /** What would block, were the coach not paused. */
  paused: readonly Task[]
  sent: readonly SentTask[]
  /** Null without a live session that says how its coach stands; undefined when that session has no coach. */
  coach: SessionCoach | null | undefined
  /** The pause, or its end, the session was asked for and is still to do. */
  pausing: Pausing | undefined
  /** Undated tasks the worker left out. */
  more: number
  status: TodoStatus
  /** When Todoist was last read (ms). */
  readAt: number | null
  now: number
}

/** The priorities, the API's 4 first. */
const PRIORITIES: [value: number, color: string, name: string][] = [
  [4, 'var(--bad)', 'Priority 1'],
  [3, 'var(--warni)', 'Priority 2'],
  [2, 'var(--s1)', 'Priority 3'],
  [1, 'var(--mut)', 'No priority'],
]
const priorityColor = (value: number) => PRIORITIES.find(p => p[0] === value)?.[1] ?? 'var(--mut)'
export const menuId = (kind: MenuKind, to: Menu['to']) => `${kind}-${'card' in to ? `card-${to.card}` : to.taskId}`
/** The `data-f` of the button a menu opens from. */
export const anchorOf = (menu: Menu) => menuId(menu.kind, menu.to)
const isOpen = (ui: TasksUi, id: string) => ui.menu !== null && anchorOf(ui.menu) === id

export const openCount = (bands: Bands, done: ReadonlySet<string>) =>
  [...bands.late, ...bands.now, ...bands.later, ...bands.upcoming].filter(t => !done.has(t.id)).length

// ---- The card ----

const chips = (f: Fields, card: string, { account, now }: TasksData, ui: TasksUi) => {
  const project = account.projects.find(p => p.id === f.projectId)
  const section = account.sections.find(s => s.id === f.sectionId)?.name
  const isPlaced = f.projectId !== inboxOf(account.projects) || !!section
  const chip = (kind: MenuKind, ic: IconName, text: string, isOn: boolean, color = '') => {
    const id = menuId(kind, { card })
    return `<button class="chip${isOn ? ' on' : ''}"${color ? ` style="--c:${esc(color)}"` : ''} data-a="menu" data-v="${kind}" data-to="${esc(card)}" data-f="${esc(id)}" aria-expanded="${isOpen(ui, id)}">${icon(ic, 13)}<span class="el">${esc(text)}</span></button>`
  }
  return (
    chip('project', 'inbox', `${project?.name ?? 'Inbox'}${section ? ` / ${section}` : ''}`, isPlaced, project?.color) +
    chip('date', f.recurrence ? 'repeat' : 'calendar', dueText(f.date, f.time, localClock(now).day) || f.recurrence || 'Date', !!(f.date || f.recurrence)) +
    chip('label', 'tag', f.labels.join(', ') || 'Labels', f.labels.length > 0) +
    chip('priority', 'flag', f.priority > 1 ? `P${5 - f.priority}` : 'Priority', f.priority > 1, priorityColor(f.priority))
  )
}

/** Under the chips: that the coach will stop prompts for the task, or for an empty line what it can say. */
const hint = (draft: Draft, title: string, f: Fields, { account, coach, now }: TasksData) => {
  const verdict = title && coach ? verdictFor(title, f, account, rulesOf(coach), now) : null
  if (verdict?.kind === 'blocks' || verdict?.kind === 'later')
    return `<span style="color:var(--warn);display:flex;gap:5px;align-items:center">${icon('lock', 12)}Will block prompts${verdict.kind === 'later' ? ` from ${verdict.at}` : ''}</span>`
  if (title || draft.taskId) return ''
  const project = account.projects.find(p => !p.isInbox)
  const word = project && /[\p{L}\p{N}]+/u.exec(ownName(project))?.[0]
  return `Try: tomorrow 9:00${word ? ` #${esc(word)}` : ''} p1`
}

/** One card for both: a new task and an edited one differ by Delete and the name of the button. */
const card = (draft: Draft, data: TasksData, ui: TasksUi) => {
  const isNew = draft.taskId === null
  const key = draft.taskId ?? 'new'
  const id = esc(key)
  const { title, fields } = readDraft(draft, data.account, localClock(data.now).day)
  return (
    `<div class="cmp o" data-card="${id}" data-f="card-${id}"><div class="bd"><textarea class="c-t" data-f="${isNew ? 'qa' : `edt-${id}`}" data-in="title" rows="1" placeholder="Task name" aria-label="Task name">${esc(draft.text)}</textarea>` +
    `<textarea class="c-d" data-f="n-${id}" data-in="description" rows="1" placeholder="Description" aria-label="Description">${esc(draft.description)}</textarea>` +
    `<div class="cb-r">${chips(fields, key, data, ui)}</div><div class="hint">${hint(draft, title, fields, data)}</div><div class="c-bar">` +
    (isNew ? '<span></span>' : `<button class="b dng" data-a="delete" data-f="del-${id}">${icon('trash', 13)}Delete</button>`) +
    `<button class="b q" data-a="cancel" data-f="qc-${id}">Cancel</button><button class="b pri" data-a="submit" data-f="qs-${id}"${title ? '' : ' disabled'}>${isNew ? 'Add task' : 'Save'}</button></div></div></div>`
  )
}

const adder = (data: TasksData, ui: TasksUi) =>
  ui.adding
    ? card(ui.adding, data, ui)
    : `<div class="cmp"><label class="qa">${icon('plus', 15)}<input data-f="qa" data-in="title" placeholder="Add a task" aria-label="Add a task" autocomplete="off"></label></div>`

// ---- The list ----

const row = (t: Task, data: TasksData, ui: TasksUi) => {
  const draft = ui.editing.get(t.id)
  if (draft) return card(draft, data, ui)
  const id = esc(t.id)
  const name = esc(t.content)
  const isDone = ui.done.has(t.id)
  const isMenu = ui.menu !== null && 'taskId' in ui.menu.to && ui.menu.to.taskId === t.id
  const isBlocking = !isDone && data.blocking.includes(t)
  const pause = !isDone && data.coach && data.paused.includes(t) ? pauseOf(data.coach, data.now) : null
  const today = localClock(data.now).day
  const { day, time } = dueParts(t.due)
  const isLate = !!day && day < today
  const sent = data.sent.find(s => s.taskId === t.id)
  const to = sent && `${icon('bot', 12)}<span class="el">${esc(sent.title)}</span>`
  const meta =
    (isBlocking ? `<span class="due" style="--c:var(--warn)">${icon('lock', 12)}Blocks prompts</span>` : pause ? `<span class="due">${icon('pause', 12)}${pause}</span>` : '') +
    // Without a session known there is nothing to show yet.
    (sent ? (sent.sessionId ? `<button class="tto" data-a="show-sent" data-v="${esc(sent.sessionId)}" data-f="tto-${id}" aria-label="Sent to ${esc(sent.title)}. Show it">${to}</button>` : `<span class="tto">${to}</span>`) : '') +
    t.labels.map(l => tag(esc(l), esc(data.account.labels.find(x => x.name === l)?.color ?? ''))).join('')
  const act = (action: string, f: string, ic: IconName, label: string) => `<button class="ib" ${action} data-f="${f}-${id}" aria-label="${label}: ${name}" ${tip(label)}>${icon(ic, 14)}</button>`
  const menu = (kind: MenuKind, ic: IconName, label: string) => act(`data-a="menu" data-v="${kind}" data-id="${id}" aria-expanded="${isOpen(ui, `${kind}-${t.id}`)}"`, kind, ic, label)
  return (
    `<div class="tsk${isDone ? ' gone' : ''}${isMenu ? ' act' : ''}" data-f="t-${id}" style="--p:${priorityColor(t.priority)}">` +
    `<button class="ck${isDone ? ' on' : ''}" data-a="done" data-id="${id}" data-f="d-${id}" aria-label="Complete ${name}${t.priority > 1 ? `, priority ${5 - t.priority}` : ''}">${icon('check', 11, 2.8)}</button>` +
    `<div><div class="ti">${name}</div>${t.description ? `<div class="ds el">${esc(t.description.split('\n')[0])}</div>` : ''}${meta ? `<div class="meta">${meta}</div>` : ''}</div>` +
    `<span class="when"${isLate ? ' style="--c:var(--bad)"' : ''}>${t.isRecurring ? icon('repeat', 11) : ''}${day === today && !time ? '' : dueText(day, time, today)}</span>` +
    (isDone
      ? ''
      : `<div class="acts">${act(`data-a="edit" data-id="${id}"`, 'edit', 'pencil', 'Edit')}${menu('date', 'calendar', 'Reschedule')}${menu('agent', 'bot', 'Hand to an agent')}` +
        `${act(opens(`https://app.todoist.com/app/task/${encodeURIComponent(t.id)}`), 'ext', 'external-link', 'Open in Todoist')}</div>`) +
    '</div>'
  )
}

/** Today: the coach, the add row with the way to the backlog, then the bands. */
export const todayView = (data: TasksData, ui: TasksUi) => {
  const { bands } = data
  const band = (key: string, name: string, tasks: readonly Task[]) =>
    tasks.length ? group(!ui.folded.has(`g-${key}`), key, name, tasks.filter(t => !ui.done.has(t.id)).length, '', tasks.map(t => row(t, data, ui)).join('')) : ''
  const list = band('late', '<span style="color:var(--bad)">Late</span>', bands.late) + band('now', 'Today', bands.now) + band('later', 'Later today', bands.later) + band('upcoming', 'Upcoming', bands.upcoming)
  const backlog = bands.undated.length && !ui.adding ? `<button class="tobl" data-a="view" data-v="backlog" data-f="bkl">Backlog${count(bands.undated.length)}${icon('chevron-right', 14)}</button>` : ''
  return `${data.coach === undefined ? '' : coachRow(data.coach, data.blocking.filter(t => !ui.done.has(t.id)).length, data.now, data.pausing)}<div class="addr">${adder(data, ui)}${backlog}</div>${staleness(data)}${list || '<div class="empty">Nothing left for today.</div>'}`
}

/** The undated tasks, by project and section in Todoist's order. */
export const backlogView = (data: TasksData, ui: TasksUi) => {
  const { account, more } = data
  const all = data.bands.undated
  const labels = [...new Set(all.flatMap(t => t.labels))]
  const label = ui.label !== null && labels.includes(ui.label) ? ui.label : null
  const shown = all.filter(t => label === null || t.labels.includes(label)).sort((a, b) => a.order - b.order)
  const inbox = inboxOf(account.projects)
  const chip = (value: string, isOn: boolean, html: string) => `<button class="chip${isOn ? ' on' : ''}" data-a="filter" data-v="${esc(value)}" data-f="bf-${esc(value)}" aria-pressed="${isOn}">${html}</button>`
  const filters = chip('', label === null, `All${count(all.length)}`) + labels.map(l => chip(l, l === label, dot(esc(account.labels.find(x => x.name === l)?.color ?? 'var(--mut)')) + esc(l))).join('')
  const groups = account.projects.map(p => {
    const tasks = shown.filter(t => (t.projectId ?? inbox) === p.id)
    if (!tasks.length) return ''
    const key = `p-${p.id}`
    const isFolded = ui.folded.has(key)
    const sections = [null, ...sectionsOf(account, p.id)].map(s => {
      const own = tasks.filter(t => (s ? t.sectionId === s.id : !sectionsOf(account, p.id).some(x => x.id === t.sectionId)))
      return own.length ? (s ? `<div class="sct" data-f="s-${esc(s.id)}">${esc(s.name)}</div>` : '') + own.map(t => row(t, data, ui)).join('') : ''
    })
    return `<button class="pg" data-x="${esc(key)}" data-f="x-${esc(key)}" aria-expanded="${!isFolded}">${chevron}${dot(esc(p.color))}${esc(p.name)}${count(tasks.length)}</button>${isFolded ? '' : sections.join('')}`
  })
  return (
    `<button class="bk" data-a="view" data-v="today" data-f="bkl">${icon('chevron-right', 14)}Today</button><div class="bkh">Backlog${count(all.length)}<small>Tasks with no date</small></div>${adder(data, ui)}${staleness(data)}` +
    `<div class="fch">${filters}</div>${groups.join('') || '<div class="empty">No undated task.</div>'}${more ? `<div class="empty">${plural(more, 'more undated task')} in Todoist.</div>` : ''}`
  )
}

const TOKEN = '<code>~/.config/todoist/api-token</code>'

/** The whole tab while no task was ever read, by what keeps them from being read. */
export const noTasks = (status: TodoStatus) =>
  ({
    ok: '<div class="empty">Reading</div>',
    reading: '<div class="empty">Reading</div>',
    no_token: empty('Connect Todoist', `Put your API token in ${TOKEN}, readable by you alone. Tasks show within a minute.`),
    refused: empty('Todoist refuses the token', `Put a valid one in ${TOKEN}. Tasks show within a minute.`),
    unreachable: empty('Todoist does not answer', 'The panel tries again by itself.'),
  })[status]

const TROUBLE: Record<TodoStatus, string> = { ok: '', reading: '', no_token: `No token in ${TOKEN}`, refused: `Todoist refuses the token in ${TOKEN}`, unreachable: 'Todoist does not answer' }

/** Tasks that can no longer be read again stay, with their age and why. */
const staleness = ({ status, readAt, now }: TasksData) => (TROUBLE[status] ? `<div class="empty">${TROUBLE[status]}.${readAt === null ? '' : ` Read ${ago(now - readAt)}.`}</div>` : '')

// ---- The menus ----

const current = (isOn: boolean) => `aria-current="${isOn}"`

/** The hour a repeat's words end with, as `every day at 9:00`. */
const SAID_HOUR = /\s+(at\s+)?\d{1,2}(:\d\d(\s?[ap]m)?|\s?[ap]m)$/

/** How the task repeats, unfolding into Todoist's choices for its date and a field for other words. */
const repeats = (f: Fields, { isRepeatOpen, repeat }: Menu, today: string) => {
  const choices = repeatsOf(f.date || today)
  const picked = choices.find(c => c.words === f.recurrence.toLowerCase().replace(SAID_HOUR, ''))
  const head =
    `<button class="op" data-a="repeat-menu" data-f="repeat" aria-expanded="${isRepeatOpen}">${icon('repeat', 14)}<span>Repeat</span>` +
    `${f.recurrence ? `<span class="e el" style="flex:0 1 auto">${esc(f.recurrence)}</span>` : ''}${icon(isRepeatOpen ? 'chevron-down' : 'chevron-right', 14)}</button>`
  if (!isRepeatOpen) return head
  const option = (words: string, day: string, name: string, isOn: boolean) => `<button class="op in2" data-a="repeat" data-v="${words}" data-day="${day}" ${current(isOn)}><span>${name}</span></button>`
  return (
    head +
    choices.map(c => option(c.words, c.day, c.name, c === picked)).join('') +
    (f.recurrence ? option('', '', 'Does not repeat', false) : '') +
    `<label class="hr wide">Custom<input data-f="every" data-in="repeat" value="${esc(repeat ?? (picked ? '' : f.recurrence))}" placeholder="every 3 days" aria-label="Repeat, as every 3 days" autocomplete="off"></label>`
  )
}

export const dateMenu = (f: Fields, menu: Menu, now: number) => {
  const { month, text } = menu
  const today = localClock(now).day
  const pick = (day: string, ic: IconName, name: string) =>
    `<button class="op" data-a="date" data-v="${day}" ${current(f.date === day && !(f.recurrence && !day))}>${icon(ic, 14)}<span>${name}</span>${day ? `<span class="e">${shortDay(day)}</span>` : ''}</button>`
  const days: string[] = []
  for (let d = month; d.slice(0, 7) === month.slice(0, 7); d = addDays(d, 1)) days.push(d)
  const turn = (by: number, name: string, isOff = false) => `<button class="ib" data-a="month" data-v="${by}" data-f="month-${by}" aria-label="${name} month"${isOff ? ' disabled' : ''}>${icon(by < 0 ? 'chevron-left' : 'chevron-right', 14)}</button>`
  return (
    `${pick(today, 'sun', 'Today')}${pick(addDays(today, 1), 'arrow-right', 'Tomorrow')}${pick(nextMonday(today), 'calendar', 'Next week')}${pick('', 'ban', 'No date')}<hr>` +
    `<div class="cal"><header><span>${monthName(month)}</span>${turn(-1, 'Previous', month <= today)}${turn(1, 'Next')}</header><div>${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<span>${d}</span>`).join('')}${'<i></i>'.repeat((weekday(month) + 6) % 7)}` +
    days.map((d, i) => `<button data-a="date" data-v="${d}"${d < today ? ' disabled' : ''}${d === today ? ' class="td"' : ''} aria-pressed="${f.date === d}" aria-label="${shortDay(d)}">${i + 1}</button>`).join('') +
    `</div></div><label class="hr">${icon('clock', 14)}Time<input data-f="time" data-in="time" value="${esc(text)}" placeholder="09:00" aria-label="Time, as 09:00" autocomplete="off"></label><hr>${repeats(f, menu, today)}`
  )
}

export const projectMenu = (f: Fields, { text }: Menu, account: Account) => {
  const wanted = text.trim().toLowerCase()
  const option = (projectId: string, sectionId: string, html: string, cls = '') =>
    `<button class="op${cls}" data-a="project" data-v="${esc(projectId)}" data-section="${esc(sectionId)}" ${current(f.projectId === projectId && f.sectionId === sectionId)}>${html}</button>`
  const rows = account.projects.flatMap(p => [
    p.name.toLowerCase().includes(wanted) ? option(p.id, '', `${dot(esc(p.color))}<span>${esc(p.name)}</span>`) : '',
    ...sectionsOf(account, p.id).map(s => (s.name.toLowerCase().includes(wanted) ? option(p.id, s.id, `<span>${esc(s.name)}</span>`, ' in2') : '')),
  ])
  return `<label class="srch">${icon('search', 14)}<input data-f="find" data-in="find" value="${esc(text)}" placeholder="Find a project" aria-label="Find a project" autocomplete="off"></label><div class="ac" style="max-height:300px">${rows.join('')}</div>`
}

export const labelMenu = (f: Fields, account: Account) =>
  account.labels.length
    ? `<h5>Labels</h5><div class="ac" role="menu" aria-label="Labels" style="max-height:300px">${account.labels
        .map(l => {
          const isOn = f.labels.includes(l.name)
          return `<button class="op" role="menuitemcheckbox" data-a="label" data-v="${esc(l.name)}" aria-checked="${isOn}" style="--c:${esc(l.color)}">${icon('tag', 14)}<span>${esc(l.name)}</span>${isOn ? icon('check', 14, 2.2) : ''}</button>`
        })
        .join('')}</div>`
    : '<div class="empty" style="padding:6px 8px">No label in Todoist.</div>'

export const priorityMenu = (f: Fields) =>
  PRIORITIES.map(([value, color, name]) => `<button class="op" data-a="priority" data-v="${value}" ${current(f.priority === value)} style="--c:${color}">${icon('flag', 14)}<span>${name}</span>${f.priority === value ? icon('check', 14, 2.2) : ''}</button>`).join('')
