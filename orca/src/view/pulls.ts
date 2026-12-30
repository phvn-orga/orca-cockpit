// The pull requests of a session: one row each, a short preview under it, then
// the whole of one in the place of the session. HTML text only.

import { ago, esc, plural, prName } from '../format'
import { icon } from '../icons'
import type { Forge, ForgeStatus, PlaceChecks, PlaceJob, PullDetails, PullFile, PullLog, SessionPull, SessionView } from '../model'
import { isOver } from '../pulls'
import { chevron, count, fold, group, opens, tag, tip } from '../ui'
import type { IsOpen } from '../ui'
import { JOB, UNREAD, checksTag, failures, lasted, prOf } from './checks'
import { LETTER, fileRow, listed } from './files'
import { markdown, markdownStart } from './markdown'

/** What was read of a pull request, or of the log of a check, once opened; `reading` until the first reading is over. */
export type PullRead = { details: PullDetails | null; status: ForgeStatus }
export type LogRead = { log: PullLog | null; isReading: boolean }

export type PullsUi = {
  isOpen: IsOpen
  readOf(key: string): PullRead
  logOf(key: string, job: string): LogRead
}

export const FORGE: Record<Forge, string> = { github: 'GitHub', azure: 'Azure DevOps' }

/** The keys of what unfolds: the panel reads what is open. A preview and the view of a pull request each have their own. */
export const pullKey = (key: string) => `pull:${key}`
export const viewKey = (key: string) => `view:${key}`
export const jobKey = (where: string, j: Pick<PlaceJob, 'id' | 'name'>) => `${where}:job:${j.id ?? j.name}`

/** Whether a check that failed is open: the first one is until the person folds it. */
export const isJobOpen = (c: PlaceChecks, where: string, j: PlaceJob, isOpen: IsOpen) => isOpen(jobKey(where, j), j === c.jobs.find(o => o.state === 'failed'))

/** The lines of a log the preview shows for a check that says nothing else of why it failed. */
const FEW_LINES = 5

const lines = (added: number | null, removed: number | null) =>
  added === null && removed === null ? '' : `<span class="lc">${added ? `<span class="plus">+${added}</span>` : ''}${removed ? `<span class="minus">−${removed}</span>` : ''}</span>`

const nameOf = (p: SessionPull) => prName(p.forge, p.pr.number)

const reviewButton = (p: SessionPull, look: string, f: string) => (p.hasWorkspace ? `<button class="b${look}" data-a="review" data-v="${esc(p.key)}" data-f="${esc(f)}" aria-label="Review the changes of ${nameOf(p)} in Source Control">Review changes</button>` : '')
const runButton = (j: PlaceJob, c: PlaceChecks, f: string) => {
  const url = j.url ?? c.url
  return url ? `<button class="b q" ${opens(url)} data-f="${esc(f)}" aria-label="Open the run of ${esc(j.name)}">${icon('external-link', 13)}Open the run</button>` : ''
}

// ---- The checks ----

/** The checks one under the other; `why` gives what one that failed unfolds to. */
export const jobList = (c: PlaceChecks, where: string, isOpen: IsOpen, now: number, why?: (j: PlaceJob) => string) => {
  const row = (j: PlaceJob) => {
    const [mark, , label] = JOB[j.state]
    const time = lasted(j.startedAt, j.finishedAt, now)
    const name = `${mark}<span class="el" ${tip(j.name)}>${esc(j.name)}</span>`
    if (j.state !== 'failed' || !why) return `<div class="jb">${name}<span class="tm">${j.state === 'pending' || j.state === 'skipped' ? label : time || label}</span></div>`
    return fold(isJobOpen(c, where, j, isOpen), jobKey(where, j), `${name}<span class="tm">${time ? `Failed after ${time}` : label}</span>${chevron}`, why(j), 'jb bad')
  }
  return `<div class="cks">${c.jobs.map(row).join('')}${c.moreJobs ? `<div class="jb mu">${plural(c.moreJobs, 'more job')}</div>` : ''}</div>`
}

