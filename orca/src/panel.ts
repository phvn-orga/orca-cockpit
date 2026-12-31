// The panel, in Orca's right sidebar: what needs the person at the top, one tab
// under it, the quotas pinned at the bottom. It draws what the worker reads and
// sends the person's actions back to it. The frame has no network: the font and
// Floating UI ship with the plugin, and Orca hands it the theme as --orca-*
// variables.

import './protocol'
import type { Action, SessionRefusal } from './api'
import { isModel } from './api'
import { noAnswers, settleAnswers, startAnswer, takeAnswerBack } from './approvals'
import type { Answer } from './approvals'
import { stillAsked, withAsk } from './asked'
import type { AskedKey } from './asked'
import { createAskPanel } from './ask-panel'
import type { Domain } from './assess'
import { $, byName, morph, toggleFold } from './dom'
import { closeMenu, checkTip, drawMenu, hideTip, isInMenu, isMenuOpen, openMenu, showPoint, startFloat, toast } from './float'
import { ago } from './format'
import { metricsOf } from './metrics'
import type { Metric } from './metrics'
import { EMPTY_LIVE, EMPTY_TODO } from './model'
import type { Attention, ForgeStatus, Live, PullDetails, PullLog, SessionPull, SessionView, Todo } from './model'
import { CLOSED, dropAnswer, dropReply, isOnlyAsk, keepAnswer, nextAsk, noReplies, openAnswer, refuseReply, replyKey, setDraft, settleReplies, startAnswers, startReply, takeBack, takesAnswers } from './replies'
import type { Curve } from './spark'
import { STYLE } from './styles'
import { targetOf } from './subject'
import type { SortBy } from './subject'
import { createTasksPanel } from './tasks-panel'
import type { Need, PanelContext, TabId, TabPart } from './ui'
import { machineTab } from './view/machine'
import { needsYou } from './view/needs'
import { CHECKS_SECTION, isJobOpen, jobKey, pullKey, viewKey } from './view/pulls'
import { quotasFoot, quotasOf } from './view/quotas'
import { readsBadge, readsTab } from './view/reads'
import { answerName, sessionTab, topicKey } from './view/session'
import type { SessionUi } from './view/session'
import { FRAME, badge, isTab, nextTab, sessionMark, tabBar } from './view/shell'
import { dot } from './ui'

const asset = (path: string) => new URL(path, import.meta.url).href

// ---- What is drawn ----

let live: Live = EMPTY_LIVE
let todo: Todo = EMPTY_TODO
/** The worker answered: until then nothing is known, which is not the same as nothing to show. */
let isRead = false

let tab: TabId = 'session'
let by: SortBy = 'cpu'
let tile: Domain | null = null
const held = new Map<string, number>()
let week: string | null = null
const opened = new Set<string>()
/** What the person folded or unfolded, by key; the groups (`g-`) are kept across restarts. */
let folds: Record<string, boolean> = {}
const isOpen = (key: string, byDefault = false) => folds[key] ?? byDefault

/** What was read of the pull requests and of the logs that are open, by session. A reading that failed is taken again later. */
type Reading<T> = { version: string; value: T; isReading: boolean; failedAt: number | null }
const pullReads = new Map<string, Reading<{ details: PullDetails | null; status: ForgeStatus }>>()
const logReads = new Map<string, Reading<PullLog | null>>()
const readKey = (...parts: string[]) => JSON.stringify([shownId, ...parts])

const sessionUi: SessionUi = {
  ...noReplies(),
  isOpen,
  asked: {},
  cpu: [],
  pull: null,
  readOf: key => pullReads.get(readKey(key))?.value ?? { details: null, status: 'reading' },
  logOf: (key, job) => {
    const read = logReads.get(readKey(key, job))
    return { log: read?.value ?? null, isReading: !read || (read.isReading && read.failedAt === null) }
  },
}
/** Where the list was when a pull request took its place; null when it was entered from elsewhere. */
let leftAt: number | null = null
/** The session the CPU readings are about. */
let shownId: string | null = null
/** When each session's last refusal heard was: one that came while another was shown is told on the way back. */
const heard = new Map<string, number>()
/** A pull request to open once its session is the one shown. */
let seeing: { sessionId: string; key: string } | null = null
/** A topic to open once its session is the one shown. */
let answering: { sessionId: string; topic: string } | null = null

let metrics: Metric[] = []
let curves = new Map<string, Curve>()
let needs: Need[] = []

// ---- Drawing ----

/** The pointer is down: a field that closes then, or a list that grows, would move the button under it before its click. */
let isPressing = false
let isHeld = false
function onPress(e: Event) {
  isPressing = e.type === 'pointerdown'
  if (isPressing || !isHeld) return
  isHeld = false
  // The click comes next.
  setTimeout(draw)
}

let isAsked = false
/** Draws soon, once, however many ask; once the pointer is up when it is down. */
function draw() {
  if (isPressing) isHeld = true
  if (isAsked || isPressing) return
  isAsked = true
  queueMicrotask(() => {
    isAsked = false
    drawNow()
  })
}

