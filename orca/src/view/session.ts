// The Session tab: the Claude Code session shown, from what it posts, what Orca
// says of its agent and what the worker reads of its places. A part with no
// data is left out. HTML text only.

import type { Asked } from '../asked'
import type { ContextCategory, FileChange, ModelName, PlaceFile, SessionAgent, SessionCache, SessionCompaction, SessionDecision, SessionHeld, SessionTopic, WorkSize } from '../api'
import { MODELS } from '../api'
import { capital, clock, compact, countdown, dayClock, esc, modelName, pastClock, plural, size, spent } from '../format'
import { icon } from '../icons'
import type { IconName } from '../icons'
import type { AgentState, Attention, Forge, ForgeStatus, JobState, Live, Place, PlaceChecks, PlacePr, SessionChoice, SessionView, Todo, Work, WorkItem } from '../model'
import { wholePath } from '../paths'
import { isAnswered, replyKey, untold } from '../replies'
import type { Replies, SentReply } from '../replies'
import { spark } from '../spark'
import { chevron, choice, count, dot, empty, fold, group, meter, opens, spinner, tag, tip, whenAsked } from '../ui'
import type { IsOpen } from '../ui'

export type SessionUi = Replies & {
  isOpen: IsOpen
  /** What the person asked of each session, by its id, and its state does not show yet. */
  asked: Record<string, Asked>
  /** The session's recent CPU readings, oldest first. */
  cpu: number[]
}

// ---- What the session does ----

const STATE: Record<AgentState, [label: string, color: string]> = {
  working: ['Working', 'var(--good)'],
  blocked: ['Needs you', 'var(--warn)'],
  waiting: ['Needs you', 'var(--warn)'],
  done: ['Idle', 'var(--mut)'],
}

export const needsPerson = (state: AgentState) => state === 'blocked' || state === 'waiting'

/** `doing` is more precise than the state's own word, and shows in its place; empty when nothing says more. */
export type Activity = { state: AgentState | 'ended'; doing: string; since: number | null }

/**
 * What the session does now. An agent that needs the person comes first; then
 * the session's own turn, which tells thinking from running a tool; past it
 * only Orca's word says the agent works.
 */
export const activityOf = (v: SessionView): Activity => {
  if (v.isEnded) return { state: 'ended', doing: '', since: null }
  const question = v.state?.question
  if (question) return { state: 'waiting', doing: 'Asks a question', since: question.at }
  if (needsPerson(v.agentState)) return { state: v.agentState, doing: '', since: v.stateStartedAt }
  const turn = v.state?.turn
  if (turn?.isRunning) return { state: 'working', doing: turn.tool?.replace(/^mcp__.*__/, '') ?? 'Thinking', since: turn.startedAt }
  return { state: v.agentState, doing: '', since: v.stateStartedAt }
}

/** The project, then the workspace; once when both have the same name. */
const namesOf = ({ project, workspace }: SessionChoice) => (project === null || project === workspace ? `<span class="pj">${esc(workspace)}</span>` : `<span class="pj">${esc(project)}</span> · ${esc(workspace)}`)

/** The background tasks on one line, cut when they are too many for it; the tooltip has them all. */
const tasksLine = (names: readonly string[]) => `<small class="bg" ${tip(`Still ${names.length === 1 ? 'runs' : 'run'} in the background: ${names.join(', ')}`)}>${icon('terminal', 12)}<span class="el">${esc(names.join(', '))}</span></small>`

/** What waits for the person in words, by kind and in the order of Needs you. */
const WAITS: [kind: Attention['kind'], one: string, many: string][] = [
  ['question', 'question', 'questions'],
  ['approval', 'approval', 'approvals'],
  ['checks', 'failed check', 'failed checks'],
  ['topic', 'topic awaiting you', 'topics awaiting you'],
]

const waitsLine = (waits: readonly Attention[]) => {
  const parts = WAITS.flatMap(([kind, one, many]) => {
    const n = waits.filter(w => w.kind === kind).length
    return n ? [`<span${kind === 'checks' ? ' class="bad"' : ''}>${n} ${n === 1 ? one : many}</span>`] : []
  })
  return parts.length ? `<span class="wl">${parts.join(' · ')}</span>` : ''
}

/**
 * Idle comes last: a session whose agent has ended its turn needs the person
 * while something waits there. One that asks a question does too, even before
 * Orca says that its agent stopped.
 */
const shownState = <S extends Activity['state']>(state: S, waits: readonly Attention[]) =>
  (state === 'done' && waits.length) || (state === 'working' && waits.some(w => w.kind === 'question')) ? 'waiting' : state

const agentRow = (c: SessionChoice, a: Activity, waits: readonly Attention[], now: number, end: string) => {
  const state = shownState(a.state, waits)
  const [label, color] = state === 'ended' ? ['Ended', 'var(--mut)'] : STATE[state]
  return {
    style: `style="--c:${color}"`,
    html:
      `${state === 'working' ? spinner() : dot(color)}<span><b class="el">${esc(c.title)}</b><small class="el">${namesOf(c)}</small>${a.state === 'done' && c.background.length ? tasksLine(c.background) : ''}</span>` +
      `<span class="r"><em class="el">${esc(a.doing || label)}</em>${a.since === null ? '' : spent(now - a.since)}</span>${end}${waitsLine(waits)}`,
  }
}

const ORDER: Record<AgentState, number> = { blocked: 0, waiting: 0, working: 1, done: 2 }

/** The session shown, and the menu of the others: those that need the person, those that work, the idle ones. */
function picker(v: SessionView, { sessions, attention }: Live, isOpen: boolean, now: number) {
  const waitsIn = (s: SessionChoice) => attention.filter(a => a.sessionId === s.sessionId || a.sharedWith?.includes(s.sessionId))
  const others = sessions
    .filter(s => s.sessionId !== v.sessionId)
    .map(s => ({ s, waits: waitsIn(s) }))
    .sort((a, b) => ORDER[shownState(a.s.agentState, a.waits)] - ORDER[shownState(b.s.agentState, b.waits)] || Number(b.waits.length > 0) - Number(a.waits.length > 0))
  const mine = agentRow(v, activityOf(v), waitsIn(v), now, others.length ? chevron : '')
  if (!others.length) return `<div class="sel"><div class="selc"><div class="ag" ${mine.style}>${mine.html}</div></div></div>`
  const option = ({ s, waits }: (typeof others)[number]) => {
    const row = agentRow(s, { state: s.agentState, doing: '', since: s.stateStartedAt }, waits, now, '<span></span>')
    return `<button class="ag" role="option" aria-selected="false" ${row.style} data-a="session" data-v="${esc(s.sessionId)}" data-f="ag-${esc(s.sessionId)}">${row.html}</button>`
  }
  return (
    `<div class="sel"><div class="selc${isOpen ? ' o' : ''}">` +
    fold(isOpen, 'picker', mine.html, `<div role="listbox" aria-label="Other sessions">${others.map(option).join('')}</div>`, 'ag', `aria-haspopup="listbox" ${mine.style}`) +
    '</div></div>'
  )
}

