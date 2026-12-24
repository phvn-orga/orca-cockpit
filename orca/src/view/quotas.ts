// The Claude account's quotas, pinned at the bottom. A quota is a reading: it
// comes with a session's answer, so it has an age. HTML text only.

import { ago, clock, dayClock, esc, spent } from '../format'
import type { Live, Sample } from '../model'
import { chart, spark } from '../spark'
import type { Curve, Point } from '../spark'
import type { QuotaWindow } from '../api'
import { empty } from '../ui'

const HOUR = 3_600_000

export type Quota = {
  name: string
  /** What the window is called: `5 hours`, `Week`, `Week, Opus`. */
  title: string
  /** Null once the window was reset since the reading: what is used of the new one is not known. */
  percent: number | null
  resetsAt: number | null
  /** The part of the window's time that has passed, 0 to 100; null when its start or its end is not known. */
  elapsed: number | null
  /** Where it ends at this pace, percent; null too early to say. */
  ahead: number | null
  points: Point[]
  curve: Curve | null
}

const SPANS: [prefix: string, span: number, title: string][] = [['five_hour', 5 * HOUR, '5 hours'], ['seven_day', 7 * 24 * HOUR, 'Week']]
// Sooner than this into the window, one answer is enough to foretell any end.
const TOO_EARLY = 5

/** Where a line that starts at `from` and ends at 1 on `value` meets the top of the scale: the dashes stop there. */
const cut = (from: readonly [number, number], value: number, top: number): Point =>
  value <= top ? [1, value] : [from[0] + ((top - from[1]) / (value - from[1])) * (1 - from[0]), top]

const quota = (w: QuotaWindow, samples: readonly Sample[], at: number, now: number): Quota => {
  const [prefix, span, name] = SPANS.find(([p]) => w.name.startsWith(p)) ?? [w.name, null, w.name.replace(/_/g, ' ')]
  const rest = w.name.slice(prefix.length).replace(/^_/, '').replace(/_/g, ' ')
  const title = rest ? `${name}, ${rest.charAt(0).toUpperCase()}${rest.slice(1)}` : name
  const { resetsAt } = w
  if (resetsAt !== null && resetsAt <= now) return { name: w.name, title, percent: null, resetsAt, elapsed: null, ahead: null, points: [], curve: null }
  const start = span !== null && resetsAt !== null ? resetsAt - span : null
  if (span === null || start === null || resetsAt === null) return { name: w.name, title, percent: w.percent, resetsAt, elapsed: null, ahead: null, points: [], curve: null }
  const x = (t: number) => Math.max(0, Math.min(1, (t - start) / span))
  const read = x(at) * 100
  const ahead = read >= TOO_EARLY ? Math.round((w.percent / read) * 100) : null
  const points: Point[] = [[0, 0], ...samples.filter(s => s.at > start && s.at < at).map((s): Point => [x(s.at), s.percent]), [x(at), w.percent]]
  const color = toneOf(w.percent, ahead)
  const curve: Curve | null = !samples.length ? null : {
    label: `${title}: ${Math.round(w.percent)}% used${ahead === null ? '' : `, about ${ahead}% at reset`}`,
    points,
    max: 100,
    color,
    ends: [dayClock(start, now), dayClock(resetsAt, now)],
    ahead: ahead === null ? null : cut([x(at), w.percent], ahead, 100),
    say: (value, px) => `${Math.round(value)}% used at ${dayClock(start + px * span, now)}`,
  }
  return { name: w.name, title, percent: w.percent, resetsAt, elapsed: x(now) * 100, ahead, points: curve ? points : [], curve }
}

const toneOf = (percent: number, ahead: number | null) => (percent >= 90 ? 'var(--bad)' : ahead !== null && ahead > 100 ? 'var(--warni)' : 'var(--ac)')

export const quotasOf = (live: Live, now: number): Quota[] => (live.quotas?.windows ?? []).map(w => quota(w, live.quotaHistory[w.name] ?? [], live.quotas!.at, now))

/** Older than this, the reading's age shows without unfolding. */
const OLD_MS = 30 * 60_000

const resetText = (q: Quota, now: number) =>
  q.resetsAt === null ? '' : q.resetsAt <= now ? `Reset at ${dayClock(q.resetsAt, now)}` : `Resets ${dayClock(q.resetsAt, now)}${q.resetsAt - now < 24 * HOUR ? `, in ${spent(q.resetsAt - now)}` : ''}`

const bar = (q: Quota, now: number) => {
  const color = toneOf(q.percent ?? 0, q.ahead)
  const last = q.points.at(-1)
  const curve = last ? spark(q.points, color, { height: 14, ahead: q.ahead === null ? null : [1, q.ahead] }) : ''
  return (
    `<span data-f="q-${esc(q.name)}"><span class="qh">${esc(q.title)}${curve}<b>${q.percent === null ? '–' : `${Math.round(q.percent)}%`}</b></span>` +
    `<span class="qb" style="--c:${color}"><i style="width:${Math.min(100, q.percent ?? 0)}%"></i>${q.elapsed === null ? '' : `<u style="left:${q.elapsed.toFixed(1)}%"></u>`}</span><small>${esc(resetText(q, now))}</small></span>`
  )
}

export const quotasFoot = (live: Live, quotas: readonly Quota[], isOpen: boolean, now: number) => {
  if (!live.quotas || !quotas.length) return empty('', 'Quotas show after the first answer of a session.')
  const age = now - live.quotas.at
  const details = quotas
    .filter(q => q.curve)
    .map(q => `<div class="h3">${esc(q.title)}<span>${q.ahead === null ? '' : `About ${q.ahead}% at reset, at this pace`}</span></div>${chart(`q-${q.name}`, q.curve!)}`)
    .join('')
  const hasReset = quotas.some(q => q.percent === null) ? ' A window that was reset since shows again at the next answer.' : ''
  return (
    `<button class="qs" data-x="quotas" data-f="x-quotas" aria-expanded="${isOpen}" aria-label="${esc(`Quotas: ${quotas.map(q => `${q.title} ${q.percent === null ? 'not read since its reset' : `${Math.round(q.percent)} percent`}`).join(', ')}. Read ${ago(age)}. Details`)}">` +
    `${quotas.map(q => bar(q, now)).join('')}${age > OLD_MS ? `<small class="old">Read from the last answer, ${ago(age)}</small>` : ''}</button>` +
    (isOpen
      ? `<div class="qd" data-f="qd">${details}<p>Read from the last answer, ${age < 60_000 ? 'just now' : ago(age)}, at ${clock(live.quotas.at)}.${hasReset}${details ? ' The mark on each bar is the time elapsed: usage short of it lasts until the reset.' : ''}</p></div>`
      : '')
  )
}