/** A fold is moving: drawing waits, or it would undo what the animation holds. */
let isFolding = false

function drawNow(isForced = false) {
  if (!isRead || document.hidden || (isFolding && !isForced)) return
  const now = Date.now()
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null

  needs = [...live.attention.map(a => needOf(a, now)), ...tasks.needs()]
  morph($('#need')!, needsYou(needs, isOpen('needs')))

  metrics = live.machine ? metricsOf(live.machine, live.series, now) : []
  const ill = metrics.find(m => m.alerts.length)
  const readsUi = { week, opened }
  morph(
    $('#tabs')!,
    tabBar(tab, {
      session: sessionMark(live),
      tasks: badge(tasks.badge(), 'open'),
      machine: ill ? { html: dot('var(--warni)'), says: `${ill.name}: ${ill.alerts[0]!}` } : null,
      reads: badge(readsBadge(live, readsUi), 'unread'),
    }),
  )

  const section = $('#tab')!
  section.dataset.k = tab
  section.setAttribute('aria-labelledby', `tab-${tab}`)
  const body = { session: () => sessionTab(live, todo, sessionUi, now), tasks: () => tasks.html(), machine: () => machineTab({ ...live, processes: asks.withAsked(live.processes) }, metrics, { isOpen, tile, by, held, ask: asks.ui(), asking: asks.program() }), reads: () => readsTab(live, readsUi, now) }
  morph($('#body')!, body[tab]())

  const quotas = quotasOf(live, now)
  const foot = $('#foot')!
  morph(foot, quotasFoot(live, quotas, isOpen('quotas'), now))
  $('#panel')!.style.setProperty('--foot', `${foot.offsetHeight}px`)

  curves = new Map([...metrics.map(m => [m.id, m.curve] as const), ...quotas.flatMap(q => (q.curve ? [[`q-${q.name}`, q.curve] as const] : []))])

  // An element drawn again elsewhere lost the focus: it goes to the one that took its name.
  if (focused?.dataset.f && document.activeElement !== focused && !isInMenu(focused)) byName(focused.dataset.f)?.focus({ preventScroll: true })
  checkTip()
  drawMenu()
  save()
  readPulls()
}

let saved = ''
/** Keeps what the person chose, when it changed. */
function save() {
  const kept = { tab, by, groups: Object.fromEntries(Object.entries(folds).filter(([k]) => k.startsWith('g-'))), tasks: tasks.save() }
  const text = JSON.stringify(kept)
  if (text === saved) return
  saved = text
  void orca.storage.set('ui', JSON.parse(text)).catch(() => {})
}

function restore(value: unknown) {
  const kept = (value ?? {}) as { tab?: unknown; by?: unknown; groups?: Record<string, boolean>; tasks?: unknown }
  if (isTab(kept.tab)) tab = kept.tab
  if (kept.by === 'mem') by = 'mem'
  folds = { ...kept.groups }
  if (kept.tasks !== undefined) tasks.restore(kept.tasks)
}

const calm = matchMedia('(prefers-reduced-motion: reduce)')

/** Brings an element of the tab under the tabs, and lights it up for a moment. */
function reveal(selector: string) {
  const el = $(selector, $('#body')!)
  if (!el) return
  const scroll = $('#scroll')!
  const top = el.getBoundingClientRect().top - scroll.getBoundingClientRect().top - $('#tabs .ptabs')!.offsetHeight
  scroll.scrollBy({ top: top - 12, behavior: calm.matches ? 'auto' : 'smooth' })
  el.classList.add('hl')
  setTimeout(() => el.classList.remove('hl'), 1800)
}

function show(to: TabId, selector?: string) {
  if (to !== tab) $('#scroll')!.scrollTop = Math.min($('#scroll')!.scrollTop, $('#need')!.offsetHeight)
  tab = to
  closeMenu()
  drawNow()
  if (selector) reveal(selector)
}

/** The session itself, not the pull request opened in its place. */
function showSession() {
  sessionUi.pull = null
  show('session')
}

// ---- What the worker is asked ----

const request = async (action: Action, sessionId: string) => (await orca.plugin.request('session.action', { sessionId, action }).catch(() => ({ ok: false }))).ok

async function act(action: Action) {
  const shown = live.session && !live.session.isEnded ? [live.session.sessionId] : []
  // Any session reads the coach's tasks again; the rest is the shown one's own.
  const ids = action.type === 'coachRefresh' ? new Set([...shown, ...live.sessions.map(s => s.sessionId)]) : shown
  for (const id of ids) if (await request(action, id)) return { ok: true }
  return { ok: false }
}

/** Asks the session shown for `action`, and says so when it does not listen. */
async function ask(action: Action, done = '') {
  const { ok } = await act(action)
  if (ok && done) toast(done)
  if (!ok) toast('The session does not answer', undefined, 'bad')
  return ok
}