// ---- Its work ----

const WORK: Record<WorkItem['state'], [html: string, label: string]> = {
  done: [`<span style="color:var(--good);display:flex">${icon('check', 13, 2.2)}</span>`, 'Done'],
  progress: [spinner('var(--s1)'), 'In progress'],
  todo: [`<span class="mu" style="display:flex">${icon('circle', 13)}</span>`, 'To do'],
}
const shortRepo = (repo: string) => repo.split('/').at(-1) ?? repo

const work = (w: Work, isOpen: boolean) => {
  if (!w.children.length) return `<button class="wo" ${opens(w.url)} data-f="work">${icon('circle-dot', 15)}<span><b class="el">${esc(w.title)}</b><small>Issue #${w.number}</small></span>${icon('external-link', 13)}</button>`
  const done = w.children.filter(c => c.state === 'done').length
  const child = (c: WorkItem) => {
    const [mark, label] = WORK[c.state]
    return `<button class="op" ${opens(c.url)} data-f="sub-${esc(c.repo)}-${c.number}">${mark}<span class="el">${esc(c.title)}<small>${esc(shortRepo(c.repo))} #${c.number}</small></span><span class="e">${label}</span></button>`
  }
  const inner = `${icon('layers', 15)}<span><b class="el">${esc(w.title)}</b><small>Epic #${w.number} · ${done} of ${w.children.length} done</small></span>${chevron}`
  return fold(isOpen, 'epic', inner, `<div class="det eps">${w.children.map(child).join('')}</div>`, 'wo')
}

/** The tasks sent to this session that are still to do. */
const sentTasks = (v: SessionView, live: Live, todo: Todo) => {
  const ids = new Set(live.sent.filter(s => s.sessionId === v.sessionId || (s.terminalId !== null && s.terminalId === v.terminalId)).map(s => s.taskId))
  return (todo.tasks ?? [])
    .filter(t => ids.has(t.id))
    .map(t => `<button class="wo" data-a="task" data-v="${esc(t.id)}" data-f="sent-${esc(t.id)}">${icon('list-checks', 15)}<span><b class="el">${esc(t.content)}</b><small>Task you sent</small></span>${icon('chevron-right', 14)}</button>`)
    .join('')
}

// ---- Its model ----

/**
 * What the session runs on: what auto-model applied, else what the engine says.
 * Auto-model names a family (`opus`): the full name shows when the engine's is
 * of that family.
 */
export const modelOf = (v: SessionView) => {
  const applied = v.state?.autoModel?.applied
  const read = v.state?.model ?? null
  return { model: applied && !read?.includes(applied.model) ? applied.model : read, effort: applied?.effort ?? v.state?.effort ?? null }
}

const SIZE: Record<WorkSize, number> = { small: 1, medium: 2, large: 3 }
const sizeOf = (s: WorkSize) => `<span><span class="pips">${[1, 2, 3].map(n => `<i${n <= SIZE[s] ? ' class="on"' : ''}></i>`).join('')}</span>${capital(s)}</span>`

const pinned = () => tag(`${icon('pin', 11)}pinned`, 'var(--warn)')
const heldText = (wanted: ModelName, kept: string, reason: string) => `Wanted ${modelName(wanted)}, kept ${modelName(kept)}: ${reason}`
const heldTag = (text = '') => `<span class="t" style="--c:var(--warn)"${text && ` ${tip(text)}`}>${icon('lock', 11)}held</span>`

// The context against the most a switch allows, on a scale that leaves room past the larger of the two.
function heldBox(held: SessionHeld, kept: string) {
  const scale = Math.max(held.tokens, held.limit) * 1.15 || 1
  const at = (n: number) => `${((n / scale) * 100).toFixed(1)}%`
  return (
    `<div class="held"><b>${icon('lock', 13)}Wanted ${modelName(held.wanted)}, kept ${esc(modelName(kept))}</b><div class="thr"><i style="width:${at(held.tokens)}"></i><u style="left:${at(held.limit)}"></u></div>` +
    `<div class="kv"><span>A switch is allowed up to ${compact(held.limit)}</span><span>${compact(held.tokens)} in context</span></div></div>`
  )
}

/** How many past decisions show, the latest. */
const PICKS_SHOWN = 6

const past = (d: SessionDecision, isOpen: IsOpen, key: string, now: number) => {
  const isHeld = d.heldReason !== null && d.source === 'auto'
  const mark = isHeld ? heldTag() : d.source === 'pin' ? pinned() : '<span></span>'
  const note = isHeld ? heldText(d.wanted, d.kept, d.heldReason ?? '') : d.wanted !== d.kept ? `The classifier wanted ${modelName(d.wanted)}` : ''
  return fold(
    isOpen(`${key}${d.at}`),
    `${key}${d.at}`,
    `<time>${pastClock(d.at, now)}</time><span class="el">${modelName(d.kept)} · ${d.effort}</span>${mark}${chevron}`,
    `<div class="pd">${[d.modelReason, note && `${note}.`, d.effortReason].filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')}<div class="kv">Work size${sizeOf(d.size)}</div></div>`,
    'pick',
  )
}

