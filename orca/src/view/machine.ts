// The Machine tab: one tile per domain, which unfolds on its chart and detail,
// then the programs that use it most. HTML text only.

import { assess, usedPct } from '../assess'
import type { Domain } from '../assess'
import { ago, esc, partOf, plural, rate, size, spent } from '../format'
import { icon } from '../icons'
import type { IconName } from '../icons'
import type { Live, Machine, ProcessRow, Series } from '../model'
import { chart, scaleOver, spark } from '../spark'
import type { Curve, Point } from '../spark'
import { choice, chevron, empty, fold, group, meter, tip } from '../ui'
import type { IsOpen } from '../ui'

export type Metric = {
  id: Domain
  name: string
  icon: IconName
  color: string
  /** The reading in the tile's corner and its unit; a dash when nothing answered. */
  value: string
  unit: string
  sub: string
  /** Why it is not well, worst first; empty when it is. */
  alerts: string[]
  curve: Curve
  cores?: number[]
  bars?: { name: string; text: string; percent: number }[]
  facts: [name: string, value: string][]
}

export type SortBy = 'cpu' | 'mem'

const signalOf = (dbm: number) => (dbm >= -55 ? 'Excellent' : dbm >= -67 ? 'Good' : dbm >= -75 ? 'Fair' : 'Weak')
const minus = (n: number) => String(n).replace('-', '−')
const isGiven = (f: readonly [string, string | null]): f is [string, string] => f[1] !== null
const facts = (...list: [string, string | null][]) => list.filter(isGiven)

const curveOf = (name: string, s: Series, values: readonly (number | null)[], color: string, unit: string, caption?: string): Curve => {
  const start = s.at[0] ?? 0
  const end = s.at.at(-1) ?? 0
  const points: Point[] = s.at.map((at, i) => [end > start ? (at - start) / (end - start) : 1, values[i] ?? null])
  const highest = Math.max(0, ...values.filter((v): v is number => v !== null))
  return {
    label: `${name} over the last ${spent(end - start)}`,
    points,
    max: unit === '%' && highest > 60 ? 100 : Math.max(unit === '%' ? 20 : 1, scaleOver(highest)),
    color,
    ends: [`${spent(end - start)} ago`, 'Now'],
    caption,
    say: (value, x) => {
      const back = (1 - x) * (end - start)
      return `${unit === '%' || unit === 'ms' ? Math.round(value) : value.toFixed(1)}${unit === '%' ? '' : ' '}${unit}, ${back < 1000 ? 'now' : `${spent(back)} ago`}`
    },
  }
}

/** Older than this, a reading says its age. */
const OLD_MS = 60_000