/** Shows what the person chose until the session's state says it, or its refusal. */
async function choose(key: AskedKey, value: string, action: Action) {
  const v = live.session
  // Asked already, it waits for the session: a second press would queue it twice.
  if (!v || sessionUi.asked[v.sessionId]?.[key]?.value === value) return
  const asked = withAsk(sessionUi.asked[v.sessionId] ?? {}, key, value, v.state)
  sessionUi.asked[v.sessionId] = asked
  draw()
  if (await ask(action)) return
  const { [key]: now, ...others } = sessionUi.asked[v.sessionId] ?? {}
  if (now === asked[key]) sessionUi.asked[v.sessionId] = others
  draw()
}

async function openPage(url: string) {
  const { ok, reason = 'Orca could not open the page' } = await orca.plugin.request('open', { url }).catch(() => ({ ok: false, reason: undefined }))
  if (!ok) toast(reason, undefined, 'bad')
}

const pick = (sessionId: string) => void orca.plugin.request('session.pick', { sessionId, isFocused: true }).catch(() => ({ ok: false })).then(({ ok }) => ok || toast('Orca could not show this session', undefined, 'bad'))

// ---- Pull requests ----

/** How long a reading that failed waits before it is taken again. */
const AGAIN_MS = 30_000
/** How long the worker may take over a log: the longest Orca lets it. */
const LOG_MS = 120_000

/** Reads `key` once for each `version`, keeping what was read before meanwhile. */
function readOnce<T>(reads: Map<string, Reading<T>>, key: string, version: string, before: T, ask: () => Promise<{ value: T; isRead: boolean }>) {
  const last = reads.get(key)
  if (last?.isReading || (last?.version === version && (last.failedAt === null || Date.now() - last.failedAt < AGAIN_MS))) return
  // One taken again after a failure does not pass for the first.
  const reading: Reading<T> = { version, value: last?.value ?? before, isReading: true, failedAt: last?.failedAt ?? null }
  reads.set(key, reading)
  void ask()
    .catch(() => ({ value: reading.value, isRead: false }))
    .then(({ value, isRead }) => {
      Object.assign(reading, { value, isReading: false, failedAt: isRead ? null : Date.now() })
      draw()
    })
}

/** Reads the pull requests that are open on the page, and the logs of their checks that are: not at each refresh of the state. */
function readPulls() {
  const v = live.session
  if (tab !== 'session' || !v) return
  const { sessionId } = v
  const isShown = (p: SessionPull) => (sessionUi.pull === null ? isOpen('g-pulls', true) && isOpen(pullKey(p.key)) : p.key === sessionUi.pull)
  for (const p of v.pulls.filter(isShown)) {
    const failed = (p.checks?.jobs ?? []).filter(j => j.state === 'failed' && j.id)
    // A comment changes `updatedAt`; a new run of the checks, their jobs.
    const version = JSON.stringify([p.pr.updatedAt, p.pr.head, p.pr.state, failed.map(j => [j.id, j.finishedAt])])
    const key = readKey(p.key)
    readOnce(pullReads, key, version, { details: null, status: 'reading' as ForgeStatus }, async () => {
      const read = await orca.plugin.request('pull.read', { sessionId, key: p.key })
      // What was read before stays when it cannot be read again.
      return { value: read.details ? read : { details: pullReads.get(key)?.value.details ?? null, status: read.status }, isRead: read.details !== null }
    })
    const read = pullReads.get(key)!
    const where = sessionUi.pull === null ? pullKey(p.key) : viewKey(p.key)
    for (const { id, ...j } of failed) {
      if (!id || !isJobOpen(p.checks!, where, p.checks!.jobs.find(o => o.id === id)!, isOpen)) continue
      // The preview shows the log of a check that says nothing else only.
      if (sessionUi.pull === null && (read.value.status === 'reading' || read.value.details?.errors[id]?.length)) continue
      if (sessionUi.pull !== null && !isOpen(CHECKS_SECTION, true)) continue
      readOnce(logReads, readKey(p.key, id), `${j.name}:${j.finishedAt}`, null, async () => {
        const { log } = await orca.plugin.request('pull.log', { sessionId, key: p.key, job: id }, { timeoutMs: LOG_MS })
        return { value: log, isRead: log !== null }
      })
    }
  }
}

/** Shows a pull request in the place of the session, from its top; with `job`, that check unfolded. */
function openPull(key: string, job?: string) {
  leftAt = sessionUi.pull === null && tab === 'session' ? $('#scroll')!.scrollTop : null
  sessionUi.pull = key
  // Azure DevOps does not say when a description was edited: it is read again each time.
  const known = pullReads.get(readKey(key))
  if (known && !known.isReading) known.version = ''
  if (job !== undefined) {
    folds[CHECKS_SECTION] = true
    folds[jobKey(viewKey(key), { id: job, name: '' })] = true
  }
  tab = 'session'
  closeMenu()
  drawNow()
  $('#scroll')!.scrollTop = $('#need')!.offsetHeight
  byName('pull-back')?.focus({ preventScroll: true })
}