function model(v: SessionView, ui: SessionUi, now: number) {
  const { model: runs, effort } = modelOf(v)
  const auto = v.state?.autoModel ?? null
  if (!runs && !auto) return ''
  const name = `<b>${esc(runs ? modelName(runs) : 'Model unknown')}</b>${effort ? tag(esc(effort)) : ''}`
  if (!auto) return `<div class="md">${name}</div>`
  // A pin is the person's choice, not a model held.
  const held = auto.pin || !runs ? null : auto.held
  const key = `${v.sessionId}:model`
  const isOpen = ui.isOpen(key)
  const source = auto.pin
    ? pinned()
    : auto.applied?.source === 'once'
      ? tag('once')
      : tag('auto', 'var(--ac)') + (held && runs ? heldTag(heldText(held.wanted, runs, held.reason)) : '')
  const head = auto.isPicking ? `<b class="mu">${auto.pin ? 'Choosing the effort…' : 'Choosing a model…'}</b>` : `${name}${source}`
  const pick = auto.pick
  const why = auto.pin
    ? `You pinned ${modelName(auto.pin)}.${pick ? ` Left alone, the classifier picks ${modelName(pick.model)}: ${pick.reason}` : ''}`
    : auto.applied?.source === 'once'
      ? 'You named this model in the prompt, for this turn only.'
      : (pick?.reason ?? '')
  const history = auto.history.slice(-PICKS_SHOWN).reverse()
  const asked = ui.asked[v.sessionId]?.pin
  const pin = asked?.value ?? auto.pin ?? ''
  const off = v.isEnded ? ' disabled' : ''
  const box =
    `<div class="box">${why ? `<p>${esc(why)}</p>` : ''}${held && runs ? heldBox(held, runs) : ''}` +
    (effort ? `<div class="kv">Effort<b>${esc(effort)}</b></div>` : '') +
    (pick?.effortReason ? `<p class="mu">${esc(pick.effortReason)}</p>` : '') +
    (pick?.size ? `<div class="kv">Work size judged${sizeOf(pick.size)}</div>` : '') +
    (history.length ? `<h4>Last picks</h4><div${history.some(d => pastClock(d.at, now) !== clock(d.at)) ? ' class="days"' : ''}>${history.map(d => past(d, ui.isOpen, `${v.sessionId}:pick:`, now)).join('')}</div>` : '') +
    `<h4>Pin a model</h4>${choice(MODELS.map(m => [m, modelName(m)]), pin, 'pin', 'Pin a model', v.isEnded)}` +
    (asked ? `<p class="wai" role="status">${spinner()}${pin ? modelName(pin) : 'Back to auto'} ${whenAsked(v.state)}</p>` : '') +
    `<div class="acts2">${pin ? `<button class="b" data-a="unpin" data-f="unpin"${off}>Back to auto</button>` : ''}<button class="b" data-a="again" data-f="again"${off}>${icon('repeat', 13)}Ask the classifier again</button></div></div>`
  return fold(isOpen, key, `${head}${chevron}`, box, 'md')
}

// ---- Its context ----

const CATEGORY_COLOR: Record<string, string> = { messages: 'var(--s1)', skills: 'var(--s2)', system_tools: 'var(--s3)', memory_files: 'var(--s4)', mcp_tools: 'var(--s5)', system_prompt: 'var(--mut)' }

export type ContextRow = { name: string; tokens: number; share: number; color: string }

// The engine may send no id: the name is then all that tells the row apart.
const isMessages = (c: ContextCategory) => (c.id === undefined ? c.name === 'Messages' : c.id === 'messages')

/**
 * What fills the window, the largest first, each with its share of it; what counts outside the window is left out.
 * The breakdown is made of estimates read between turns, so the messages, where the growth happens, are
 * the measured `tokens` less the other rows.
 */
export const contextRows = (categories: readonly ContextCategory[], window: number, tokens: number | null): ContextRow[] => {
  let used = categories.filter(c => c.kind === 'used' && c.tokens > 0)
  const isMeasured = tokens !== null && categories.length > 0
  if (isMeasured) {
    const others = used.filter(c => !isMessages(c))
    const rest = Math.max(0, tokens - others.reduce((sum, c) => sum + c.tokens, 0))
    const messages: ContextCategory = categories.find(isMessages) ?? { id: 'messages', name: 'Messages', tokens: 0, kind: 'used' }
    used = [...others, { ...messages, kind: 'used', tokens: rest }]
  }
  return used
    .sort((a, b) => b.tokens - a.tokens)
    .map(c => ({ name: c.name, tokens: c.tokens, share: (c.tokens / window) * 100, color: CATEGORY_COLOR[c.id ?? ''] ?? 'color-mix(in srgb, var(--mut) 60%, var(--bg))' }))
}

const ASKER: Record<Exclude<SessionCompaction['by'], 'mod'>, [name: string, said: string]> = {
  agent: ['The agent', 'by the agent'],
  person: ['You', 'by you'],
  engine: ['Claude Code', 'by Claude Code'],
  unknown: ['<span class="mu">Unknown</span>', 'asker unknown'],
}
const UNKNOWN = '<span class="mu">unknown</span>'

/** From one value to the other, each in words or unknown. */
const change = (before: string | null, after: string | null) => {
  const [from, to] = [before, after].map(v => (v === null ? UNKNOWN : `<b>${esc(v)}</b>`))
  return `<span class="szs">${from}<span class="mu">→</span>${to}</span>`
}
const orUnknown = <T>(value: T | null, text: (value: T) => string) => (value === null ? null : text(value))
/** Where a size stands on the window's scale; one made on a larger window stops at its end. */
const along = (tokens: number, window: number) => `${Math.min(100, (tokens / window) * 100).toFixed(1)}%`

/** What closed says of the last compaction: `Compacted 14:32 by the agent, from 412k`. */
const compactedText = (c: SessionCompaction, now: number) =>
  `Compacted ${pastClock(c.at, now)}${c.by === 'unknown' ? ', ' : ' '}${c.by === 'mod' ? `by ${c.mod ?? 'a mod'}` : ASKER[c.by][1]}, ${c.tokensBefore === null ? 'size unknown' : `from ${compact(c.tokensBefore)}`}`

/** A note too long to show whole at once. */
const isLong = (note: string) => note.length > 320 || note.split('\n').length > 6

function noteOf(c: SessionCompaction, key: string, isOpen: IsOpen) {
  if (!c.note.trim()) return '<p class="mu">No note</p>'
  if (!isLong(c.note)) return `<p class="nt">${esc(c.note)}</p>`
  const isWhole = isOpen(key)
  return `<div><p class="nt${isWhole ? '' : ' cut'}">${esc(c.note)}</p>${fold(isWhole, key, isWhole ? 'Show less' : 'Show the whole note', '', 'mre')}</div>`
}

function compaction(c: SessionCompaction, v: SessionView, isOpen: IsOpen, window: number | null, now: number) {
  const key = `${v.sessionId}:compaction:${c.at}`
  const isSame = c.modelBefore !== null && c.modelBefore === c.modelAfter
  const models = isSame ? `<span><b>${esc(modelName(c.modelBefore!))}</b>, unchanged</span>` : change(orUnknown(c.modelBefore, modelName), orUnknown(c.modelAfter, modelName))
  const files = c.files.map(path => fileRow(path, v.isEnded ? '' : `data-a="file" data-v="${esc(path)}" data-f="${esc(`cf-${c.at}-${path}`)}"`, v.copies?.includes(path) ? `${path}. Opens a copy` : path, `${path}. ${v.copies?.includes(path) ? 'Open a copy' : 'Open'}`))
  const bars = window === null ? '' : [c.tokensBefore === null ? '' : `<i style="width:${along(c.tokensBefore, window)}"></i>`, c.tokensAfter === null ? '' : `<u style="width:${along(c.tokensAfter, window)}"></u>`].join('')
  return fold(
    isOpen(key),
    key,
    `<time>${pastClock(c.at, now)}</time><span class="el">${c.by === 'mod' ? esc(c.mod ?? 'A mod') : ASKER[c.by][0]}</span>${change(orUnknown(c.tokensBefore, compact), orUnknown(c.tokensAfter, compact))}${chevron}${bars && `<span class="cbr">${bars}</span>`}`,
    `<div class="pd cpd"><div class="kv">Model${models}</div>${c.asked ? `<p class="mu">${esc(`Asked for ${modelName(c.asked.model)}: ${c.asked.reason.replace(/\.$/, '')}.`)}</p>` : ''}` +
      `<h4>Told to keep</h4>${noteOf(c, `${key}:note`, isOpen)}` +
      (c.next ? `<h4>Left to do</h4><p class="nt">${esc(c.next)}</p>` : '') +
      (files.length ? `<h4>Files written in that turn</h4><div>${listed(files, `${key}:files`, isOpen)}</div>` : '') +
      '</div>',
    'pick cpn',
  )
}