/** The tiles the machine can fill. A domain it does not report has none. */
export const metricsOf = (m: Machine, s: Series, now: number): Metric[] => {
  const health = assess(m, s)
  const out: Metric[] = []
  const add = (id: Domain, name: string, ic: IconName, series: string, metric: Pick<Metric, 'value' | 'unit' | 'sub' | 'facts' | 'cores' | 'bars'>, values: readonly (number | null)[], unit: string, caption?: string) => {
    const alerts = health[id].alerts.map(a => a.text)
    const color = `var(--${series})`
    out.push({ id, name, icon: ic, color, alerts, curve: curveOf(caption ?? name, s, values, alerts.length ? 'var(--warni)' : color, unit, caption), ...metric })
  }
  const share = (n: number | undefined) => (n === undefined ? null : `${n}%`)
  const celsius = (n: number | undefined) => (n === undefined ? null : `${n} °C`)

  if (m.cpu.usage !== undefined) {
    const sub = m.cpu.cores?.length ? `${m.cpu.cores.length} cores` : (celsius(m.cpu.temp_c) ?? '')
    const detail = facts(['Load', m.cpu.load?.join(', ') || null], ['Temperature', celsius(m.cpu.temp_c)], ['Pressure', share(m.pressure?.cpu?.some)])
    add('cpu', 'CPU', 'cpu', 's1', { value: String(Math.round(m.cpu.usage)), unit: '%', sub, cores: m.cpu.cores, facts: detail }, s.cpu, '%')
  }

  const { total_mib: total, available_mib: available, swap_total_mib: swap, swap_used_mib: swapUsed } = m.memory
  if (total !== undefined && available !== undefined) {
    const used = total - available
    const bars = [{ name: 'Used', text: partOf(used, total), percent: (used / total) * 100 }]
    if (swap && swapUsed !== undefined) bars.push({ name: 'Swap', text: partOf(swapUsed, swap), percent: (swapUsed / swap) * 100 })
    add('mem', 'Memory', 'memory-stick', 's2', { value: String(usedPct(total, available)), unit: '%', sub: partOf(used, total), bars, facts: facts(['Available', size(available)], ['Pressure', share(m.pressure?.memory?.some)]) }, s.ram, '%')
  }

  const g = m.gpus[0]
  if (g?.usage !== undefined) {
    const memory = (name: string, used: number | undefined, of: number | undefined) => (of && used !== undefined ? [{ name, text: partOf(used, of), percent: (used / of) * 100 }] : [])
    const bars = [...memory('Video memory', g.vram_used_mib, g.vram_total_mib), ...memory('Shared memory', g.gtt_used_mib, g.gtt_total_mib)]
    add('gpu', 'GPU', 'monitor', 's3', { value: String(Math.round(g.usage)), unit: '%', sub: celsius(g.temp_c) ?? '', bars, facts: facts(['Model', g.name ? esc(g.name) : null]) }, s.gpu, '%')
  }

  const up = m.network.interfaces.find(i => i.link === 'up')
  if (m.network.interfaces.length) {
    const { gateway, internet } = m.network.probes ?? {}
    const probe = (p: typeof gateway) => (p ? (p.rtt_ms === undefined ? 'No answer' : `${Math.round(p.rtt_ms)} ms, ${p.loss}% loss`) : null)
    const signal = up?.wifi?.signal_dbm
    const link = up?.wifi?.rx_mbit_s
    const flow = (n: number | undefined) => (n === undefined ? null : rate(n))
    add(
      'net',
      'Network',
      'wifi',
      's5',
      {
        value: internet?.rtt_ms === undefined ? '–' : String(Math.round(internet.rtt_ms)),
        unit: internet?.rtt_ms === undefined ? '' : 'ms',
        sub: !up ? 'No link' : signal !== undefined ? `${minus(signal)} dBm` : up.kind === 'wifi' ? 'Wi-Fi' : 'Ethernet',
        facts: facts(
          ['Gateway', probe(gateway)],
          ['Internet', probe(internet)],
          ['Signal', signal === undefined ? null : signalOf(signal)],
          ['Link', link === undefined ? null : link >= 1000 ? `${(link / 1000).toFixed(1)} Gbit/s` : `${Math.round(link)} Mbit/s`],
          ['Download', flow(up?.rx_kib_s)],
          ['Upload', flow(up?.tx_kib_s)],
        ),
      },
      s.ping,
      'ms',
    )
  }

  const pct = (f: Machine['filesystems'][number]) => usedPct(f.total_mib, f.available_mib)
  const fullest = [...m.filesystems].sort((a, b) => pct(b) - pct(a))[0]
  // The system's own volume, unless another one is what needs a look.
  const root = health.disk.level === 'ok' ? (m.filesystems.find(f => f.mount === '/') ?? m.filesystems[0]) : fullest
  if (root) {
    const sum = (key: 'read_kib_s' | 'write_kib_s') => (m.disks.some(d => d[key] !== undefined) ? rate(m.disks.reduce((n, d) => n + (d[key] ?? 0), 0)) : null)
    const isFast = s.disk.some(v => v >= 1000)
    const bars = m.filesystems.map(f => ({ name: esc(f.mount), text: partOf(f.total_mib - f.available_mib, f.total_mib), percent: pct(f) }))
    const unit = isFast ? 'MiB/s' : 'KiB/s'
    add('disk', 'Disk', 'hard-drive', 's4', { value: String(pct(root)), unit: '%', sub: `${size(root.available_mib)} free`, bars, facts: facts(['Read', sum('read_kib_s')], ['Write', sum('write_kib_s')]) }, isFast ? s.disk.map(v => v / 1024) : s.disk, unit, `Read and write, ${unit}`)
  }
  const readAt = s.at.at(-1)
  return readAt !== undefined && now - readAt > OLD_MS ? out.map(x => ({ ...x, sub: `Read ${ago(now - readAt)}` })) : out
}

/** How many readings a tile's small curve covers. */
const SPARK_READINGS = 60