/** Back to the list as it was, on the row left. */
function closePull() {
  const { pull } = sessionUi
  if (pull === null) return
  sessionUi.pull = null
  drawNow()
  $('#scroll')!.scrollTop = leftAt ?? $('#need')!.offsetHeight
  byName(`x-${pullKey(pull)}`)?.focus({ preventScroll: true })
}

/** Opens the pull request Needs you asked for, once its session is the one shown. */
function seePull() {
  if (!seeing || live.session?.sessionId !== seeing.sessionId) return
  const { key } = seeing
  seeing = null
  if (live.session.pulls.some(p => p.key === key)) openPull(key)
  else showSession()
}

/** Asks the worker something of a pull request of the session shown, and says why it could not. */
async function askPull(name: 'pull.review' | 'pull.openLog' | 'pull.openFile', input: Record<string, unknown>) {
  const sessionId = live.session?.sessionId
  if (!sessionId) return
  const { ok, reason = 'Orca could not open it' } = await orca.plugin.request(name, { sessionId, ...input } as never, { timeoutMs: LOG_MS }).catch(() => ({ ok: false, reason: undefined }))
  if (!ok) toast(reason, undefined, 'bad')
}

// ---- Requests for approval ----

const answers = noAnswers()

/** The entry of Needs you that holds a request, while it waits. */
const requestOf = (id: string) => live.attention.find(a => a.id === id && a.approval)

async function answerRequest(id: string, answer: Answer) {
  const a = requestOf(id)
  if (!a?.approval) return
  const sent = startAnswer(answers, id, answer, a.approval.updatedAt, Date.now())
  if (!sent) return
  drawNow()
  const isTaken = await request({ type: 'approval', id: a.approval.id, answer, text: sent.text, updatedAt: sent.updatedAt }, a.sessionId)
  if (isTaken || answers.sent[id] !== sent) return
  takeAnswerBack(answers, id, 'The session does not answer')
  draw()
}

function openCorrection(id: string) {
  answers.writing = id
  drawNow()
  byName(`cr-${id}`)?.focus({ preventScroll: true })
}

function closeCorrection(id: string) {
  answers.writing = null
  delete answers.drafts[id]
  drawNow()
  byName(`correct-${id}`)?.focus({ preventScroll: true })
}

async function openLink(id: string, index: number) {
  const a = requestOf(id)
  if (!a?.approval) return
  delete answers.unopened[id]
  const { ok, reason = 'Orca could not open it' } = await orca.plugin.request('openLink', { sessionId: a.sessionId, id: a.approval.id, index }).catch(() => ({ ok: false, reason: undefined }))
  if (!ok) answers.unopened[id] = reason
  draw()
}

async function openFile(path: string, el: HTMLElement) {
  const sessionId = live.session?.sessionId
  if (!sessionId) return
  const ref = { sessionId, place: el.dataset.place ?? null, path, isStaged: el.dataset.staged !== undefined }
  const { ok, reason = 'Orca could not open it' } = await orca.plugin.request('openFile', ref).catch(() => ({ ok: false, reason: undefined }))
  if (!ok) toast(reason, undefined, 'bad')
}

// ---- Needs you ----

/** Each kind of thing that waits: its icon, and what its button does. */
function needOf(a: Attention, now: number): Need {
  const since = a.at === null ? '' : `${a.kind === 'question' ? 'asked ' : ''}${ago(now - a.at)}`
  const need = { id: a.id, title: a.title, detail: [a.detail, since].filter(Boolean).join(', ') }
  if (a.approval) {
    const { writing, drafts, sent, failed, unopened } = answers
    const approval = { request: a.approval, copies: a.copies, isOpen: isOpen(`rq-${a.id}`), isWriting: writing === a.id, draft: drafts[a.id] ?? '', sent: sent[a.id] ?? null, failed: failed[a.id] ?? null, unopened: unopened[a.id] ?? null }
    return { ...need, icon: 'user', tone: 'warn', button: '', run: () => {}, approval }
  }
  if (a.kind === 'checks') {
    const { url, pull } = a
    if (pull !== null) {
      const see = () => {
        seeing = { sessionId: a.sessionId, key: pull }
        if (live.session?.sessionId !== a.sessionId) pick(a.sessionId)
        seePull()
      }
      return { ...need, icon: 'x', tone: 'bad', button: 'See why', run: see }
    }
    return { ...need, icon: 'x', tone: 'bad', button: url ? 'Open run' : 'Show', run: () => (url ? void openPage(url) : (pick(a.sessionId), showSession())) }
  }
  const { topic } = a
  if (topic === null) return { ...need, icon: 'user', tone: 'warn', button: 'Answer', run: () => (pick(a.sessionId), showSession()) }
  const kept = [...(sessionUi.own[replyKey(a.sessionId, topic)]?.values() ?? [])].filter(o => o.kept !== null).length
  return {
    ...need,
    // After the count of those awaited, which leads the detail.
    detail: kept ? need.detail.replace(' · ', `, ${kept} not sent · `) : need.detail,
    icon: 'user',
    tone: 'warn',
    button: 'Answer',
    run: () => {
      answering = { sessionId: a.sessionId, topic }
      // The session's terminal comes in front and takes the keyboard: the reply field takes it back.
      void orca.plugin
        .request('session.pick', { sessionId: a.sessionId, isFocused: true })
        .then(() => focusOn(replyKey(a.sessionId, topic)))
        .catch(() => {})
      showSession()
      answerTopic()
    },
  }
}

