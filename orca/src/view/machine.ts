// The Machine tab: one tile per domain, which unfolds on its chart and detail,
// then the programs that use it most. HTML text only.

import type { Domain } from '../assess'
import { esc, plural } from '../format'
import { icon } from '../icons'
import type { Metric } from '../metrics'
import type { Live, ProcessRow } from '../model'
import { chart, spark } from '../spark'
import { amountOf, amountText, programOf } from '../subject'
import type { SortBy } from '../subject'
import { choice, chevron, empty, fold, group, meter, tip } from '../ui'
import type { IsOpen } from '../ui'
import { askButton } from './ask'
import type { AskUi } from './ask'

/** How many readings a tile's small curve covers. */
const SPARK_READINGS = 60

const tile = (m: Metric, isOpen: boolean, isWide: boolean, ask: AskUi) => {
  const isWell = !m.alerts.length
  const curve = isOpen ? '' : spark(m.curve.points.slice(-SPARK_READINGS).map(([, v], i, l) => [i / (l.length - 1 || 1), v]), m.curve.color)
  return (
    `<div class="tlw${isWide ? ' w' : ''}" data-f="tlw-${m.id}"><button class="tl" data-tile="${m.id}" data-f="tl-${m.id}" aria-expanded="${isOpen}" style="--c:${isWell ? m.color : 'var(--warni)'}${isWell ? '' : ';--vc:var(--warn)'}"${isWell ? '' : ` ${tip(m.alerts.join('. '))}`}>` +
    `<span class="t1">${icon(isWell ? m.icon : 'triangle-alert', 14)}${m.name}<b>${m.value}<i>${m.unit}</i></b></span><span class="t2"><small>${m.sub}</small>${curve || '<span></span>'}</span></button>${askButton({ domain: m.id }, m.name, ask, 'in-tl')}</div>`
  )
}

const detail = (m: Metric, ask: AskUi) =>
  `<div class="md-d" data-body="${m.id}" style="--c:${m.color}">${m.alerts.map(a => `<p class="why">${icon('triangle-alert', 13)}${esc(a)}</p>`).join('')}${chart(m.id, m.curve)}` +
  (m.cores?.length ? `<div class="crs" role="img" aria-label="Load of each core, in percent: ${m.cores.map(Math.round).join(', ')}">${m.cores.map((c, i) => `<i style="--h:${c}%" ${tip(`Core ${i + 1}: ${Math.round(c)}%`)}></i>`).join('')}</div>` : '') +
  (m.bars?.length ? `<div class="brs">${m.bars.map(b => `<div class="bar"><span><span class="el">${esc(b.name)}</span>${askButton({ domain: m.id, measure: b.name }, b.name, ask, 'in-bar')}<b>${b.text}</b></span>${meter(b.percent, b.percent >= 90 ? 'var(--warni)' : '')}</div>`).join('')}</div>` : '') +
  (m.facts.length ? `<div class="fa">${m.facts.map(([n, v]) => `<div>${n}<b class="el">${esc(v)}</b></div>`).join('')}</div>` : '') +
  '</div>'

