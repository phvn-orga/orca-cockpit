// What the Machine tab says of each domain of the machine: its reading, its
// alerts, its measures and its curve, in words. The panel draws it, the worker
// tells it to the agent asked about it. Plain text, for the view to escape.

import { assess, usedPct } from './assess'
import type { Domain } from './assess'
import { ago, partOf, rate, size, spent } from './format'
import type { IconName } from './icons'
import type { Machine, Series } from './model'
import { scaleOver } from './spark'
import type { Curve, Point } from './spark'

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
    add('gpu', 'GPU', 'monitor', 's3', { value: String(Math.round(g.usage)), unit: '%', sub: celsius(g.temp_c) ?? '', bars, facts: facts(['Model', g.name || null]) }, s.gpu, '%')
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
    const bars = m.filesystems.map(f => ({ name: f.mount, text: partOf(f.total_mib - f.available_mib, f.total_mib), percent: pct(f) }))
    const unit = isFast ? 'MiB/s' : 'KiB/s'
    add('disk', 'Disk', 'hard-drive', 's4', { value: String(pct(root)), unit: '%', sub: `${size(root.available_mib)} free`, bars, facts: facts(['Read', sum('read_kib_s')], ['Write', sum('write_kib_s')]) }, isFast ? s.disk.map(v => v / 1024) : s.disk, unit, `Read and write, ${unit}`)
  }
  const readAt = s.at.at(-1)
  return readAt !== undefined && now - readAt > OLD_MS ? out.map(x => ({ ...x, sub: `Read ${ago(now - readAt)}` })) : out
}