/** Opens the field of the topic Needs you asked for, on its first question without an answer, once its session is the one shown. */
function answerTopic() {
  if (!answering || live.session?.sessionId !== answering.sessionId) return
  const { sessionId, topic } = answering
  answering = null
  sessionUi.pull = null
  const key = topicKey(sessionId, topic)
  folds['g-topics'] = true
  folds[key] = true
  drawNow()
  reveal(`[data-f="${CSS.escape(`x-${key}`)}"]`)
  const typed = replyKey(sessionId, topic)
  const t = topicOf(typed)
  if (!t || !takesAnswers(t)) return openReply(typed)
  const step = nextAsk(sessionUi, typed, t)
  if (step !== null) openAnswer(sessionUi, typed, step)
  drawNow()
  focusOn(typed)
}

// ---- Replies ----

/** The topic a reply is for, while its session is the one shown. */
const topicOf = (key: string) => {
  const v = live.session
  return v?.state?.topics.find(t => replyKey(v.sessionId, t.label) === key)
}

/** Puts the keyboard where the person goes on with a topic: the field open, else what sends the answers kept. */
function focusOn(key: string) {
  const { answering } = sessionUi
  const field = answering?.key === key ? byName(`an-${answerName(key, answering.step)}`) : byName(`rp-${key}`)
  const el = field ?? byName(`sa-${key}`)
  if (!el || el === document.activeElement) return
  el.focus({ preventScroll: true })
  if (el instanceof HTMLTextAreaElement) el.setSelectionRange(el.value.length, el.value.length)
}

function openQuestion(key: string, step: string) {
  openAnswer(sessionUi, key, step)
  drawNow()
  focusOn(key)
}

function closeQuestion(key: string, step: string) {
  dropAnswer(sessionUi, key, step)
  drawNow()
  byName(`ab-${answerName(key, step)}`)?.focus({ preventScroll: true })
}

/** Keeps the answer typed and goes to the next question; an only one is sent at once. */
function keepQuestion(key: string, step: string) {
  const t = topicOf(key)
  if (!t) return
  const isDirect = isOnlyAsk(sessionUi, key, t, step)
  if (!keepAnswer(sessionUi, key, step)) return closeQuestion(key, step)
  if (isDirect) return void sendAnswers(key)
  const next = nextAsk(sessionUi, key, t, step)
  if (next !== null) return openQuestion(key, next)
  drawNow()
  focusOn(key)
}

async function sendAnswers(key: string) {
  const t = topicOf(key)
  const sent = t ? startAnswers(sessionUi, key, t, Date.now()) : []
  if (!t || !sent.length) return
  draw()
  const isTaken = await ask({ type: 'reply', topic: t.label, answers: sent.map(({ text, ask }) => ({ ...ask!, text })) })
  for (const s of sent) s.isSending = false
  if (!isTaken) takeBack(sessionUi, key, sent, 'The session does not answer')
  draw()
}

function openReply(key: string) {
  sessionUi.replying = key
  sessionUi.answering = null
  drawNow()
  byName(`rp-${key}`)?.focus({ preventScroll: true })
}

function closeReply(key: string) {
  dropReply(sessionUi, key)
  drawNow()
  byName(`rb-${key}`)?.focus({ preventScroll: true })
}

async function sendReply(key: string) {
  const v = live.session
  if (!v || !key.startsWith(`${v.sessionId}:`)) return
  const topic = key.slice(v.sessionId.length + 1)
  const reply = startReply(sessionUi, key, Date.now(), v.state?.topics.find(t => t.label === topic)?.updatedAt ?? 0)
  if (!reply) return
  draw()
  const isTaken = await ask({ type: 'reply', topic, text: reply.text })
  reply.isSending = false
  if (!isTaken) takeBack(sessionUi, key, [reply], 'The session does not answer')
  // The field stays for what was typed meanwhile, or came back.
  if (sessionUi.replying === key && !sessionUi.drafts[key] && !sessionUi.failed[key]) closeReply(key)
  else draw()
}

/** A reply came back: its topic unfolds, and a word stays until the person acts, whatever tab they are on. */
function showRefused(v: SessionView, { topic = '', reason }: Pick<SessionRefusal, 'topic' | 'reason'>, text: string) {
  const found = v.state?.topics.find(t => t.label === topic)
  folds['g-topics'] = true
  folds[topicKey(v.sessionId, topic)] = true
  if (found?.state === 'done') folds['topics-done'] = true
  // A topic that is gone has no field to give the text back in.
  toast(`Reply to “${topic}” not sent. ${reason}${found ? '' : `\n${text}`}`, undefined, 'bad', true)
}

