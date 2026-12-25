// The processor's use, from Node's own counters: the package starts three
// processes for each reading of it.

import { cpus, loadavg } from 'node:os'

import type { Machine } from '../../model'
import { tenth } from './units'

export type CpuTimes = ReturnType<typeof cpus>[number]['times']

const busyAndTotal = ({ user, nice, sys, irq, idle }: CpuTimes) => {
  const busy = user + nice + sys + irq
  return { busy, total: busy + idle }
}

/** Use of each core and of them all between two readings, percent. */
export const cpuUsage = (before: readonly CpuTimes[], now: readonly CpuTimes[]): { usage?: number; cores?: number[] } => {
  if (before.length !== now.length) return {}
  const deltas = now.map((times, i) => {
    const a = busyAndTotal(before[i]!)
    const b = busyAndTotal(times)
    return { busy: Math.max(0, b.busy - a.busy), total: Math.max(0, b.total - a.total) }
  })
  const percent = (busy: number, total: number) => (total > 0 ? tenth((100 * busy) / total) : 0)
  const total = deltas.reduce((sum, d) => sum + d.total, 0)
  if (total === 0) return {}
  return { usage: percent(deltas.reduce((sum, d) => sum + d.busy, 0), total), cores: deltas.map(d => percent(d.busy, d.total)) }
}

export const createCpu = () => {
  let before = cpus().map(c => c.times)
  return (): Machine['cpu'] => {
    const now = cpus().map(c => c.times)
    const usage = cpuUsage(before, now)
    before = now
    // Windows has no load average: Node gives zeros there.
    return { ...usage, ...(process.platform === 'win32' ? {} : { load: loadavg().map(l => Math.round(l * 100) / 100) }) }
  }
}