const tile = (m: Metric, isOpen: boolean, isWide: boolean) => {
  const isWell = !m.alerts.length
  const curve = isOpen ? '' : spark(m.curve.points.slice(-SPARK_READINGS).map(([, v], i, l) => [i / (l.length - 1 || 1), v]), m.curve.color)
  return (
    `<button class="tl${isWide ? ' w' : ''}" data-tile="${m.id}" data-f="tl-${m.id}" aria-expanded="${isOpen}" style="--c:${isWell ? m.color : 'var(--warni)'}${isWell ? '' : ';--vc:var(--warn)'}"${isWell ? '' : ` ${tip(m.alerts.join('. '))}`}>` +
    `<span class="t1">${icon(isWell ? m.icon : 'triangle-alert', 14)}${m.name}<b>${m.value}<i>${m.unit}</i></b></span><span class="t2"><small>${m.sub}</small>${curve || '<span></span>'}</span></button>`
  )
}

const detail = (m: Metric) =>
  `<div class="md-d" data-body="${m.id}" style="--c:${m.color}">${m.alerts.map(a => `<p class="why">${icon('triangle-alert', 13)}${esc(a)}</p>`).join('')}${chart(m.id, m.curve)}` +
  (m.cores?.length ? `<div class="crs" role="img" aria-label="Load of each core, in percent: ${m.cores.map(Math.round).join(', ')}">${m.cores.map((c, i) => `<i style="--h:${c}%" ${tip(`Core ${i + 1}: ${Math.round(c)}%`)}></i>`).join('')}</div>` : '') +
  (m.bars?.length ? `<div class="brs">${m.bars.map(b => `<div><span><span class="el">${b.name}</span><b>${b.text}</b></span>${meter(b.percent, b.percent >= 90 ? 'var(--warni)' : '')}</div>`).join('')}</div>` : '') +
  (m.facts.length ? `<div class="fa">${m.facts.map(([n, v]) => `<div>${n}<b class="el">${v}</b></div>`).join('')}</div>` : '') +
  '</div>'

/** How many programs show before "more". */
const TOP = 4
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`

const amountOf = (p: { cpu: number; memoryMib: number }, by: SortBy) => (by === 'cpu' ? p.cpu : p.memoryMib)
/** What names a program from one reading to the next: a terminal stays, its title changes. */
const programOf = (p: ProcessRow) => `${p.kind}:${p.terminalId ?? p.sessionId ?? p.name}`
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

function processes(rows: readonly ProcessRow[], { by, isOpen, held }: MachineUi, sessionId: string | null) {
  const amount = (p: ProcessRow) => amountOf(p, by)
  const words = (p: { cpu: number; memoryMib: number }) => (by === 'cpu' ? `${p.cpu.toFixed(1)}%` : size(p.memoryMib))
  const isMine = (p: ProcessRow) => sessionId !== null && p.sessionId === sessionId
  const nameOf = (p: ProcessRow) => (isMine(p) ? 'This session' : p.name)
  const list = ranked(rows, by, isOpen, held)
  const most = Math.max(...list.map(amount)) || 1
  const processCount = (n: number) => (n > 1 ? `<small>${plural(n, 'process', 'processes')}</small>` : '')
  const part = (p: ProcessRow['parts'][number]) => `<div class="pr sub"><span></span><span class="el">${esc(p.name)}${processCount(p.count)}</span><span></span><span>${words(p)}</span></div>`
  const line = (p: ProcessRow) => {
    const cls = `pr${isMine(p) ? ' mine' : ''}`
    const inner = `${icon(p.kind === 'agent' ? 'bot' : 'app-window', 14)}<span class="el">${esc(nameOf(p))}${processCount(p.count)}</span>${meter((amount(p) / most) * 100, `var(--${by === 'cpu' ? 's1' : 's2'})`)}<span>${words(p)}</span>`
    if (p.parts.length < 2) return `<div class="${cls}" data-f="pr-${esc(programOf(p))}">${inner}</div>`
    const key = partsKey(p)
    const parts = [...p.parts].sort((a, b) => amountOf(b, by) - amountOf(a, by))
    return fold(isOpen(key), key, inner, `<div class="prts" data-f="of-${esc(key)}">${parts.map(part).join('')}</div>`, cls)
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
}

export const machineTab = (live: Live, metrics: readonly Metric[], ui: MachineUi) => {
  if (!live.machine) return empty('No reading yet', 'The first one takes a few seconds.')
  let tiles = ''
  for (let i = 0; i < metrics.length; i += 2) {
    const pair = metrics.slice(i, i + 2)
    const open = pair.find(m => m.id === ui.tile)
    tiles += pair.map(m => tile(m, m === open, pair.length === 1)).join('') + (open ? detail(open) : '')
  }
  return `<div class="tls">${tiles}</div>${live.processes?.length ? processes(live.processes, ui, live.session?.sessionId ?? null) : ''}`
}