function context(v: SessionView, ui: SessionUi, now: number) {
  const c = v.state?.context
  const compactions = [...(v.state?.compactions ?? [])].reverse()
  const last = compactions[0]
  // From a compaction to the next response the size is unknown: the history stays.
  if (!c || (c.percent === null && !last)) return ''
  // The breakdown read before a compaction is no longer what fills the window.
  const rows = c.window && c.percent !== null ? contextRows(c.categories, c.window, c.tokens) : []
  const percent = c.percent === null ? null : Math.round(c.percent)
  const stack = rows.length ? rows.map(r => `<i style="--c:${r.color};width:${r.share.toFixed(2)}%" ${tip(`${r.name}: ${compact(r.tokens)} tokens`)}></i>`).join('') : `<i style="--c:var(--s1);width:${c.percent ?? 0}%"></i>`
  const of = c.tokens !== null && c.window !== null ? `${compact(c.tokens)} of ${compact(c.window)}` : ''
  const figure = percent === null ? `<span class="v mu">${v.isEnded ? 'Size unknown' : 'Size known at the next response'}</span>` : `<span class="v">${of}<b>${percent}%</b></span>`
  const bar = `<span class="stk">${percent === null ? '' : stack}</span>`
  const mark = last && last.tokensBefore !== null && c.window ? `<u style="left:${along(last.tokensBefore, c.window)}"></u>` : ''
  const inner =
    `<span class="cxh"><b>Context</b>${figure}${rows.length || last ? chevron : ''}</span>` +
    (last ? `<span class="stw">${bar}${mark}</span><span class="cap">${esc(compactedText(last, now))}</span>` : bar)
  if (!rows.length && !last) return `<div class="cx">${inner}</div>`
  const free = c.tokens === null || c.window === null ? null : Math.max(0, c.window - c.tokens)
  const line = (color: string, name: string, tokens: number, share: number, cls = '') => `<i style="--c:${color}"></i><span class="el ${cls}">${esc(name)}</span><b>${compact(tokens)}</b><span>${share.toFixed(1)}%</span>`
  const legend = rows.map(r => line(r.color, r.name, r.tokens, r.share)).join('') + (free === null || !c.window ? '' : line('var(--fill)', 'Free', free, (free / c.window) * 100, 'mu'))
  const history = last
    ? `<h4>Compactions</h4><div${compactions.some(d => pastClock(d.at, now) !== clock(d.at)) ? ' class="days"' : ''}>${listed(compactions.map(d => compaction(d, v, ui.isOpen, c.window, now)), `${v.sessionId}:compactions`, ui.isOpen)}</div>${rows.length ? '<h4>What fills it now</h4>' : ''}`
    : ''
  const key = `${v.sessionId}:context`
  const label = `Context ${percent === null ? 'size unknown' : `${percent} percent`}, ${last ? compactedText(last, now) : 'what fills it'}`
  return fold(ui.isOpen(key), key, inner, `<div class="box">${history}${rows.length ? `<div class="lg">${legend}</div>` : ''}</div>`, 'cx', `aria-label="${esc(label)}"`)
}

// ---- Its places ----

const PR: Record<PlacePr['state'] | 'draft', [label: string, color: string, ic: IconName]> = {
  draft: ['Draft', 'var(--mut)', 'git-pull-request-draft'],
  open: ['Open', 'var(--good)', 'git-pull-request'],
  merged: ['Merged', 'var(--s3)', 'git-merge'],
  closed: ['Closed', 'var(--bad)', 'git-pull-request'],
}
const prOf = (pr: PlacePr) => PR[pr.isDraft && pr.state === 'open' ? 'draft' : pr.state]

const CHECKS: Record<PlaceChecks['state'], [label: string, color: string]> = { running: ['Running', 'var(--s1)'], passed: ['Passed', 'var(--good)'], failed: ['Failed', 'var(--bad)'], pending: ['Waiting', 'var(--mut)'] }

const JOB: Record<JobState, [html: string, color: string, label: string]> = {
  passed: [`<span style="color:var(--good)">${icon('check', 13, 2.2)}</span>`, 'var(--good)', 'Passed'],
  running: [spinner('var(--s1)'), 'var(--s1)', 'Running'],
  failed: [`<span style="color:var(--bad)">${icon('x', 13, 2.2)}</span>`, 'var(--bad)', 'Failed'],
  pending: [`<span class="mu">${icon('circle', 13)}</span>`, 'var(--fill)', 'Waiting'],
  skipped: [`<span class="mu">${icon('ban', 13)}</span>`, 'var(--fill)', 'Skipped'],
}

/** What a part of the forge says in place of its value, and how to get it back. */
const UNREAD: Record<Forge, Record<ForgeStatus, string>> = (() => {
  const any = { ok: 'None for this branch', elsewhere: 'Not on GitHub or Azure DevOps', unresolved: 'SSH host not resolved', reading: 'Reading' }
  return {
    github: { ...any, missing: 'GitHub CLI missing, install gh', signed_out: 'Signed out, run gh auth login', not_found: 'Repository not found', rate_limited: 'GitHub limits the reading for now', unreachable: 'GitHub does not answer' },
    azure: { ...any, missing: 'Azure CLI missing, install az', signed_out: 'Signed out, run az login', not_found: 'Not found with this az account', rate_limited: 'Azure DevOps limits the reading for now', unreachable: 'Azure DevOps does not answer' },
  }
})()

/** Why a place has no pull request; of a remote elsewhere or not resolved, the tooltip gives which it is. */
const unread = (p: Place) => {
  const text = UNREAD[p.forge ?? 'github'][p.status ?? 'ok']
  return `<span class="el" ${tip((p.status === 'elsewhere' || p.status === 'unresolved') && p.remote ? p.remote : text)}>${text}</span>`
}

const lasted = (startedAt: number | null, finishedAt: number | null, now: number) => (startedAt === null ? '' : spent((finishedAt ?? now) - startedAt))
const passed = (c: PlaceChecks) => c.jobs.filter(j => j.state === 'passed').length
const total = (c: PlaceChecks) => c.jobs.length + c.moreJobs
/** The job worth naming: the first that failed, else the first that runs. */
const telling = (c: PlaceChecks) => c.jobs.find(j => j.state === 'failed') ?? c.jobs.find(j => j.state === 'running')