/** The errors the forge reports, each opening its file at its line. */
const errorsOf = (p: SessionPull, d: PullDetails | null, j: PlaceJob, where: string) =>
  ((j.id && d?.errors[j.id]) || []).map((e, i) => {
    const place = e.path && `${e.path}${e.line ? `:${e.line}` : ''}`
    const inner = `<b>${esc(e.message)}</b>${place ? `<small>${icon('file-text', 12)}<span class="el">${esc(place)}</span></small>` : ''}`
    const f = `data-f="${esc(`${jobKey(where, j)}:e${i}`)}"`
    if (place && p.hasWorkspace) return `<button class="an" data-a="pullFile" data-v="${esc(p.key)}" data-path="${esc(e.path)}"${e.line ? ` data-line="${e.line}"` : ''} ${f} ${tip(`Opens ${place}`)}>${inner}</button>`
    return place && e.url ? `<button class="an" ${opens(e.url)} ${f} ${tip(`Opens on ${FORGE[p.forge]}`)}>${inner}</button>` : `<div class="an">${inner}</div>`
  })

const logText = (log: PullLog, few?: number) =>
  `<pre class="log" tabindex="0" aria-label="End of the log">${(few ? log.lines.filter(l => l.trim()).slice(-few) : log.lines).map(l => (/^\s*(?:error\b|[✖✘×])|\berror(?::| TS\d)/i.test(l) ? `<span class="e">${esc(l)}</span>` : esc(l))).join('\n')}</pre>`

const unlogged = (p: SessionPull, { isReading }: LogRead) => `<p class="mu">${isReading ? 'Reading the log' : `${FORGE[p.forge]} gives no log of this check`}</p>`

/** Why a check failed, short: the errors the forge reports, else the last lines of its log. */
function shortWhy(p: SessionPull, j: PlaceJob, ui: PullsUi) {
  const where = pullKey(p.key)
  const { details, status } = ui.readOf(p.key)
  const errors = errorsOf(p, details, j, where)
  const read = j.id && !errors.length && status !== 'reading' ? ui.logOf(p.key, j.id) : null
  const last = read ? (read.log ? logText(read.log, FEW_LINES) : unlogged(p, read)) : !errors.length && j.id ? '<p class="mu">Reading</p>' : ''
  const show = j.id ? `<button class="b" data-a="pullLog" data-v="${esc(p.key)}" data-job="${esc(j.id)}" data-f="${esc(`${jobKey(where, j)}:log`)}" aria-label="Show the log of ${esc(j.name)}">Show the log</button>` : ''
  return `<div class="jl">${errors.join('')}${last}<div class="bts">${show}${runButton(j, p.checks!, `${jobKey(where, j)}:run`)}</div></div>`
}

/** The same, whole: every error, then the end of the step that failed. */
function longWhy(p: SessionPull, j: PlaceJob, ui: PullsUi) {
  const where = viewKey(p.key)
  const read = j.id ? ui.logOf(p.key, j.id) : null
  const log = read?.log
  const shown = log
    ? `<div class="lgh"><span class="el">${esc(log.step ?? 'Log')}</span><span>${log.total > log.lines.length ? `last ${log.lines.length} of ${log.total.toLocaleString('en-US')} lines` : plural(log.total, 'line')}</span></div>${logText(log)}`
    : read
      ? unlogged(p, read)
      : ''
  const full = log ? `<button class="b" data-a="fullLog" data-v="${esc(p.key)}" data-job="${esc(j.id)}" data-f="${esc(`${jobKey(where, j)}:full`)}" aria-label="Open the full log of ${esc(j.name)}">${icon('file-text', 13)}Full log</button>` : ''
  return `<div class="jl">${errorsOf(p, ui.readOf(p.key).details, j, where).join('')}${shown}<div class="bts">${full}${runButton(j, p.checks!, `${jobKey(where, j)}:run`)}</div></div>`
}

// ---- In the session ----

/** What could not be read in place of the details, in words. */
const notRead = (p: SessionPull, { status }: PullRead) => `<p class="mu">${UNREAD[p.forge][status]}</p>`

