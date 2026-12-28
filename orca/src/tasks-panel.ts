// The Tasks tab: what the person does in it, and what is asked of the worker
// and of the session's coach for it. What it draws is in view/.

import './protocol'
import type { SessionState } from './api'
import { addRequest, changeOf, draftOf, dueOf, fieldsOfTask, inboxOf, isTouched, newDraft, readDraft, withChange, withPick } from './compose'
import type { Account, Draft, Fields } from './compose'
import { $, byName, toggleFold } from './dom'
import type { Change, Due, Task } from './model'
import type { SendTo } from './protocol'
import { bandsOf, blockingIn, daysBetween, dueParts, dueText, localClock, pausedIn, pressingOf } from './today'
import { whenAsked } from './ui'
import type { Need, PanelContext, TabPart } from './ui'
import { OFFERS_AT, coachSheet, isSameRules, offersAt, offersMenu, rulesOf, settingOf, withOffer } from './view/coach'
import type { SettingKey, Sheet } from './view/coach'
import { sendMenu } from './view/send'
import { anchorOf, backlogView, dateMenu, labelMenu, menuId, noTasks, openCount, priorityMenu, projectMenu, todayView } from './view/tasks'
import type { Menu, MenuKind, TasksData, TasksUi } from './view/tasks'

/** How long a task checked off stays, struck through. */
const DONE_MS = 900
/** How long the settings wait for the session to show what it was sent. */
const SAVE_MS = 15_000

const did = (request: Promise<{ ok: boolean }>) => request.then(r => r.ok, () => false)
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))

/** Words of a repeat that say their hour. */
const HOUR_SAID = /\d\s?[ap]m\b|\d:\d\d|\dh(\d\d)?(?!\p{L})|(^|\s)(at|à)\s+\d/iu

/** A typed hour as `HH:MM`; empty for an empty field, null when it is not one. */
const hourOf = (text: string) => {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(text.trim())
  return !text.trim() ? '' : m && Number(m[1]) < 24 ? `${m[1]!.padStart(2, '0')}:${m[2]}` : null
}