const pullRequest = (p: Place) => {
  if (!p.pr) return `<div class="row">${icon('git-pull-request', 14)}<span>Pull request</span><span class="v mu">${unread(p)}</span></div>`
  const [label, color, ic] = prOf(p.pr)
  return (
    `<button class="row" ${opens(p.pr.url)} data-f="pr-${esc(p.path)}" aria-label="Open pull request #${p.pr.number}, ${label}">${icon(ic, 14)}<span>Pull request</span>` +
    `<span class="v"><b>#${p.pr.number}</b>${tag(label, color)}${p.pr.hasMoved ? `<span class="mu el" ${tip(`The branch has other commits since pull request #${p.pr.number}`)}>moved on</span>` : `<span class="mu el">into ${esc(p.pr.base)}</span>`}<span class="mu">${icon('external-link', 13)}</span></span></button>`
  )
}

const checksTag = (c: PlaceChecks) => {
  const [label, color] = CHECKS[c.state]
  return tag(c.state === 'running' ? `${spinner()}${passed(c)} of ${total(c)}` : label, color)
}

const checks = (p: Place, c: PlaceChecks, isOpen: IsOpen, key: string, now: number) => {
  const failed = c.state === 'failed' ? telling(c)?.name : undefined
  const job = (j: PlaceChecks['jobs'][number]) => {
    const time = lasted(j.startedAt, j.finishedAt, now)
    return `<li>${JOB[j.state][0]}${esc(j.name)}<span>${j.state === 'pending' || j.state === 'skipped' ? JOB[j.state][2] : time || JOB[j.state][2]}</span></li>`
  }
  return fold(
    isOpen(`${key}:checks`),
    `${key}:checks`,
    `${icon('list-checks', 14)}<span>Checks</span><span class="v">${checksTag(c)}<span class="mu el">${esc(failed ?? lasted(c.startedAt, c.finishedAt, now))}</span>${chevron}</span>`,
    `<div class="det"><ul class="st">${c.jobs.map(job).join('')}</ul>${c.moreJobs ? `<p class="mu">${plural(c.moreJobs, 'more job')}</p>` : ''}${c.url ? `<button class="b" ${opens(c.url)} data-f="run-${esc(p.path)}">${icon('external-link', 13)}Open the run</button>` : ''}</div>`,
  )
}

const CHANGES = [['+', 'var(--good)', 'staged'], ['~', 'var(--warn)', 'modified'], ['?', 'var(--mut)', 'untracked']] as const

const changesOf = (p: Place) =>
  p.staged === null ? `<span class="mu" ${tip('Git did not say what changed here')}>Changes unknown</span>` : CHANGES.map(([sign, color, kind]) => (p[kind] ? `<span style="color:${color}" ${tip(`${plural(p[kind], 'file')} ${kind}`)}>${sign}${p[kind]}</span>` : '')).join('')
const whereOf = (p: Place) => (p.branch ? `${icon('git-branch', 13)}<span class="el" ${tip(p.branch)}>${esc(p.branch)}</span>` : `<span class="el" ${tip(p.path)}>${esc(p.path)}</span>`)
const forgeRows = (p: Place, isOpen: IsOpen, now: number) => `${p.status === null ? '' : pullRequest(p)}${p.checks ? checks(p, p.checks, isOpen, `place:${p.path}`, now) : ''}`

// ---- The files of a place ----

/** The letter and color of each change, as VS Code marks them. */
const LETTER: Record<FileChange, [letter: string, color: string]> = {
  added: ['A', 'var(--good)'], modified: ['M', 'var(--warn)'], deleted: ['D', 'var(--bad)'], renamed: ['R', ''], untracked: ['U', 'var(--good)'], written: ['', ''],
}
/** The files a list shows before "N more". */
const MANY = 10

/** A file's line: its name, then its folder. `press` is the attributes of its button, empty when it opens nothing. */
function fileRow(path: string, press: string, hint: string, label: string, color = '', end = '', cls = '') {
  // A path ending with `/` is a folder.
  const isFolder = path.endsWith('/')
  const cut = isFolder ? path.slice(0, -1) : path
  const slash = Math.max(cut.lastIndexOf('/'), cut.lastIndexOf('\\'))
  const inner = `${icon(isFolder ? 'folder' : 'file-text', 13)}<span class="fn"${color ? ` style="color:${color}"` : ''}>${esc(path.slice(slash + 1))}</span><span class="el mu">${esc(path.slice(0, Math.max(slash, 0)))}</span>${end}`
  return press ? `<button class="fl${cls}" ${press} aria-label="${esc(label)}" ${tip(hint)}>${inner}</button>` : `<div class="fl${cls}" ${tip(hint)}>${inner}</div>`
}

/** The first rows, the others behind "N more", and how many the session did not name. */
function listed(rows: string[], key: string, isOpen: IsOpen, unnamed = 0) {
  const rest = rows.length > MANY + 2 ? rows.slice(MANY) : []
  const more = rest.length ? fold(isOpen(key), key, isOpen(key) ? 'Show fewer' : `${rest.length} more`, `<div>${rest.join('')}</div>`, 'fl mu') : ''
  return (rest.length ? rows.slice(0, MANY) : rows).join('') + more + (unnamed > 0 ? `<div class="fl mu">${unnamed} more not listed</div>` : '')
}

/** As VS Code's source control draws them: what is staged apart from the other changes. */
function filesOf(p: Place, v: SessionView, isOpen: IsOpen) {
  const files = p.files ?? []
  const row = (f: PlaceFile) => {
    const [letter, color] = LETTER[f.change]
    const press = v.isEnded || f.path.endsWith('/') ? '' : `data-a="file" data-v="${esc(f.path)}" data-place="${esc(p.path)}"${f.isStaged ? ' data-staged' : ''} data-f="${esc(`fl-${p.path}-${f.isStaged}-${f.path}`)}"`
    const end = letter ? `<b class="lt"${color ? ` style="color:${color}"` : ''}>${letter}</b>` : ''
    const isCopied = f.change !== 'deleted' && v.copies?.includes(wholePath(p.path, f.path))
    return fileRow(f.path, press, `${capital(f.change)}${isCopied ? '. Opens a copy' : ''}`, `${f.path}, ${f.isStaged ? 'staged, ' : ''}${f.change}. ${isCopied ? 'Open a copy' : 'Open'}`, color, end, f.change === 'deleted' ? ' gone' : '')
  }
  if (files.every(f => f.change === 'written') && files.length) return `<div class="fls">${listed(files.map(row), `files:${p.path}`, isOpen)}</div>`
  const groupOf = (name: string, key: string, list: PlaceFile[], total: number) => {
    if (!total) return ''
    const open = isOpen(key, true)
    return fold(open, key, `${icon(open ? 'chevron-down' : 'chevron-right', 13)}<span>${name}</span>${count(total)}`, `<div>${listed(list.map(row), `${key}:more`, isOpen, total - list.length)}</div>`, 'fgh')
  }
  return (
    '<div class="fls">' +
    groupOf('Staged Changes', `staged:${p.path}`, files.filter(f => f.isStaged), p.staged ?? 0) +
    groupOf('Changes', `changes-group:${p.path}`, files.filter(f => !f.isStaged), (p.modified ?? 0) + (p.untracked ?? 0)) +
    '</div>'
  )
}