function preview(p: SessionPull, ui: PullsUi, now: number) {
  const read = ui.readOf(p.key)
  const d = read.details
  const start = d && markdownStart(d.description)
  const about = d ? `<p class="ds2${start ? '' : ' mu'}">${start || 'No description'}</p><div class="fac"><span>${plural(d.commitCount, 'commit')}</span><span>${plural(d.fileCount, 'file')}</span>${lines(d.added, d.removed)}</div>` : notRead(p, read)
  const key = pullKey(p.key)
  return (
    `<div class="det pvw">${about}${p.checks ? jobList(p.checks, key, ui.isOpen, now, j => shortWhy(p, j, ui)) : ''}` +
    `<div class="bts"><button class="b pri" data-a="pull" data-v="${esc(p.key)}" data-f="${esc(`${key}:go`)}" aria-label="Details of ${nameOf(p)}">Details</button>${reviewButton(p, '', `${key}:rv`)}` +
    `<button class="ib" ${opens(p.pr.url)} data-f="${esc(`${key}:web`)}" aria-label="Open ${nameOf(p)} on ${FORGE[p.forge]}" ${tip(`Open on ${FORGE[p.forge]}`)}>${icon('external-link', 14)}</button></div></div>`
  )
}

const pullRow = (p: SessionPull, ui: PullsUi, now: number) => {
  const [label, color, ic] = prOf(p.pr)
  const key = pullKey(p.key)
  // The value read last stays: why it is not read any more goes with it.
  const more = [p.pr.hasMoved ? 'moved on' : '', p.status === 'ok' || p.status === 'reading' ? '' : UNREAD[p.forge][p.status]].filter(Boolean).map(s => ` · ${s}`)
  return fold(
    ui.isOpen(key),
    key,
    `${icon(ic, 15)}<span><b>${esc(p.pr.title)}</b><small>${esc(p.name)} ${nameOf(p)} · ${label}${more.join('')}</small></span>${p.checks && !isOver(p) ? checksTag(p.checks) : '<span></span>'}${chevron}`,
    preview(p, ui, now),
    'tp prw',
    `style="--c:${color}"${p.pr.hasMoved ? ` ${tip(`The branch has other commits since ${nameOf(p)}`)}` : ''}`,
  )
}

/** What the block says when it has none: that it is still read, why it cannot be, or that there is none. */
const none = ({ places }: SessionView) => {
  const statuses = places.filter(p => p.isCurrent || p.isWritten).map(p => [p.forge ?? 'github', p.status] as const)
  const [forge, status] = statuses.find(([, s]) => s === 'missing' || s === 'signed_out' || s === 'rate_limited' || s === 'unreachable') ?? statuses.find(([, s]) => s === 'reading') ?? []
  return `<div class="none">${forge && status ? UNREAD[forge][status] : 'None yet'}</div>`
}

/** Every pull request of the session, those merged or closed folded at the end. */
export function pullsBlock(v: SessionView, ui: PullsUi, now: number) {
  const over = v.pulls.filter(isOver)
  const open = v.pulls.filter(p => !isOver(p))
  const isShown = ui.isOpen('g-pulls', true)
  const failed = open.reduce((n, p) => n + (p.checks ? failures(p.checks) : 0), 0)
  const summary = isShown || !failed ? '' : `<span style="color:var(--bad)">${plural(failed, 'check')} failed</span>`
  const past = over.length ? fold(ui.isOpen('pulls-over'), 'pulls-over', `${over.some(p => p.pr.state === 'closed') ? 'Merged or closed' : 'Merged'}${count(over.length)}${chevron}`, `<div class="more">${over.map(p => pullRow(p, ui, now)).join('')}</div>`, 'fin') : ''
  return group(isShown, 'pulls', 'Pull requests', open.length, summary, open.map(p => pullRow(p, ui, now)).join('') + past || none(v))
}

// ---- In the place of the session ----

/** The sections of the view, by the end of their key. */
export const CHECKS_SECTION = 'view:checks'
const section = (ui: PullsUi, key: string, name: string, n: number | null, summary: string, body: string, cls = '') =>
  fold(ui.isOpen(key, true), key, `<b>${name}</b>${n === null ? '' : count(n)}<span class="sum">${summary}</span>${chevron}`, `<div class="vsb ${cls}">${body}</div>`, 'vsh')

const LETTERS: Record<PullFile['change'], string> = { added: 'Added', modified: 'Modified', deleted: 'Deleted', renamed: 'Renamed' }

