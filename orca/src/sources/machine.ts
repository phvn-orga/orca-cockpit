// The machine's readings, one every two seconds. What is cheap is read each
// time; temperatures, filesystems, Wi-Fi and probes are read on their own pace
// and the last value is given again.

import * as si from '../../vendor/systeminformation/lib/index.js'
import type { Machine } from '../model'
import { createCpu } from './machine/cpu'
import { createLinux } from './machine/linux'
import { attempt, poll } from './machine/poll'
import { pollProbes } from './machine/probes'
import { mib } from './machine/units'
import { createWindows } from './machine/windows'

const EVERY_MS = 2_000

type Reader<T> = () => T | undefined | Promise<T | undefined>

/** What each system reads its own way. A reader that throws leaves its field absent. */
export type Platform = {
  memory: Reader<si.Systeminformation.MemData>
  gpus: Reader<Machine['gpus']>
  disks: Reader<Machine['disks']>
  interfaces: Reader<Machine['network']['interfaces']>
  pressure: Reader<NonNullable<Machine['pressure']>>
  /** The default gateway's address, '' when there is none. */
  gateway: () => Promise<string>
  stop(): void
}

type Filesystem = Pick<si.Systeminformation.FsSizeData, 'fs' | 'mount' | 'size' | 'available' | 'rw'>

/** The filesystems that hold the person's files: on a disk, writable, once each, without the ones that boot the machine. */
export const filesystemsOf = (all: readonly Filesystem[]): Machine['filesystems'] => {
  const seen = new Set<string>()
  return all
    .filter(f => f.rw !== false && (f.fs.startsWith('/dev/') || f.fs === f.mount || f.mount === '/') && !/^\/boot(\/|$)/.test(f.mount))
    .filter(f => !seen.has(f.fs) && seen.add(f.fs))
    .map(f => ({ mount: f.mount, total_mib: mib(f.size), available_mib: mib(f.available) }))
}

const memoryOf = (m: si.Systeminformation.MemData): Machine['memory'] => ({
  total_mib: mib(m.total),
  available_mib: mib(m.available),
  swap_total_mib: mib(m.swaptotal),
  swap_used_mib: mib(m.swapused),
})

export const startMachine = (emit: (m: Machine) => void): (() => void) => {
  const platform = process.platform === 'win32' ? createWindows() : createLinux()
  const cpu = createCpu()
  const temperature = poll(async () => (await si.cpuTemperature()).main ?? undefined, 15_000)
  const filesystems = poll(async () => filesystemsOf(await si.fsSize()), 60_000)
  const probes = pollProbes(platform.gateway)
  let timer: ReturnType<typeof setTimeout> | undefined
  let isStopped = false

  const tick = async () => {
    timer = setTimeout(tick, EVERY_MS)
    const [memory, gpus, disks, interfaces, pressure] = await Promise.all([
      attempt(platform.memory),
      attempt(platform.gpus),
      attempt(platform.disks),
      attempt(platform.interfaces),
      attempt(platform.pressure),
    ])
    if (isStopped) return
    emit({
      cpu: { ...cpu(), temp_c: temperature.value() },
      memory: memory ? memoryOf(memory) : {},
      gpus: gpus ?? [],
      disks: disks ?? [],
      filesystems: filesystems.value() ?? [],
      network: { interfaces: interfaces ?? [], probes: probes.value() },
      pressure,
    })
  }
  // The processor's use is counted between two readings.
  timer = setTimeout(tick, EVERY_MS)

  return () => {
    isStopped = true
    clearTimeout(timer)
    for (const source of [temperature, filesystems, probes, platform]) source.stop()
  }
}