/** What a place's changes sum up to: counts in git, the files written outside it. */
const summaryOf = (p: Place) => (p.files?.[0]?.change === 'written' ? `<span class="gc mu">${p.files.length} written</span>` : `<span class="gc">${changesOf(p)}</span>`)

/** The main place's changes, on a row that unfolds to the files. */
function changesRow(p: Place, v: SessionView, isOpen: IsOpen) {
  const name = `${icon('file-text', 14)}<span>Changes</span>`
  if (!p.files?.length) return `<div class="row">${name}<span class="v mu">${p.staged === null ? 'Git did not say' : 'None'}</span></div>`
  const key = `changes:${p.path}`
  return fold(isOpen(key), key, `${name}<span class="v">${summaryOf(p)}${chevron}</span>`, filesOf(p, v, isOpen))
}

/** Every temporary folder in one line: the files written there. */
function temporaries(v: SessionView, isOpen: IsOpen) {
  const t = v.state?.temporary
  if (!t || (!t.files.length && !t.folders.length)) return ''
  const rows = t.files.map(path => {
    const isCopied = v.copies?.includes(path)
    return fileRow(path, v.isEnded ? '' : `data-a="file" data-v="${esc(path)}" data-f="${esc(`tmp-${path}`)}"`, v.isEnded || !isCopied ? path : `${path}. Opens a copy`, `${path}, temporary. ${isCopied ? 'Open a copy' : 'Open as text'}`)
  })
  const unnamed = t.folders.map(dir => `<div class="fl mu" ${tip(dir)}>${icon('folder', 13)}<span class="el">Other files in ${esc(dir)}</span></div>`)
  const body = `<div class="more"><div class="fls">${listed(rows, 'temporary:more', isOpen)}${unnamed.join('')}</div></div>`
  return fold(isOpen('temporary'), 'temporary', `Temporary files${t.files.length ? count(t.files.length) : ''}${chevron}`, body, 'fin')
}

/** The session's main place, whole. */
function place(p: Place, v: SessionView, isOpen: IsOpen, now: number) {
  // A session too old to name the files leaves the counts beside the name.
  const counts = p.files ? '' : `<span class="gc">${changesOf(p)}</span>`
  return (
    `<div class="pl" data-f="pl-${esc(p.path)}"><div class="plh">${icon('folder', 14)}<b class="el">${esc(p.name)}</b>${p.isCurrent ? tag('current', 'var(--ac)') : ''}${counts}</div><div class="plb">${whereOf(p)}</div>` +
    `${p.files ? changesRow(p, v, isOpen) : ''}${forgeRows(p, isOpen, now)}</div>`
  )
}

/** Another place: two lines that unfold to its files, its rows, and to leaving it. */
function otherPlace(p: Place, v: SessionView, isOpen: IsOpen, now: number) {
  const leave = v.isEnded ? '' : `<button class="row lv" data-a="unfollow" data-v="${esc(p.path)}" data-f="uf-${esc(p.path)}" aria-label="Stop following ${esc(p.name)}">${icon('x', 14)}<span>Stop following</span></button>`
  const rows = (p.files?.length ? filesOf(p, v, isOpen) : '') + forgeRows(p, isOpen, now) + leave
  const forge = p.pr ? `<span>#${p.pr.number}</span>${tag(...(prOf(p.pr).slice(0, 2) as [string, string]))}` : p.status && p.status !== 'ok' ? unread(p) : ''
  const lines =
    `<span class="l1">${icon('folder', 14)}<b class="el">${esc(p.name)}</b>${summaryOf(p)}${rows ? chevron : ''}</span>` +
    `<span class="l2">${whereOf(p)}<span class="st2">${forge}${p.checks ? checksTag(p.checks) : ''}</span></span>`
  const key = `place:${p.path}`
  return `<div class="pl oth1" data-f="pl-${esc(p.path)}">${rows ? fold(isOpen(key), key, lines, `<div>${rows}</div>`, 'osm') : `<div class="osm">${lines}</div>`}</div>`
}

function workspace(v: SessionView, ui: SessionUi, now: number) {
  const temporary = temporaries(v, ui.isOpen)
  const main = v.places.find(p => p.isCurrent) ?? v.places[0]
  if (!main) return temporary && group(ui.isOpen('g-places', true), 'places', 'Workspace', null, '', temporary)
  const others = v.places.filter(p => p !== main)
  const isOpen = ui.isOpen('g-places', true)
  const summary = isOpen ? '' : main.pr && !main.pr.hasMoved ? `#${main.pr.number}${main.checks ? checksTag(main.checks) : ''}` : esc(main.branch ?? main.name)
  const rest = others.length
    ? fold(
        ui.isOpen('places-more'),
        'places-more',
        `Also worked in${count(others.length)}<span class="el" style="font-weight:450">${esc(others.map(p => p.name).join(', '))}</span>${chevron}`,
        `<div class="more oth">${others.map(p => otherPlace(p, v, ui.isOpen, now)).join('')}</div>`,
        'fin',
      )
    : ''
  return group(isOpen, 'places', 'Workspace', null, summary, place(main, v, ui.isOpen, now) + rest + temporary)
}

// ---- Its topics ----

const TOPIC: Record<SessionTopic['state'], [label: string, ic: IconName]> = { active: ['Active', 'play'], awaiting: ['Awaiting you', 'user'], waiting: ['Waiting', 'clock'], done: ['Done', 'circle-check'] }

/** The pull request a topic waits on, on GitHub: from the place on its branch, else read on its own. */
const awaitedOf = (v: SessionView, repo: string, pr: number) =>
  v.places.find(p => p.pr?.number === pr && p.forge === 'github' && p.repo === repo.toLowerCase()) ?? v.awaited[`${repo}#${pr}`] ?? null

const runningAgents = (v: SessionView) => (v.isEnded ? [] : (v.state?.autoModel?.agents ?? []).filter(a => a.endedAt === null))