export function createTasksPanel(ctx: PanelContext): TabPart {
  const folded = new Set<string>()
  const done = new Set<string>()
  const editing = new Map<string, Draft>()
  const ui: TasksUi = { view: 'today', folded, label: null, adding: null, editing, menu: null, done }
  let sheet: Sheet | null = null
  /** The edited tasks as they stood, their description whole: what saving compares their card with. */
  const edited = new Map<string, Task>()
  /** Tasks drawn as a change on its way to Todoist leaves them. */
  const pending = new Map<string, Task>()
  let closeFloat: (() => void) | null = null

  // ---- What there is to draw ----

  const account = (): Account => ctx.todo()
  const today = () => localClock(ctx.now()).day
  const tasks = (): Task[] => {
    const list = ctx.todo().tasks ?? []
    return [...list.map(t => pending.get(t.id) ?? t), ...[...pending.values()].filter(p => !list.some(t => t.id === p.id))]
  }
  const taskOf = (id: string) => tasks().find(t => t.id === id)
  const session = (): SessionState | null => {
    const s = ctx.live().session
    return s && !s.isEnded ? s.state : null
  }
  const data = (): TasksData => {
    const state = session()
    const list = tasks()
    return {
      account: account(),
      bands: bandsOf(list, ctx.now()),
      blocking: blockingIn(list, state?.coach ?? null, ctx.now()),
      paused: pausedIn(list, state?.coach ?? null, ctx.now()),
      sent: ctx.live().sent,
      coach: state ? (state.coach ?? undefined) : null,
      pausing: ctx.asked().pause && { isOn: ctx.asked().pause!.value === 'on', when: whenAsked(state) },
      more: ctx.todo().moreTasks,
      status: ctx.todo().status,
      readAt: ctx.todo().tasksAt,
      now: ctx.now(),
    }
  }

  // What waits for the next drawing to be on the page: `html()` runs in the middle of one.
  let afterDraw: (() => void)[] = []
  const drawThen = (act: () => void) => {
    afterDraw.push(act)
    ctx.draw()
  }
  /** Draws, then gives the focus to `name`, its caret at the end or at `caret`. */
  const drawAndFocus = (name: string, caret?: number) =>
    drawThen(() => {
      const el = byName(name)
      el?.focus({ preventScroll: true })
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.setSelectionRange(caret ?? el.value.length, caret ?? el.value.length)
    })
  /** The focus enters a menu with it, on what it is to change or else at its first choice. */
  const enterMenu = () =>
    drawThen(() => ($('.pop [data-in=find]') ?? $('.pop :is([aria-current=true], [aria-pressed=true])') ?? $('.pop .op'))?.focus({ preventScroll: true }))
  const refused = (what: string) => ctx.toast(what, undefined, 'bad')

  // ---- Changing tasks ----
  // The worker tells the coach of each change once Todoist took it.

  /** Draws `task` in the place of Todoist's own until `asked` is over. Whether Todoist took it. */
  const drawnAs = async (task: Task, asked: () => Promise<boolean>) => {
    pending.set(task.id, task)
    ctx.draw()
    const ok = await asked()
    if (pending.get(task.id) === task) pending.delete(task.id)
    ctx.draw()
    return ok
  }

  const update = async (task: Task, change: Change) => {
    const ok = await drawnAs(withChange(task, change), () => did(orca.plugin.request('task.update', { id: task.id, change })))
    if (!ok) refused(`Todoist refused the change: ${task.content}`)
    return ok
  }

  /** Undoes a check: a routine is put back on its date, since reopening one does not. */
  const bringBack = async (task: Task) => {
    const ok = await drawnAs(task, async () => {
      const request = task.isRecurring
        ? orca.plugin.request('task.update', { id: task.id, change: { due: dueOf(fieldsOfTask(task, account())) } })
        : orca.plugin.request('task.reopen', { id: task.id })
      const isBack = await did(request)
      // It stays drawn as it was until the reading that holds it again.
      if (isBack) await did(orca.plugin.request('todoist.sync'))
      return isBack
    })
    if (!ok) refused(`Todoist could not bring it back: ${task.content}`)
  }

  const complete = async (id: string) => {
    const task = taskOf(id)
    if (!task || done.has(id)) return
    done.add(id)
    const closing = drawnAs(task, async () => {
      const [ok] = await Promise.all([did(orca.plugin.request('task.close', { id })), wait(DONE_MS)])
      done.delete(id)
      return ok
    })
    ctx.toast(`Done: ${task.content}`, async () => {
      if (await closing) await bringBack(task)
    })
    if (!(await closing)) refused(`Todoist refused, try again: ${task.content}`)
  }

  const reschedule = async (task: Task, due: Due | null) => {
    const was = dueOf(fieldsOfTask(task, account()))
    const repeat = due && due.recurrence !== (was?.recurrence ?? '') ? (due.recurrence ? `Repeats ${due.recurrence}` : 'No longer repeats') : null
    const said = !due ? 'No date' : (repeat ?? `Moved to ${dueText(due.date, due.time, today()).replace(/^T(?=oday|omorrow)/, 't')}`)
    if (await update(task, { due })) ctx.toast(`${said}: ${task.content}`, () => void update(taskOf(task.id) ?? task, { due: was }))
  }

  const send = async (task: Task, to: SendTo, name: string) => {
    const { ok, reason } = await orca.plugin.request('task.send', { id: task.id, content: task.content, to }).catch(() => ({ ok: false, reason: null }))
    if (ok) ctx.toast(`Sent to ${name}`)
    else refused(reason ?? `Could not be sent: ${task.content}`)
  }

  // ---- The card ----

  const setDraft = (draft: Draft) => {
    if (draft.taskId === null) ui.adding = draft
    else editing.set(draft.taskId, draft)
    ctx.draw()
  }

  const openEdit = (was: Task, draft: Draft) => {
    edited.set(was.id, was)
    setDraft(draft)
  }

  /** Another card opens, or another view: the edits where nothing changed close, the others stay. */
  const closeUntouched = () => {
    for (const [id, draft] of editing) if (!isTouched(draft, edited.get(id) ?? null)) editing.delete(id)
  }

  const startEdit = async (id: string) => {
    // The panel holds the first line of a description only: saving from it would cut the rest.
    const task = await orca.plugin.request('task.get', { id }).catch(() => null)
    if (!task) return refused('This task could not be read, try again')
    if (ui.adding && !isTouched(ui.adding, null)) ui.adding = null
    closeUntouched()
    if (!editing.has(id)) openEdit(task, draftOf(task, account()))
    drawAndFocus(`edt-${id}`)
  }

  const endCard = (draft: Draft) => {
    closeMenu()
    if (draft.taskId === null) {
      ui.adding = null
      // The add row takes the name of the card's field: with the focus on it, it would open the card again.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      ctx.draw()
    } else {
      editing.delete(draft.taskId)
      drawAndFocus(`edit-${draft.taskId}`)
    }
  }

  const add = async (draft: Draft) => {
    const read = readDraft(draft, account(), today())
    const asked = addRequest(draft, read, account())
    if (!asked) return
    // The list where the task goes shows; a line left to Todoist says it once read.
    const show = (isDated: boolean) => (ui.view = isDated ? 'today' : 'backlog')
    show(!!(read.fields.date || read.fields.recurrence))
    endCard(draft)
    const { task } = await orca.plugin.request('task.add', asked).catch(() => ({ task: null }))
    if (!task) {
      refused(`Todoist refused: ${read.title}`)
      // What was typed comes back, unless another task is being typed by now.
      if (!ui.adding || !isTouched(ui.adding, null)) setDraft(draft)
      return
    }
    show(!!task.due)
    ctx.toast(`Added: ${task.content}`, async () => {
      if (!(await did(orca.plugin.request('task.delete', { id: task.id, isNow: true })))) refused(`Todoist refused to delete: ${task.content}`)
    })
    ctx.draw()
  }

  const submit = async (draft: Draft) => {
    if (draft.taskId === null) return add(draft)
    const read = readDraft(draft, account(), today())
    const was = edited.get(draft.taskId)
    if (!read.title || !was) return
    const change = changeOf(was, draft, read, account())
    endCard(draft)
    if (!Object.keys(change).length || (await update(was, change)) || editing.has(was.id)) return
    openEdit(was, draft)
  }

  const remove = async (draft: Draft) => {
    const id = draft.taskId
    if (id === null) return
    endCard(draft)
    if (!(await did(orca.plugin.request('task.delete', { id })))) return refused(`Todoist refused to delete: ${draft.savedTitle}`)
    ctx.toast(`Deleted: ${draft.savedTitle}`, async () => {
      if (!(await did(orca.plugin.request('task.undelete', { id })))) refused('Too late: the task is deleted')
    })
  }

  // ---- The menus ----

  const draftOfCard = (card: string) => (card === 'new' ? ui.adding : (editing.get(card) ?? null))
  /** The draft of the card an element is in; that of a new task outside any. */
  const draftAt = (el: Element) => draftOfCard(el.closest<HTMLElement>('[data-card]')?.dataset.card ?? 'new')
  /** What a menu changes, as it stands; null once it is gone. */
  const fieldsIn = (to: Menu['to']): Fields | null => {
    if ('taskId' in to) {
      const task = taskOf(to.taskId)
      return task ? fieldsOfTask(task, account()) : null
    }
    const draft = draftOfCard(to.card)
    return draft && readDraft(draft, account(), today()).fields
  }

  const menuHtml = (menu: Menu) => {
    const f = fieldsIn(menu.to)
    if (!f) return ''
    switch (menu.kind) {
      case 'date':
        return dateMenu(f, menu, ctx.now())
      case 'project':
        return projectMenu(f, menu, account())
      case 'label':
        return labelMenu(f, account())
      case 'priority':
        return priorityMenu(f)
      case 'agent':
        return sendMenu(menu.targets, menu.agentType, ctx.now())
    }
  }

  /** A date chosen in a menu: sent at once for a task of the list, kept in the card otherwise. */
  const setDate = (menu: Menu, fields: Pick<Fields, 'date' | 'time' | 'recurrence'>) => {
    if ('card' in menu.to) return pick(menu, fields)
    const task = taskOf(menu.to.taskId)
    if (task) void reschedule(task, dueOf(fields as Fields))
  }

  /**
   * What the date menu's fields hold when it closes: other words for a
   * repeat, and for a task of the list the hour, which a card takes as it
   * is typed.
   */
  const keepTyped = (menu: Menu) => {
    const f = menu.kind === 'date' ? fieldsIn(menu.to) : null
    if (!f) return
    const hour = 'taskId' in menu.to ? hourOf(menu.text) : null
    const time = hour ?? f.time
    const recurrence = menu.repeat?.trim() ?? ''
    // The words set the first day, as those of the task's line do.
    if (recurrence && recurrence !== f.recurrence) setDate(menu, { recurrence, date: '', time: HOUR_SAID.test(recurrence) ? '' : time })
    else if (hour !== null && hour !== f.time) setDate(menu, { recurrence: f.recurrence, date: f.date || today(), time })
  }

  const closeMenu = (isKept = true) => {
    const { menu } = ui
    if (!menu) return
    ui.menu = null
    closeFloat?.()
    closeFloat = null
    if (isKept) keepTyped(menu)
  }

  const openMenu = (kind: MenuKind, to: Menu['to']) => {
    const isSame = ui.menu !== null && anchorOf(ui.menu) === menuId(kind, to)
    closeMenu()
    const f = fieldsIn(to)
    if (isSame || !f) return ctx.draw()
    const day = f.date > today() ? f.date : today()
    const menu: Menu = { kind, to, month: `${day.slice(0, 7)}-01`, text: kind === 'date' ? f.time : '', isRepeatOpen: false, repeat: null, targets: null, agentType: null }
    ui.menu = menu
    closeFloat = ctx.float(
      () => byName(anchorOf(menu)),
      () => menuHtml(menu),
      () => {
        if (ui.menu !== menu) return
        ui.menu = closeFloat = null
        keepTyped(menu)
        ctx.draw()
      },
    )
    if (kind === 'agent')
      void orca.plugin
        .request('task.targets')
        .catch(() => ({ agents: [], types: [], projects: [] }))
        .then(targets => {
          menu.targets = targets
          if (ui.menu === menu) enterMenu()
        })
    enterMenu()
  }

  /** Closes the menu after a choice, and gives the focus back to its button. */
  const leaveMenu = (menu: Menu, isKept = false) => {
    closeMenu(isKept)
    drawAndFocus(anchorOf(menu))
  }

  const pick = (menu: Menu, part: Partial<Fields>) => {
    const draft = 'card' in menu.to ? draftOfCard(menu.to.card) : null
    if (draft) setDraft(withPick(draft, part))
  }

  /** A choice made in the open menu. False when it is not one of its. */
  const choose = (menu: Menu, action: string, el: HTMLElement): boolean => {
    const value = el.dataset.v ?? ''
    const task = 'taskId' in menu.to ? taskOf(menu.to.taskId) : undefined
    const sendTo = (to: SendTo, name: string) => {
      leaveMenu(menu)
      if (task) void send(task, to, name)
    }
    const typeName = (id: string) => menu.targets?.types.find(t => t.id === id)?.name ?? 'agent'
    switch (action) {
      case 'month': {
        const [year = 0, month = 0] = menu.month.split('-').map(Number)
        menu.month = localClock(new Date(year, month - 1 + Number(value), 1, 12).getTime()).day
        ctx.draw()
        return true
      }
      case 'date': {
        const time = value ? (hourOf(menu.text) ?? fieldsIn(menu.to)?.time ?? '') : ''
        leaveMenu(menu)
        if (task) void reschedule(task, value ? { date: value, time, recurrence: task.recurrence ?? '' } : null)
        else pick(menu, value ? { date: value } : { date: '', time: '', recurrence: '' })
        return true
      }
      case 'repeat-menu':
        menu.isRepeatOpen = !menu.isRepeatOpen
        // It unfolds at the bottom of a menu that may be at its height.
        drawThen(() => byName('every')?.scrollIntoView({ block: 'nearest' }))
        return true
      case 'repeat': {
        const f = fieldsIn(menu.to)
        if (!f) return true
        const time = hourOf(menu.text) ?? f.time
        leaveMenu(menu)
        setDate(menu, { recurrence: value, date: el.dataset.day || f.date, time })
        return true
      }
      case 'project':
        leaveMenu(menu)
        pick(menu, { projectId: value, sectionId: el.dataset.section ?? '' })
        return true
      case 'label': {
        const labels = fieldsIn(menu.to)?.labels ?? []
        pick(menu, { labels: labels.includes(value) ? labels.filter(l => l !== value) : [...labels, value] })
        return true
      }
      case 'priority':
        leaveMenu(menu)
        pick(menu, { priority: Number(value) })
        return true
      case 'workspace':
        menu.agentType = value || null
        enterMenu()
        return true
      case 'send-agent':
        sendTo({ kind: 'agent', terminalId: value }, menu.targets?.agents.find(a => a.terminalId === value)?.title ?? 'the agent')
        return true
      case 'send-new':
        sendTo({ kind: 'newAgent', type: value }, `a new ${typeName(value)} agent`)
        return true
      case 'send-workspace':
        if (menu.agentType) sendTo({ kind: 'newWorkspace', type: menu.agentType, projectId: value }, `a new workspace of ${menu.targets?.projects.find(p => p.id === value)?.name ?? 'the project'}`)
        return true
      default:
        return false
    }
  }

  // ---- The coach ----

  const closeSheet = () => {
    closeOffers()
    sheet = null
    drawAndFocus('set')
  }

  /** The settings cover the panel: what is under them leaves the tab order. */
  const cover = () => {
    const over = $('.set')
    const under = [$('#need'), $('#tabs'), $('#foot'), ...(over?.parentElement?.children ?? [])]
    for (const el of under) if (el instanceof HTMLElement && el !== over) el.inert = over !== null
  }

  const notSaved = (why: string) => {
    if (!sheet) return
    Object.assign(sheet, { sending: null, error: why })
    // The Save button lost the focus while it was disabled.
    drawThen(() => document.activeElement === document.body && byName('save')?.focus())
  }

  /** The session shows what it was sent, or why it refused it. */
  const settleSave = () => {
    const sending = sheet?.sending
    const state = session()
    if (!sheet || !sending || !state?.coach) return
    if (state.refusal?.action === 'coachSet' && state.refusal.at !== sending.refusedAt) notSaved(state.refusal.reason)
    else if (isSameRules(sending.rules, rulesOf(state.coach))) {
      closeSheet()
      afterDraw.push(() => ctx.toast('Saved. Applies at the next prompt'))
    }
  }

  const saveRules = async () => {
    const state = session()
    if (!sheet || !state?.coach) return
    const mine = sheet
    const { rules } = mine
    const saved = rulesOf(state.coach)
    const sending = { rules: { block: [...rules.block], except: [...rules.except] }, refusedAt: state.refusal?.at ?? null }
    Object.assign(mine, { sending, error: null })
    ctx.draw()
    const fail = (why: string) => {
      if (sheet === mine && mine.sending === sending) notSaved(why)
    }
    for (const key of ['block', 'except'] as const) {
      const value = settingOf(rules[key])
      if (value !== settingOf(saved[key]) && !(await ctx.act({ type: 'coachSet', key, value })).ok) return fail('The session does not answer')
    }
    setTimeout(() => fail('The session has not confirmed it. Try again'), SAVE_MS)
  }

  const closeOffers = () => {
    if (!sheet?.offered) return
    sheet.offered = null
    closeFloat?.()
    closeFloat = null
  }

  /** What can be written at the caret of a rule, in a menu next to its word. */
  const offer = (el: HTMLInputElement) => {
    if (!sheet) return
    const [key, index] = [el.dataset.k as SettingKey, Number(el.dataset.i)]
    const offers = offersAt(el.value, el.selectionStart ?? el.value.length, account())
    const was = sheet.offered
    if (!offers.list.length || (was && (was.key !== key || was.index !== index))) closeOffers()
    if (!offers.list.length) return ctx.draw()
    const isOpen = sheet.offered !== null
    sheet.offered = { key, index, offers, chosen: 0 }
    drawThen(() => {
      light(el)
      // The word it opens next to is on the page now.
      if (isOpen || !sheet?.offered || closeFloat) return
      closeFloat = ctx.float(
        () => byName(OFFERS_AT),
        () => (sheet?.offered ? offersMenu(sheet.offered) : ''),
        () => {
          if (!sheet?.offered) return
          sheet.offered = closeFloat = null
          ctx.draw()
        },
      )
    })
  }

  /** A rule longer than its field: its colours scroll with its text. */
  const light = (el: HTMLInputElement) => {
    if (el.previousElementSibling) el.previousElementSibling.scrollLeft = el.scrollLeft
  }

  const takeOffer = (i: number) => {
    const offered = sheet?.offered
    const el = offered && byName(`r-${offered.key}-${offered.index}`)
    const chosen = offered?.offers.list[i]
    if (!sheet || !offered || !chosen || !(el instanceof HTMLInputElement)) return
    const next = withOffer(el.value, el.selectionStart ?? el.value.length, offered.offers, chosen)
    sheet.rules[offered.key][offered.index] = next.text
    drawThen(() => {
      el.focus()
      el.setSelectionRange(next.caret, next.caret)
      offer(el)
    })
  }

  // ---- Events ----

  const setView = (view: TasksUi['view']) => {
    closeMenu()
    ui.view = view
    closeUntouched()
    // The card of a new task takes the place of the way to the backlog.
    drawAndFocus(view === 'today' && ui.adding ? 'qa' : 'bkl')
    drawThen(() => byName('bkl')?.closest('.scroll')?.scrollTo(0, 0))
    // What changed elsewhere to an undated task shows once the backlog opens.
    if (view === 'backlog') void did(orca.plugin.request('todoist.sync'))
  }

  const onClick = (target: Element): boolean => {
    // A click beside an empty card puts it away.
    if (ui.adding && !isTouched(ui.adding, null) && !target.closest('.cmp,.pop')) endCard(ui.adding)
    const el = target.closest<HTMLElement>('[data-a],[data-x]')
    if (!el) {
      if (!(target instanceof HTMLInputElement) || target.dataset.in !== 'rule') return false
      offer(target)
      return true
    }
    const key = el.dataset.x
    if (key !== undefined) {
      const flip = () => {
        if (!folded.delete(key)) folded.add(key)
        ctx.drawNow()
      }
      // A band folds one element; a project's rows follow it without one.
      void toggleFold(el, flip, () => (el.classList.contains('gh') ? el.nextElementSibling : null))
      return true
    }
    const { a: action = '', v: value = '', id = '' } = el.dataset
    if (ui.menu && choose(ui.menu, action, el)) return true
    const draft = draftAt(el)
    switch (action) {
      case 'menu':
        openMenu(value as MenuKind, id ? { taskId: id } : { card: el.dataset.to ?? 'new' })
        return true
      case 'done':
        void complete(id)
        return true
      case 'edit':
        closeMenu()
        void startEdit(id)
        return true
      case 'show-sent':
        void did(orca.plugin.request('session.pick', { sessionId: value, isFocused: true })).then(ok => ok || refused('Orca could not show this session'))
        ctx.show('session')
        return true
      case 'submit':
        if (draft) void submit(draft)
        return true
      case 'cancel':
        if (draft) endCard(draft)
        return true
      case 'delete':
        if (draft) void remove(draft)
        return true
      case 'view':
        setView(value === 'backlog' ? 'backlog' : 'today')
        return true
      case 'filter':
        ui.label = value || null
        ctx.draw()
        return true
      case 'pause':
      case 'resume':
        ctx.choose('pause', action === 'pause' ? 'on' : 'off', { type: 'coachPause', length: action === 'pause' ? '1h' : null })
        return true
      case 'settings': {
        const coach = session()?.coach
        if (!coach) return true
        closeMenu()
        sheet = { rules: rulesOf(coach), sending: null, error: null, offered: null }
        drawAndFocus('back')
        return true
      }
      case 'close-settings':
        closeSheet()
        return true
      case 'save-rules':
        closeOffers()
        void saveRules()
        return true
      case 'add-rule':
      case 'drop-rule': {
        if (!sheet) return true
        closeOffers()
        const rules = sheet.rules[el.dataset.k as SettingKey]
        if (action === 'add-rule') drawAndFocus(`r-${el.dataset.k}-${rules.push('') - 1}`)
        else {
          rules.splice(Number(el.dataset.i), 1)
          drawAndFocus(`add-${el.dataset.k}`)
        }
        return true
      }
      case 'offer':
        takeOffer(Number(value))
        return true
      default:
        return false
    }
  }

  const onInput = (el: HTMLInputElement | HTMLTextAreaElement): boolean => {
    const { menu } = ui
    const draft = draftAt(el)
    switch (el.dataset.in) {
      case 'title':
        setDraft(draft ? { ...draft, text: el.value } : newDraft(account(), el.value))
        return true
      case 'description':
        if (draft) setDraft({ ...draft, description: el.value })
        return true
      case 'find':
      case 'time': {
        if (!menu) return true
        menu.text = el.value
        const time = hourOf(el.value)
        const f = fieldsIn(menu.to)
        if (menu.kind === 'date' && 'card' in menu.to && time !== null && f) pick(menu, { time, ...(time && !f.date ? { date: today() } : {}) })
        ctx.draw()
        return true
      }
      case 'repeat':
        if (menu) menu.repeat = el.value
        ctx.draw()
        return true
      case 'rule':
        if (!sheet || !(el instanceof HTMLInputElement)) return true
        sheet.rules[el.dataset.k as SettingKey][Number(el.dataset.i)] = el.value
        sheet.error = null
        offer(el)
        return true
      default:
        return false
    }
  }

  const onRuleKey = (e: KeyboardEvent, el: HTMLInputElement): boolean => {
    const offered = sheet?.offered
    if (!offered) {
      if (e.key === 'ArrowDown') offer(el)
      else if (e.key === 'Enter') el.blur()
      else return false
      return true
    }
    const n = offered.offers.list.length
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      offered.chosen = (offered.chosen + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
      drawThen(() => document.getElementById(`ac-${offered.chosen}`)?.scrollIntoView({ block: 'nearest' }))
    } else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) takeOffer(offered.chosen)
    else return false
    return true
  }

  const onKey = (e: KeyboardEvent, el: HTMLElement): boolean => {
    if (e.isComposing) return false
    if (el instanceof HTMLInputElement && el.dataset.in === 'rule' && onRuleKey(e, el)) return true
    const { menu } = ui
    if (e.key === 'Enter' && el.dataset.in === 'title') {
      const draft = draftAt(el)
      if (draft) void submit(draft)
      return true
    }
    if (e.key === 'Enter' && (el.dataset.in === 'time' || el.dataset.in === 'repeat') && menu) {
      leaveMenu(menu, true)
      return true
    }
    if (e.key !== 'Escape') return false
    // With a menu open, the shell closes it and keeps the key.
    const open = [ui.adding, ...editing.values()].filter(d => d !== null)
    const draft = el.closest('[data-card]') ? draftAt(el) : open.length === 1 ? open[0] : null
    if (sheet) closeSheet()
    else if (draft) endCard(draft)
    else return false
    return true
  }

  const onEvent = (e: Event): boolean => {
    const el = e.target
    if (!(el instanceof Element)) return false
    if (e.type === 'click') return onClick(el)
    if (e.type === 'input') return (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && onInput(el)
    if (e.type === 'keydown') {
      const isMine = el instanceof HTMLElement && onKey(e as KeyboardEvent, el)
      if (isMine) e.preventDefault()
      return isMine
    }
    if (!(el instanceof HTMLInputElement)) return false
    const isRule = el.dataset.in === 'rule'
    if (e.type === 'focusin') {
      if (el.dataset.in === 'title' && !ui.adding) {
        closeUntouched()
        ui.adding = newDraft(account())
        drawAndFocus('qa')
        return true
      }
      if (isRule) offer(el)
      return isRule
    }
    const to = e.type === 'focusout' ? (e as FocusEvent).relatedTarget : null
    // A click on a suggestion moves the focus into the menu, before it takes it.
    if (isRule && to instanceof Element && !to.closest('.pop')) {
      closeOffers()
      ctx.draw()
      return true
    }
    if (e.type === 'scroll' && isRule) light(el)
    return e.type === 'scroll' && isRule
  }

  // ---- The tab ----

  let isCovered = false
  const html = () => {
    const ready = afterDraw
    afterDraw = []
    if (isCovered || sheet) ready.unshift(cover)
    isCovered = sheet !== null
    if (ready.length) queueMicrotask(() => ready.forEach(act => act()))
    if (!ctx.todo().tasks) return noTasks(ctx.todo().status)
    settleSave()
    for (const id of editing.keys()) if (!taskOf(id)) editing.delete(id)
    if (ui.menu && !fieldsIn(ui.menu.to)) queueMicrotask(() => closeMenu(false))
    const d = data()
    const coach = session()?.coach
    return (ui.view === 'backlog' ? backlogView(d, ui) : todayView(d, ui)) + (sheet ? coachSheet(sheet, coach ? rulesOf(coach) : null, tasks(), d.account, d.now) : '')
  }

  const reveal = (id: string) => {
    const task = taskOf(id)
    const { bands } = data()
    const band = task && (['late', 'now', 'later', 'upcoming', 'undated'] as const).find(b => bands[b].includes(task))
    if (task && band) {
      ui.view = band === 'undated' ? 'backlog' : 'today'
      folded.delete(band === 'undated' ? `p-${task.projectId ?? inboxOf(account().projects)}` : `g-${band}`)
      if (ui.label !== null && !task.labels.includes(ui.label)) ui.label = null
    }
    ctx.show('tasks', `[data-f="t-${id}"]`)
  }

  const needs = (): Need[] => {
    if (!ctx.todo().tasks) return []
    const { blocking: block, late } = pressingOf(tasks().filter(t => !done.has(t.id)), session()?.coach ?? null, ctx.now())
    const show = (task: Task) => () => {
      // The others it counts are in either band.
      folded.delete('g-late')
      folded.delete('g-now')
      reveal(task.id)
    }
    const out: Need[] = []
    const [first] = block
    if (first && block.length === 1) out.push({ id: `task-${first.id}`, icon: 'lock', tone: 'warn', title: first.content, detail: 'Blocks your prompts', button: 'Done', run: () => void complete(first.id) })
    else if (first) out.push({ id: 'tasks-blocking', icon: 'lock', tone: 'warn', title: `${block.length} tasks block your prompts`, detail: `${first.content}, and ${block.length - 1} more`, button: 'Show', run: show(first) })
    const [oldest] = late
    if (oldest) {
      const days = daysBetween(dueParts(oldest.due).day, today())
      out.push({ id: 'tasks-late', icon: 'circle-alert', tone: 'bad', title: `${late.length} ${block.length ? 'more ' : ''}${late.length === 1 ? 'task' : 'tasks'} late`, detail: `Oldest is ${days} ${days === 1 ? 'day' : 'days'} overdue`, button: 'Show', run: show(oldest) })
    }
    return out
  }

  return {
    html,
    badge: () => (ctx.todo().tasks ? openCount(bandsOf(tasks(), ctx.now()), done) : null),
    needs,
    reveal,
    onEvent,
    save: () => ({ folded: [...folded] }),
    restore(saved) {
      const keys = (saved as { folded?: unknown } | null)?.folded
      if (Array.isArray(keys)) for (const k of keys) if (typeof k === 'string') folded.add(k)
    },
  }
}