// ---- Events ----

const ctx: PanelContext = { live: () => live, todo: () => todo, now: () => Date.now(), draw, drawNow: () => drawNow(true), toast, act, choose: (...asked) => void choose(...asked), asked: () => sessionUi.asked[live.session?.sessionId ?? ''] ?? {}, float: openMenu, show: to => (to === 'session' ? showSession() : show(to)) }
const tasks: TabPart = createTasksPanel(ctx)
const asks = createAskPanel(ctx, subject => targetOf(subject, metrics, live.processes ?? [], by, live.session?.sessionId ?? null))

/** Folds or unfolds what a button holds. */
async function fold(button: HTMLElement) {
  if (isFolding) return
  const { x, tile: id, f = '' } = button.dataset
  const isUnfolding = button.getAttribute('aria-expanded') !== 'true'
  const flip = () => {
    if (x !== undefined) folds[x] = isUnfolding
    else tile = isUnfolding ? (id as Domain) : null
    drawNow(true)
  }
  isFolding = true
  await toggleFold(button, flip, () => (id ? $(`[data-body="${id}"]`) : byName(f)?.nextElementSibling))
  isFolding = false
  drawNow()
}

/** What a button of the shell or of its own tabs does, by its `data-a`. */
const ACTIONS: Record<string, (value: string, el: HTMLElement) => void> = {
  // The tab of the session leads back to it from a pull request.
  tab: v => isTab(v) && (v === 'session' && tab === v && sessionUi.pull !== null ? closePull() : show(v)),
  need: v => needs.find(n => n.id === v)?.run(),
  open: (_, el) => {
    if (el.dataset.read) opened.add(el.dataset.read)
    void openPage(el.dataset.url ?? '')
    draw()
  },
  session: v => {
    folds.picker = false
    pick(v)
    draw()
  },
  task: v => tasks.reveal(v),
  pin: v => void (isModel(v) && choose('pin', v, { type: 'pin', model: v })),
  unpin: () => void choose('pin', '', { type: 'auto' }),
  again: () => void ask({ type: 'askAgain' }, 'The classifier reads the last prompt again'),
  warm: v => void choose('warm', v, { type: 'keepWarm', isOn: v !== 'off', limit: v === 'off' ? null : v }),
  unfollow: v => void ask({ type: 'closePlace', path: v }, 'This session no longer follows it'),
  approve: v => void answerRequest(v, 'approve'),
  refuse: v => void answerRequest(v, 'refuse'),
  correct: openCorrection,
  sendCorrection: v => void answerRequest(v, 'correct'),
  link: (v, el) => void openLink(v, Number(el.dataset.link)),
  file: (v, el) => void openFile(v, el),
  pull: v => openPull(v),
  pullLog: (v, el) => openPull(v, el.dataset.job),
  pullBack: closePull,
  review: v => void askPull('pull.review', { key: v }),
  fullLog: (v, el) => void askPull('pull.openLog', { key: v, job: el.dataset.job }),
  pullFile: (v, el) => void askPull('pull.openFile', { key: v, path: el.dataset.path, line: Number(el.dataset.line) || null }),
  answer: (v, el) => openQuestion(v, el.dataset.step ?? ''),
  keep: (v, el) => keepQuestion(v, el.dataset.step ?? ''),
  sendAnswers: v => void sendAnswers(v),
  reply: openReply,
  send: v => void sendReply(v),
  ask: v => asks.open(v),
  by: v => {
    by = v === 'mem' ? 'mem' : 'cpu'
    held.clear()
    draw()
  },
  week: v => {
    const was = week
    week = v || null
    show('reads')
    $('#scroll')!.scrollTop = Math.min($('#scroll')!.scrollTop, $('#need')!.offsetHeight)
    byName(week ? 'wk-back' : `wk-${was}`)?.focus({ preventScroll: true })
  },
}

function onClick(e: Event) {
  const target = e.target as Element
  const button = target.closest<HTMLElement>('button')
  // A click elsewhere closes the menu of the sessions, at once when it does something else.
  if (isOpen('picker') && !target.closest('.sel')) {
    if (!button) return void fold(byName('x-picker')!)
    folds.picker = false
    draw()
  }
  if (!button) return
  if (button.dataset.x !== undefined || button.dataset.tile) return void fold(button)
  ACTIONS[button.dataset.a ?? '']?.(button.dataset.v ?? '', button)
}