function files(p: SessionPull, d: PullDetails, ui: PullsUi) {
  const rows = d.files.map(f => {
    const [letter, color] = LETTER[f.change]
    const press = p.hasWorkspace ? `data-a="review" data-v="${esc(p.key)}"` : opens(f.url)
    const goes = p.hasWorkspace ? 'Shows in Source Control' : `Opens on ${FORGE[p.forge]}`
    return fileRow(f.path, `${press} data-f="${esc(`pf-${f.path}`)}"`, `${f.path}. ${goes}`, `${f.path}, ${LETTERS[f.change].toLowerCase()}. ${goes}`, color, `${lines(f.added, f.removed)}<b class="lt"${color ? ` style="color:${color}"` : ''}>${letter}</b>`, f.change === 'deleted' ? ' gone' : '')
  })
  const why = p.hasWorkspace ? '' : `<div class="nws">No workspace is on this branch: its files open on ${FORGE[p.forge]}.</div>`
  return why + listed(rows, 'view:files:more', ui.isOpen, d.fileCount - d.files.length)
}

const commits = (p: SessionPull, d: PullDetails, ui: PullsUi, now: number) =>
  d.commits
    .map(c => {
      const key = `view:commit:${c.sha}`
      const body = `<div class="cmd">${c.body ? `<p class="cmb">${esc(c.body)}</p>` : ''}<p class="mu"><code>${esc(c.sha.slice(0, 7))}</code></p><div class="bts">${reviewButton(p, '', `${key}:rv`)}<button class="b q" ${opens(c.url)} data-f="${esc(`${key}:web`)}" aria-label="Open the commit ${esc(c.title)} on ${FORGE[p.forge]}">${icon('external-link', 13)}Open on ${FORGE[p.forge]}</button></div></div>`
      return fold(ui.isOpen(key), key, `${icon('git-commit', 14)}<span class="el">${esc(c.title)}</span><small>${c.at === null ? '' : ago(now - c.at)}</small>${chevron}`, body, 'cmt')
    })
    .join('') + (d.commitCount > d.commits.length ? `<div class="nws">${plural(d.commitCount - d.commits.length, 'older commit')} not listed</div>` : '')

/** When it last changed, in the words of its state. */
const dated = ({ pr }: SessionPull, now: number) => {
  if (pr.state !== 'open') return pr.closedAt === null ? '' : `${prOf(pr)[0]} ${ago(now - pr.closedAt)}`
  return pr.updatedAt !== null ? `Updated ${ago(now - pr.updatedAt)}` : pr.openedAt !== null ? `Opened ${ago(now - pr.openedAt)}` : ''
}

export function pullView(p: SessionPull, ui: PullsUi, now: number) {
  const [label, color, ic] = prOf(p.pr)
  const read = ui.readOf(p.key)
  const d = read.details
  const c = p.checks
  const checks = c ? section(ui, CHECKS_SECTION, 'Checks', c.jobs.length + c.moreJobs, checksTag(c), jobList(c, viewKey(p.key), ui.isOpen, now, j => longWhy(p, j, ui)), 'ck0') : ''
  const rest = d
    ? section(ui, 'view:description', 'Description', null, '', d.description.trim() ? `<div class="dsc">${markdown(d.description)}</div>` : '<p class="mu">No description</p>') +
      section(ui, 'view:files', 'Files', d.fileCount, lines(d.added, d.removed), files(p, d, ui), 'fl0') +
      section(ui, 'view:commits', 'Commits', d.commitCount, '', commits(p, d, ui, now), 'cm0')
    : `<div class="vsb unr">${notRead(p, read)}</div>`
  const when = dated(p, now)
  return (
    `<button class="bk" data-a="pullBack" data-f="pull-back">${icon('chevron-right', 14)}All pull requests</button>` +
    `<header class="vph"><h1>${esc(p.pr.title)}</h1><div class="mt">${tag(icon(ic, 12) + label, color)}<span>${esc(p.name)} ${nameOf(p)}</span>${when && `<span>${when}</span>`}</div>` +
    `<div class="mt"><span>${icon('git-branch', 13)}<span class="el" ${tip(p.branch)}>${esc(p.branch)} into ${esc(p.pr.base)}</span></span></div>` +
    `<div class="bts">${reviewButton(p, ' pri', 'view-rv')}<button class="b" ${opens(p.pr.url)} data-f="view-web">${icon('external-link', 13)}Open on ${FORGE[p.forge]}</button></div></header>` +
    `${c?.state === 'failed' ? checks + rest : rest + checks}<div class="end"></div>`
  )
}
