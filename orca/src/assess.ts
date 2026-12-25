// What a reading of the machine says about its health: each domain's level and
// why, in words. Pure, so the tests cover it. The thresholds are a first guess,
// to tune on real use.

import type { Machine, Series } from './model'

export type Level = 'ok' | 'warn' | 'error'
export type Domain = 'cpu' | 'mem' | 'gpu' | 'net' | 'disk'
export type Alert = { level: Exclude<Level, 'ok'>; text: string }
export type Assessment = Record<Domain, { level: Level; alerts: Alert[] }>

// Pressure: the share of the last 10 s during which some task waited (`some`),
// or every task did (`full`). Above these `some` warns; any `full` is an error.
const PRESSURE_SOME = { cpu: 20, memory: 10, io: 20 }
const RAM = { warn: 85, error: 95 }
const FS = { warn: 90, error: 95 }
const GPU_MEMORY_WARN = 90
// Close to where a chip slows down to cool, 95 to 100 °C.
const HOT = { warn: 90, error: 95 }
const DISK_HOT = 70
// The CPU busy over the last readings, not a single spike.
const CPU_BUSY = 90
const CPU_BUSY_MS = 30_000
// At or under this the Wi-Fi drops its rate and starts losing packets.
const WEAK_WIFI = -75

/** Used part of a size, 0 to 100. */
export const usedPct = (total: number, available: number) => (total > 0 ? Math.round(((total - available) / total) * 100) : 0)

const from = (value: number, at: { warn: number; error: number }, text: string): Alert[] =>
  value >= at.error ? [{ level: 'error', text }] : value >= at.warn ? [{ level: 'warn', text }] : []

const pressure = (p: { some?: number; full?: number } | undefined, someAt: number, what: string): Alert[] => {
  if ((p?.full ?? 0) > 0) return [{ level: 'error', text: `Stalled on ${what} ${p!.full}% of the time` }]
  if ((p?.some ?? 0) >= someAt) return [{ level: 'warn', text: `Waits on ${what} ${p!.some}% of the time` }]
  return []
}

const hot = (temp: number | undefined, what: string) => (temp === undefined ? [] : from(temp, HOT, `${what} at ${temp} °C, close to throttling`))

const isBusy = (s: Series) => {
  const end = s.at.at(-1) ?? 0
  const recent = s.cpu.filter((_, i) => end - s.at[i]! <= CPU_BUSY_MS)
  return s.at.length > recent.length && recent.every(u => u >= CPU_BUSY)
}

/**
 * Where the network stands: the link, the gateway, then the internet beyond it.
 * The first that fails names the culprit: the Wi-Fi or cable, or the provider.
 */
const diagnose = (m: Machine): Alert | null => {
  const up = m.network.interfaces.find(i => i.link === 'up')
  if (!up) return { level: 'error', text: 'No link: check the Wi-Fi or the cable' }
  const { gateway, internet } = m.network.probes ?? {}
  const medium = up.kind === 'wifi' ? 'Wi-Fi' : 'cable'
  const isDead = (p: typeof gateway) => p !== undefined && (p.rtt_ms === undefined || p.loss >= 100)
  if (isDead(gateway)) return { level: 'error', text: `The gateway does not answer: check the ${medium}` }
  if (isDead(internet)) return { level: 'error', text: gateway ? 'No internet, but the gateway answers: the provider' : 'No internet' }
  if (gateway && gateway.loss > 0) return { level: gateway.loss >= 50 ? 'error' : 'warn', text: `The gateway loses ${gateway.loss}% of packets: check the ${medium}` }
  if (internet && internet.loss > 0) return { level: internet.loss >= 50 ? 'error' : 'warn', text: `The internet loses ${internet.loss}% of packets` }
  const signal = up.wifi?.signal_dbm
  return signal !== undefined && signal <= WEAK_WIFI ? { level: 'warn', text: `Weak Wi-Fi, ${signal} dBm` } : null
}

/** Each domain's level and its alerts, worst first. */
export const assess = (m: Machine, series: Series): Assessment => {
  const { total_mib: total, available_mib: available } = m.memory
  const used = total !== undefined && available !== undefined ? usedPct(total, available) : null
  const network = diagnose(m)
  const alerts: Record<Domain, Alert[]> = {
    cpu: [...pressure(m.pressure?.cpu, PRESSURE_SOME.cpu, 'CPU'), ...hot(m.cpu.temp_c, 'CPU'), ...(isBusy(series) ? [{ level: 'warn' as const, text: `Over ${CPU_BUSY}% for ${CPU_BUSY_MS / 1000} s` }] : [])],
    mem: [...pressure(m.pressure?.memory, PRESSURE_SOME.memory, 'memory'), ...(used === null ? [] : from(used, RAM, `${used}% used`))],
    gpu: m.gpus.flatMap(g => {
      const shared = g.gtt_total_mib ? Math.round(((g.gtt_used_mib ?? 0) / g.gtt_total_mib) * 100) : 0
      return [...hot(g.temp_c, 'GPU'), ...(shared >= GPU_MEMORY_WARN ? [{ level: 'warn' as const, text: `GPU memory ${shared}% used` }] : [])]
    }),
    net: network ? [network] : [],
    disk: [
      ...pressure(m.pressure?.io, PRESSURE_SOME.io, 'disk'),
      ...m.filesystems.flatMap(f => from(usedPct(f.total_mib, f.available_mib), FS, `${f.mount} is ${usedPct(f.total_mib, f.available_mib)}% full`)),
      ...m.disks.flatMap(d => ((d.temp_c ?? 0) >= DISK_HOT ? [{ level: 'warn' as const, text: `${d.name} at ${d.temp_c} °C` }] : [])),
    ],
  }
  const judged = (domain: Domain) => {
    const sorted = [...alerts[domain]].sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error'))
    return { level: sorted[0]?.level ?? ('ok' as const), alerts: sorted }
  }
  return { cpu: judged('cpu'), mem: judged('mem'), gpu: judged('gpu'), net: judged('net'), disk: judged('disk') }
}