function onKey(e: KeyboardEvent) {
  const target = e.target as HTMLElement
  const reply = target.dataset.reply
  if (reply !== undefined && !e.isComposing) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      return void sendReply(reply)
    }
    if (e.key === 'Escape') return closeReply(reply)
  }
  const { answer, step = '' } = target.dataset
  if (answer !== undefined && !e.isComposing) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      return keepQuestion(answer, step)
    }
    if (e.key === 'Escape') return closeQuestion(answer, step)
  }
  const corrected = target.dataset.correct
  if (corrected !== undefined && !e.isComposing) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      return void answerRequest(corrected, 'correct')
    }
    if (e.key === 'Escape') return closeCorrection(corrected)
  }
  if (target.role === 'tab' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    show(nextTab(tab, e.key === 'ArrowRight' ? 1 : -1))
    return byName(`tab-${tab}`)?.focus()
  }
  if (e.key === 'Escape' && isOpen('picker')) {
    void fold(byName('x-picker')!)
    byName('x-picker')?.focus()
  }
}

function onInput(e: Event) {
  const field = e.target as HTMLTextAreaElement
  if (field.dataset.correct !== undefined) {
    answers.drafts[field.dataset.correct] = field.value
    return draw()
  }
  if (field.dataset.answer !== undefined) {
    setDraft(sessionUi, field.dataset.answer, field.dataset.step ?? '', field.value)
    return draw()
  }
  if (field.dataset.reply === undefined) return
  sessionUi.drafts[field.dataset.reply] = field.value
  draw()
}

/** An empty reply, answer or correction closes when the person goes elsewhere; an answer kept before, then emptied, goes with it. */
function onLeave(e: Event) {
  const { correct } = (e.target as HTMLElement).dataset
  if (correct !== undefined && answers.writing === correct && !answers.drafts[correct]?.trim() && document.hasFocus()) {
    answers.writing = null
    return draw()
  }
  const to = (e as FocusEvent).relatedTarget
  const { answer, step = '' } = (e.target as HTMLElement).dataset
  if (answer !== undefined && sessionUi.answering?.key === answer && sessionUi.answering.step === step && !(e.target as HTMLTextAreaElement).value.trim() && !(to instanceof Element && to.closest('.rpl') === (e.target as Element).closest('.rpl')) && document.hasFocus()) {
    keepAnswer(sessionUi, answer, step)
    return draw()
  }
  const key = (e.target as HTMLElement).dataset.reply
  if (key === undefined || sessionUi.replying !== key || sessionUi.drafts[key]?.trim() || (to instanceof Element && to.closest('.rpl')) || !document.hasFocus()) return
  dropReply(sessionUi, key)
  draw()
}

const EVENTS = ['click', 'input', 'change', 'keydown', 'focusin', 'focusout', 'pointerdown', 'scroll'] as const

function onEvent(e: Event) {
  // Escape closes the menu before anything under it.
  if (e.type === 'keydown' && (e as KeyboardEvent).key === 'Escape' && isMenuOpen()) {
    e.preventDefault()
    return closeMenu(true)
  }
  // A menu is the open tab's: only the tasks and the machine have some.
  if (tab === 'machine' && isInMenu(e.target) && asks.onEvent(e)) return
  const isTheirs = tab === 'tasks' && (isInMenu(e.target) || (e.target instanceof Node && $('#tab')!.contains(e.target)))
  if (isTheirs && tasks.onEvent(e)) return
  if (e.type === 'click') onClick(e)
  else if (e.type === 'keydown') onKey(e as KeyboardEvent)
  else if (e.type === 'input') onInput(e)
  else if (e.type === 'focusout') onLeave(e)
}

// ---- What comes in ----

/** When the worker last said anything of the state (ms). It does with every reading of the machine, each two seconds. */
let heardAt = 0
let isReading = false
/** How long its silence lasts before it is asked: it was not up yet, or another took its place and does not know a panel is open. */
const SILENCE_MS = 10_000

/** Asks the worker for what it knows, unless it says it by itself. */
async function read(now = Date.now()) {
  if (isReading || now - heardAt < (isRead ? SILENCE_MS : 1000)) return
  isReading = true
  await Promise.all([orca.plugin.request('state').then(receive, () => {}), isTodoRead || orca.plugin.request('todoist').then(receiveTodo, () => {})]).finally(() => (isReading = false))
}

/** How many readings the session's small CPU curve covers. */
const CPU_READINGS = 30