/** What a topic waits on: the agent's own words, always, then what its kind allows. */
function waitBox(t: SessionTopic, v: SessionView, now: number) {
  const { wait } = t
  const words = capital(t.waitingOn ?? (wait?.kind === 'agents' ? 'its subagents' : wait?.kind === 'approval' ? `your approval ${wait.request}` : wait && 'pr' in wait ? `${wait.kind === 'ci' ? 'the checks' : 'a review'} of #${wait.pr}` : 'something outside'))
  const box = (mark: string, detail: string, url: string | null, opening: string, color = '') => {
    const inner = `${mark}<span><small>Waiting for</small><b>${esc(words)}</b>${detail}</span>${url ? icon('external-link', 13) : ''}`
    const style = color && ` style="--c:${color}"`
    return url ? `<button class="wt"${style} ${opens(url)} data-f="wt-${esc(t.label)}" aria-label="${esc(`Waiting for ${words}. ${opening}`)}">${inner}</button>` : `<div class="wt"${style}>${inner}</div>`
  }
  if (wait?.kind === 'run') return box(icon('cloud', 14), '', wait.url, 'Open the run')
  if (wait?.kind === 'agents') {
    const agents = runningAgents(v).map(a => `<span class="sa"><span class="el">${esc(a.description)}</span><span class="mu">${[a.model && family(a.model), spent(now - a.at)].filter(Boolean).join(' · ')}</span></span>`)
    return box(icon('bot', 14), agents.join(''), null, '')
  }
  if (wait?.kind === 'approval') return box(icon('user', 14), '', null, '')
  if (!wait || wait.kind === 'other') return box(icon('clock', 14), '', null, '')
  const found = awaitedOf(v, wait.repo, wait.pr)
  const c = found?.checks
  if (wait.kind === 'ci' && c) {
    const [, color] = CHECKS[c.state]
    const at = telling(c)
    const mark = c.state === 'running' ? spinner() : icon(c.state === 'passed' ? 'circle-check' : c.state === 'failed' ? 'x' : 'clock', 14)
    const progress = [`${passed(c)} of ${total(c)} passed`, at && [at.name, at.state === 'failed' ? 'failed' : lasted(at.startedAt, at.finishedAt, now)].filter(Boolean).join(', ')].filter(Boolean).join(' · ')
    return box(mark, `<span class="sg">${c.jobs.map(j => `<i style="background:${JOB[j.state][1]}"></i>`).join('')}</span><small>${esc(progress)}</small>`, c.url ?? found.pr?.url ?? null, `${progress}. Open the run`, color)
  }
  const pr = found?.pr
  const status = found?.status
  const state = pr ? `Pull request #${pr.number} · ${prOf(pr)[0]}` : status && status !== 'ok' ? UNREAD.github[status] : ''
  return box(icon(pr ? prOf(pr)[2] : 'clock', 14), state && `<small>${state}</small>`, pr?.url ?? null, 'Open the pull request')
}

function reply(t: SessionTopic, v: SessionView, ui: SessionUi) {
  const answered = isAnswered(t) ? t.replies!.map(s => `<div class="sent">${icon('check', 13, 2.2)}<span><b>Answered</b>${esc(s.text)}</span></div>`).join('') : ''
  if (v.isEnded) return answered
  const key = replyKey(v.sessionId, t.label)
  const failed = ui.failed[key]
  // A closed topic takes no reply, but shows the one that came back.
  if (t.state === 'done' && !failed) return ''
  const draft = ui.drafts[key] ?? ''
  const k = esc(key)
  const said = (s: SentReply) => `<div class="sent">${s.isSending ? spinner() : icon('check', 13, 2.2)}<span><b>${s.isSending ? 'Sending' : 'Sent to the session'}</b>${esc(s.text)}</span></div>`
  const refused = failed ? `<div class="sent bad" role="alert">${icon('circle-alert', 13, 2.2)}<span><b>Not sent</b>${esc(failed.reason)}${failed.isBack ? '' : `<q>${esc(failed.text)}</q>`}</span></div>` : ''
  return (
    answered +
    untold(ui, key, t.updatedAt).map(said).join('') +
    refused +
    (ui.replying === key || draft
      ? `<div class="rpl"><textarea data-reply="${k}" data-f="rp-${k}" rows="1" placeholder="Reply to this topic" aria-label="Reply to the topic ${esc(t.label)}">${esc(draft)}</textarea><button class="ib" data-a="send" data-v="${k}" data-f="snd-${k}" aria-label="Send the reply"${draft.trim() ? '' : ' disabled'}>${icon('arrow-right', 15)}</button></div>`
      : `<button class="rbt" data-a="reply" data-v="${k}" data-f="rb-${k}">${icon('reply', 14)}Reply</button>`)
  )
}

/** The key of a topic's fold: Needs you opens it from outside. */
export const topicKey = (sessionId: string, topic: string) => `${sessionId}:topic:${topic}`

function topic(t: SessionTopic, v: SessionView, ui: SessionUi, now: number) {
  const [label, ic]: [string, IconName] = isAnswered(t) ? ['Answered', 'reply'] : TOPIC[t.state]
  const key = topicKey(v.sessionId, t.label)
  const answer = reply(t, v, ui)
  const body =
    `<div class="det">${t.state === 'waiting' ? waitBox(t, v, now) : ''}` +
    (t.asks.length ? `<div class="ask">${t.asks.map(a => `<div class="q">${a.question ? `<small>${esc(a.step)}</small>` : ''}<b>${esc(a.question || a.step)}</b></div>`).join('')}${answer}</div>` : '') +
    (t.next.length ? `<ol class="st">${t.next.map((n, i) => `<li><span class="num">${i + 1}</span><span>${esc(n)}</span></li>`).join('')}</ol>` : '') +
    (t.asks.length ? '' : answer) +
    (t.state === 'done' ? '' : `<div class="kv">Suggested for the rest<b>${modelName(t.model)} · ${t.effort}</b></div>`) +
    (t.history.length
      ? fold(ui.isOpen(`${key}:done`, t.state === 'done'), `${key}:done`, `Done${count(t.history.length)}${chevron}`, `<ul class="st mu">${t.history.map(h => `<li>${JOB.passed[0]}<span>${esc(h)}</span></li>`).join('')}</ul>`, 'fin')
      : '') +
    '</div>'
  return fold(ui.isOpen(key, t.state === 'awaiting'), key, `${icon(ic, 15)}<span class="l1"><b>${esc(t.label)}</b><em class="${isAnswered(t) ? 'answered' : t.state}">${label}</em></span>${chevron}`, body, 'tp')
}

