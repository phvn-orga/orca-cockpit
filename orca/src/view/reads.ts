// The Reads tab: the weekly reports, then one report's articles. HTML text only.

import { esc } from '../format'
import { icon } from '../icons'
import type { ReadArticle, ReadReport } from '../api'
import type { Live } from '../model'
import { empty, opens } from '../ui'

export type ReadsUi = {
  /** The week open, null for the list. */
  week: string | null
  /** Articles opened from here, which the session has not read again yet, as `<week>:<id>`. */
  opened: ReadonlySet<string>
}

/** The ISO week of a time (ms), as the reports name theirs: `2026-W51`. */
export const isoWeek = (now: number) => {
  const d = new Date(now)
  // The Thursday of a week is in the year the week belongs to.
  const thursday = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + 4 - (d.getDay() || 7)))
  const days = (thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / 86_400_000
  return `${thursday.getUTCFullYear()}-W${String(Math.floor(days / 7) + 1).padStart(2, '0')}`
}

/** `2026-W51` reads `Week 51`. */
export const weekName = (week: string) => {
  const m = /^\d{4}-W(\d{2})$/.exec(week)
  return m ? `Week ${Number(m[1])}` : week
}

/** Where an article opens: its report, at the article's entry, whose anchor is its id. */
export const articleUrl = (r: ReadReport, id: string) => `${r.url.split('#')[0]}#${encodeURIComponent(id)}`

const isRead = (r: ReadReport, a: ReadArticle, ui: ReadsUi) => a.isRead || ui.opened.has(`${r.week}:${a.id}`)
export const unreadIn = (r: ReadReport, ui: ReadsUi) => r.articles.filter(a => !isRead(r, a, ui)).length

/** The unread articles of the latest report, null without one. */
export const readsBadge = (live: Live, ui: ReadsUi) => {
  const latest = live.reads?.reports[0]
  return latest ? unreadIn(latest, ui) : null
}

const row = (r: ReadReport, ui: ReadsUi, now: number) => {
  const n = unreadIn(r, ui)
  const when = `${esc(weekName(r.week))}${r.week === isoWeek(now) ? ', this week' : ''}`
  return (
    `<button class="wkr${n ? '' : ' rd'}" data-a="week" data-v="${esc(r.week)}" data-f="wk-${esc(r.week)}"><i></i><span><small>${when}</small><b>${esc(r.headline || 'Weekly report')}</b></span>` +
    `<em>${n ? `${n} unread` : 'All read'}</em>${icon('chevron-right', 14)}</button>`
  )
}

const article = (r: ReadReport, a: ReadArticle, ui: ReadsUi, hasSection: boolean) => {
  const read = isRead(r, a, ui)
  return (
    `<button class="art${read ? ' rd' : ''}" ${opens(articleUrl(r, a.id))} data-read="${esc(`${r.week}:${a.id}`)}" data-f="art-${esc(a.id)}" aria-label="${esc(`${a.title}, ${a.section}, ${read ? 'read' : 'unread'}. Open`)}">` +
    `<i></i><span><b>${esc(a.title)}</b>${hasSection ? `<small>${esc(a.section)}</small>` : ''}</span>${icon(read ? 'check' : 'external-link', 14)}</button>`
  )
}

const report = (r: ReadReport, ui: ReadsUi) => {
  const n = unreadIn(r, ui)
  const first = r.articles.filter(a => a.isFirst)
  const rest = r.articles.filter(a => !a.isFirst)
  const list = (title: string, articles: ReadArticle[], hasSection: boolean) => (articles.length ? `<h4>${esc(title)}</h4>${articles.map(a => article(r, a, ui, hasSection)).join('')}` : '')
  return (
    `<button class="bk" data-a="week" data-v="" data-f="wk-back">${icon('chevron-right', 14)}All reports</button>` +
    `<div class="wh"><div><span>${esc(weekName(r.week))}</span><span class="v">${n ? `${n} of ${r.articles.length} unread` : 'All read'}</span></div><p>${esc(r.headline || 'Weekly report')}</p></div>` +
    list('Start with', first, true) +
    [...new Set(rest.map(a => a.section))].map(s => list(s, rest.filter(a => a.section === s), false)).join('') +
    `<button class="rp" ${opens(r.url)} data-f="wk-report">Open the full report${icon('external-link', 13)}</button>`
  )
}

export const readsTab = (live: Live, ui: ReadsUi, now: number) => {
  // Null: no session read them, most often because the companion's `reports` option is empty.
  if (!live.reads) return `<div style="padding:12px">${empty('No report read yet', 'They show once a session has read them. Type <code>/config</code> in Claude Code and fill in <b class="nm">Weekly reading reports</b> with how their titles start.')}</div>`
  const { reports } = live.reads
  if (!reports.length) return `<div style="padding:12px">${empty('No report yet', 'Your weekly reports show here once one is published on your account.')}</div>`
  const open = reports.find(r => r.week === ui.week)
  return open ? report(open, ui) : `<div class="wks">${reports.map(r => row(r, ui, now)).join('')}</div>`
}