function receive(next: Live) {
  live = next
  isRead = true
  heardAt = Date.now()
  settleAnswers(answers, live.attention)
  const v = live.session
  const refusal = v?.state?.refusal
  if (v?.sessionId !== shownId) {
    shownId = v?.sessionId ?? null
    sessionUi.cpu = []
    sessionUi.pull = null
  }
  if (!v?.pulls.some(p => p.key === sessionUi.pull)) sessionUi.pull = null
  if (v?.resources) sessionUi.cpu = [...sessionUi.cpu, v.resources.cpu].slice(-CPU_READINGS)
  if (v && refusal) {
    const text = refuseReply(sessionUi, v.sessionId, refusal, v.state?.topics ?? [], heard.get(v.sessionId))
    // The one a session is first seen with is old news: its text is back on the topic, no more.
    if (text !== null) {
      if (heard.has(v.sessionId)) showRefused(v, refusal, text)
    }
    // A refused answer says so on its request.
    else if (refusal.action !== 'approval' && refusal.at > (heard.get(v.sessionId) ?? refusal.at)) toast(refusal.reason, undefined, 'bad')
  }
  const typing = sessionUi.answering
  const closed = v ? settleReplies(sessionUi, v.sessionId, v.state?.topics ?? []) : []
  for (const topic of closed) showRefused(v!, { topic, reason: CLOSED }, '')
  // The question was taken away under the keyboard: it follows the text to the field of the topic.
  const isMoved = typing !== null && sessionUi.replying === typing.key && document.activeElement === byName(`an-${answerName(typing.key, typing.step)}`)
  if (v?.state) heard.set(v.sessionId, Math.max(heard.get(v.sessionId) ?? 0, refusal?.at ?? 0))
  if (v && sessionUi.asked[v.sessionId]) sessionUi.asked[v.sessionId] = stillAsked(sessionUi.asked[v.sessionId]!, v, Date.now())
  if (isMoved) {
    drawNow()
    focusOn(typing.key)
  }
  draw()
  answerTopic()
  seePull()
}

let isTodoRead = false
function receiveTodo(next: Todo) {
  todo = next
  isTodoRead = true
  draw()
}

/**
 * The theme's accent: its focus ring, else its primary. A theme that colours
 * neither, such as Orca's own, gets the blue Orca marks unread with.
 */
function setAccent() {
  const root = document.documentElement
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
  const isColoured = (color: string) => {
    if (!pen || !color) return false
    pen.clearRect(0, 0, 1, 1)
    pen.fillStyle = color
    pen.fillRect(0, 0, 1, 1)
    const [r = 0, g = 0, b = 0] = pen.getImageData(0, 0, 1, 1).data
    return Math.max(r, g, b) - Math.min(r, g, b) > 46
  }
  const read = (name: string) => getComputedStyle(root).getPropertyValue(name).trim()
  root.style.setProperty('--ac', [read('--orca-ring'), read('--orca-primary')].find(isColoured) ?? (root.classList.contains('dark') ? '#54a2ff' : '#2b7fff'))
}

function start() {
  document.body.innerHTML = FRAME
  const panel = $('#panel')!
  startFloat(panel)
  for (const type of ['pointerdown', 'pointerup', 'pointercancel']) window.addEventListener(type, onPress, true)
  // The pointer may come up elsewhere. Not in capture: the blur of a field is none of this.
  window.addEventListener('blur', onPress)
  for (const type of EVENTS) panel.addEventListener(type, onEvent, type === 'scroll')
  panel.addEventListener('pointermove', e => {
    const host = (e.target as Element).closest<HTMLElement>('[data-chart]')
    const curve = host && curves.get(host.dataset.chart!)
    if (host && curve) showPoint(host, curve, e.clientX)
  })
  setAccent()
  orca.on('theme', setAccent)

  orca.plugin.on('state', receive)
  orca.plugin.on('todoist', receiveTodo)
  orca.plugin.on('unsent', q => asks.giveBack(q.subject, q.question))
  orca.plugin.on('notice', n => toast(n.text, undefined, 'bad'))
  void read()

  // Orca says when the focused workspace or one of its agents changed: the worker reads them again.
  let syncing: ReturnType<typeof setTimeout> | undefined
  const sync = () => {
    clearTimeout(syncing)
    syncing = setTimeout(() => void orca.plugin.request('session.sync').catch(() => {}), 150)
  }
  orca.on('workspace.changed', sync)
  orca.on('agent.status.changed', sync)
  sync()

  // Durations and countdowns move with the clock.
  setInterval(() => (void read(), draw()), 1000)
  document.addEventListener('visibilitychange', () => (hideTip(), draw()))
}

// Geist, Orca's face, ships with the plugin: Orca does not load it in frames.
void new FontFace('Geist', `url(${asset('../assets/Geist-Variable.woff2')})`, { weight: '100 900' })
  .load()
  .then(f => document.fonts.add(f))
  .catch(() => {})

document.head.append(Object.assign(document.createElement('style'), { textContent: STYLE }))

/** Floating UI's vendored builds are classic scripts: each reads the globals of those before it. */
const SCRIPTS = ['floating-ui.core.umd.min.js', 'floating-ui.utils.dom.umd.min.js', 'floating-ui.dom.umd.min.js']
const load = (file: string) =>
  new Promise<void>((done, fail) => {
    const script = Object.assign(document.createElement('script'), { src: asset(`../vendor/${file}`), onload: () => done(), onerror: () => fail(new Error(`cannot load ${file}`)) })
    document.head.append(script)
  })

void (async () => {
  try {
    for (const file of SCRIPTS) await load(file)
    restore(await orca.storage.get('ui').catch(() => null))
    start()
  } catch (e) {
    document.body.textContent = `The panel could not start: ${String(e)}`
  }
})()