function topics(v: SessionView, ui: SessionUi, now: number) {
  const all = v.state?.topics ?? []
  if (!all.length) return ''
  const open = all.filter(t => t.state !== 'done')
  const done = all.filter(t => t.state === 'done')
  const awaiting = all.filter(t => t.state === 'awaiting' && !isAnswered(t)).length
  const draw = (list: SessionTopic[]) => list.map(t => topic(t, v, ui, now)).join('')
  return group(
    ui.isOpen('g-topics', true),
    'topics',
    'Topics',
    open.length,
    awaiting ? `<span style="color:var(--warn)">${awaiting} awaiting you</span>` : '',
    draw(open) + (done.length ? fold(ui.isOpen('topics-done'), 'topics-done', `Done${count(done.length)}${chevron}`, `<div class="more">${draw(done)}</div>`, 'fin') : ''),
  )
}

// ---- Its subagents ----

const family = (id: string) => modelName(id).split(' ')[0]!

function subagents(v: SessionView, ui: SessionUi, now: number) {
  const running = runningAgents(v)
  if (!running.length) return ''
  const row = (a: SessionAgent) => {
    const key = `${v.sessionId}:agent:${a.id}`
    const runs = [`Running for ${spent(now - a.at)}`, a.tokens === null ? '' : `${compact(a.tokens)} tokens`].filter(Boolean).join(', ')
    return fold(
      ui.isOpen(key),
      key,
      `${spinner('var(--good)')}<span class="el">${esc(a.description)}</span><span class="v">${[a.model && family(a.model), a.effort].filter(Boolean).map(esc).join(' · ')}${chevron}</span>`,
      `<div class="det">${a.reason ? `<p>${esc(a.reason)}</p>` : ''}<p class="mu">${runs}</p></div>`,
    )
  }
  const isOpen = ui.isOpen('g-subs', true)
  return group(isOpen, 'subs', 'Subagents', running.length, isOpen ? '' : 'Running', running.map(row).join(''))
}

// ---- What it costs ----

const WARM: [value: string, label: string, ms: number | null][] = [['30m', '30 min', 30 * 60_000], ['4h', '4 h', 4 * 3_600_000], ['24h', '24 h', 24 * 3_600_000], ['always', 'Always', null]]
const TTL = { '5m': 5 * 60_000, '1h': 3_600_000 }

/** How long the cache is kept, as the choices name it; null for a length that is none of them. */
export const warmOf = (c: SessionCache) => (c.isKeptWarm ? (WARM.find(w => w[2] === c.limitMs)?.[0] ?? null) : 'off')

function cacheRow(c: SessionCache, v: SessionView, ui: SessionUi, now: number) {
  const left = c.expiresAt === null ? null : Math.max(0, c.expiresAt - now)
  const until = c.stopsAt === null ? 'with no limit' : `until ${dayClock(c.stopsAt, now)}`
  const chosen = ui.asked[v.sessionId]?.warm?.value ?? warmOf(c)
  const state = v.isEnded ? '' : c.isKeptWarm ? `<b>Warm ${until}</b>` : left === null ? 'Nothing cached' : left ? `Expires in <b>${countdown(left)}</b>` : 'Expired'
  const ttl = c.ttl
  const body =
    `<div class="det">${left === null ? '' : `<div class="kv">${left ? 'Expires in' : 'Expired'}<span>${left ? `<b>${countdown(left)}</b>${ttl ? ` of ${ttl}` : ''}` : ''}</span></div>`}` +
    (left !== null && ttl ? `<div style="margin:4px 0 12px">${meter((left / TTL[ttl]) * 100, 'var(--good)')}</div>` : '') +
    `<p class="mu" style="margin-bottom:5px">Keep it warm after your last message for</p>${choice([['off', 'Off'], ...WARM.map(([w, label]) => [w, label] as const)], chosen, 'warm', 'Keep the cache warm for', v.isEnded)}` +
    `<p style="margin-top:8px">${!c.isKeptWarm ? 'Not kept warm.' : c.stopsAt === null ? 'Kept warm until you turn it off.' : `Kept warm ${until}. Each message you send moves this forward.`}</p></div>`
  const key = `${v.sessionId}:cache`
  return fold(ui.isOpen(key), key, `${icon('flame', 15)}<span>Prompt cache</span><span class="v">${state}${chevron}</span>`, body)
}

function costs(v: SessionView, ui: SessionUi, now: number) {
  const u = v.state?.usage
  const usd = u && u.usd !== null ? `$${u.usd.toFixed(2)}` : ''
  const parts: [string, number][] = u?.tokens ? [['Input', u.tokens.input], ['Output', u.tokens.output], ['Cache write', u.tokens.cacheWrite], ['Cache read', u.tokens.cacheRead]] : []
  const key = `${v.sessionId}:usage`
  const usage = u?.tokens
    ? fold(
        ui.isOpen(key),
        key,
        `${icon('gauge', 15)}<span>Usage</span><span class="v">${usd && `<b>${usd}</b>`}${compact(parts.reduce((n, p) => n + p[1], 0))} tokens${chevron}</span>`,
        `<div class="det"><div class="fa">${parts.map(([name, n]) => `<div>${name}<b>${compact(n)}</b></div>`).join('')}</div><p class="mu" style="margin-top:8px">Since the session started${usd && ', at API prices'}. Cache reads count again at each request.</p></div>`,
      )
    : usd
      ? `<div class="row">${icon('gauge', 15)}<span>Usage</span><span class="v"><b>${usd}</b></span></div>`
      : ''
  const r = v.resources
  const curve = spark(ui.cpu.map((n, i) => [i / (ui.cpu.length - 1 || 1), n]), 'var(--s1)')
  const resources = r
    ? `<div class="row">${icon('cpu', 15)}<span>Resources</span><span class="v">${curve}<b>${r.cpu.toFixed(1)}%</b><span ${tip(plural(r.processes, 'process', 'processes'))}>${size(r.memoryMib)}</span></span></div>`
    : ''
  const body = (v.state?.cache ? cacheRow(v.state.cache, v, ui, now) : '') + usage + resources
  const isOpen = ui.isOpen('g-costs', true)
  return body && group(isOpen, 'costs', 'Cost and cache', null, isOpen ? '' : usd, body)
}

// ---- The tab ----

export const sessionTab = (live: Live, todo: Todo, ui: SessionUi, now: number) => {
  const v = live.session
  if (!v) return empty('No session yet', 'Start <code>claude</code> in a terminal of Orca and it shows here.')
  const card = (live.work ? work(live.work, ui.isOpen('epic')) : '') + sentTasks(v, live, todo) + model(v, ui, now) + context(v, ui, now)
  return (
    `${picker(v, live, ui.isOpen('picker'), now)}<div${v.isEnded ? ' class="ended"' : ''} data-f="detail">${card && `<div class="eng">${card}</div>`}` +
    (v.state ? '' : empty('Nothing from this session yet', 'It sends its data through the orca-cockpit plugin of Claude Code. If this stays, install the plugin there and start the session again.')) +
    `${topics(v, ui, now)}${subagents(v, ui, now)}${workspace(v, ui, now)}${costs(v, ui, now)}</div>`
  )
}