/** How many programs show before "more". */
const TOP = 4
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`

const partsKey = (p: ProcessRow) => `proc:${programOf(p)}`

/**
 * The programs, the largest first, but for the open ones: each keeps the place
 * it had when it opened, so that what the person reads does not move under a
 * new reading. `held` keeps these places from one drawing to the next.
 */
export const ranked = (rows: readonly ProcessRow[], by: SortBy, isOpen: IsOpen, held: Map<string, number>): ProcessRow[] => {
  const list = [...rows].sort((a, b) => amountOf(b, by) - amountOf(a, by))
  for (const key of held.keys()) if (!isOpen(key)) held.delete(key)
  const placeOf = (p: ProcessRow) => held.get(partsKey(p))
  const out = list.filter(p => placeOf(p) === undefined)
  for (const p of list.filter(p => placeOf(p) !== undefined).sort((a, b) => placeOf(a)! - placeOf(b)!)) out.splice(placeOf(p)!, 0, p)
  out.forEach((p, i) => isOpen(partsKey(p)) && held.set(partsKey(p), i))
  return out
}

function processes(rows: readonly ProcessRow[], { by, isOpen, held, ask, asking }: MachineUi, sessionId: string | null) {
  const amount = (p: ProcessRow) => amountOf(p, by)
  const words = (p: { cpu: number; memoryMib: number }) => amountText(p, by)
  const isMine = (p: ProcessRow) => sessionId !== null && p.sessionId === sessionId
  const nameOf = (p: ProcessRow) => (isMine(p) ? 'This session' : p.name)
  const list = ranked(rows, by, key => isOpen(key) || key === `proc:${asking}`, held)
  const most = Math.max(...list.map(amount)) || 1
  const processCount = (n: number) => (n > 1 ? `<small>${plural(n, 'process', 'processes')}</small>` : '')
  const part = (p: ProcessRow, x: ProcessRow['parts'][number]) => {
    const inner = `<span></span><span class="el">${esc(x.name)}${processCount(x.count)}</span><span></span><span>${words(x)}</span>`
    const program = programOf(p)
    return `<div class="pr sub akw" data-f="pt-${esc(program)}-${esc(x.name)}">${inner}${x.isRest ? '' : askButton({ program, part: x.name }, `${x.name}, ${nameOf(p)}`, ask, 'in-pr')}</div>`
  }
  const line = (p: ProcessRow) => {
    const cls = `pr${isMine(p) ? ' mine' : ''}`
    const inner = `${icon(p.kind === 'agent' ? 'bot' : 'app-window', 14)}<span class="el">${esc(nameOf(p))}${processCount(p.count)}</span>${meter((amount(p) / most) * 100, `var(--${by === 'cpu' ? 's1' : 's2'})`)}<span>${words(p)}</span>`
    const program = programOf(p)
    const key = partsKey(p)
    const parts = [...p.parts].sort((a, b) => amountOf(b, by) - amountOf(a, by))
    const row = p.parts.length < 2 ? `<div class="${cls}" data-f="pr-${esc(program)}">${inner}</div>` : fold(isOpen(key), key, inner, `<div class="prts" data-f="of-${esc(key)}">${parts.map(x => part(p, x)).join('')}</div>`, cls)
    return `<div class="akw" data-f="w-${esc(program)}">${row}${askButton({ program }, nameOf(p), ask, 'in-pr')}</div>`
  }
  const at = list.findIndex(isMine)
  const rest = list.slice(TOP).filter(p => !isMine(p))
  const body =
    `<div class="srt">${choice([['cpu', 'CPU'], ['mem', 'Memory']], by, 'by', 'Sort by')}</div>${list.slice(0, TOP).map(line).join('')}` +
    (rest.length ? fold(isOpen('procs-more'), 'procs-more', `${rest.length} more${chevron}`, `<div class="more">${rest.map(line).join('')}</div>`, 'fin') : '') +
    (at >= TOP ? `<div class="rk">${ordinal(at + 1)} of ${list.length}</div>${line(list[at]!)}` : '')
  const open = isOpen('g-procs', true)
  return group(open, 'procs', 'What uses it', null, open || !list[0] ? '' : `${esc(nameOf(list[0]))} ${words(list[0])}`, body)
}

export type MachineUi = {
  isOpen: IsOpen
  tile: Domain | null
  by: SortBy
  /** The places of the open programs, kept by `ranked`; emptied when the order asked for changes. */
  held: Map<string, number>
  ask: AskUi
  /** The program whose question is open, by its key: it keeps its place too. */
  asking: string | null
}

export const machineTab = (live: Live, metrics: readonly Metric[], ui: MachineUi) => {
  if (!live.machine) return empty('No reading yet', 'The first one takes a few seconds.')
  let tiles = ''
  for (let i = 0; i < metrics.length; i += 2) {
    const pair = metrics.slice(i, i + 2)
    const open = pair.find(m => m.id === ui.tile)
    tiles += pair.map(m => tile(m, m === open, pair.length === 1, ui.ask)).join('') + (open ? detail(open, ui.ask) : '')
  }
  return `<div class="tls">${tiles}</div>${live.processes?.length ? processes(live.processes, ui, live.session?.sessionId ?? null) : ''}`
}
