// What Windows says of the machine. Everything but the processor goes through
// PowerShell, which takes half a second to start: one session stays open for
// every reading, and they come less often than on Linux.

import * as si from '../../../vendor/systeminformation/lib/index.js'
import { powerShell } from '../../../vendor/systeminformation/lib/util.js'
import type { Machine } from '../../model'
import type { Platform } from '../machine'
import { poll } from './poll'
import { createRates, tenth } from './units'

const EVERY_MS = 5_000

let holders = 0
/** Keeps the shared PowerShell session open until released. */
export const holdPowerShell = () => {
  if (holders++ === 0) si.powerShellStart()
  return () => {
    if (--holders === 0) si.powerShellRelease()
  }
}

const DISKS = 'Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk | Select-Object Name,DiskReadBytesPersec,DiskWriteBytesPersec | ConvertTo-Json -Compress'
// The package's own reading never comes back on a machine without a default route.
const GATEWAY = "(Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1).NextHop"

type RawDisk = { Name: string; DiskReadBytesPersec: number; DiskWriteBytesPersec: number }

/** Bytes read and written since boot per physical disk, named by its letters (`0 C: D:` becomes `C: D:`), else by its number. */
export const diskCounters = (json: string): { name: string; bytes: number[] }[] => {
  const parsed: RawDisk | RawDisk[] = JSON.parse(json)
  return [parsed]
    .flat()
    .filter(d => d.Name !== '_Total')
    .map(d => ({ name: d.Name.replace(/^\d+ (?=\S)/, ''), bytes: [d.DiskReadBytesPersec, d.DiskWriteBytesPersec] }))
}

type Nic = Pick<si.Systeminformation.NetworkInterfacesData, 'iface' | 'type' | 'operstate' | 'internal' | 'virtual'>
type Stats = Pick<si.Systeminformation.NetworkStatsData, 'iface' | 'rx_sec' | 'tx_sec'>
type Wifi = Pick<si.Systeminformation.WifiConnectionData, 'iface' | 'signalLevel' | 'txRate'>

export const physicalNics = <T extends Nic>(nics: readonly T[]) => nics.filter(n => !n.internal && !n.virtual && (n.type === 'wired' || n.type === 'wireless'))

export const interfacesOf = (nics: readonly Nic[], stats: readonly Stats[], wifi: readonly Wifi[]): Machine['network']['interfaces'] =>
  nics.map(nic => {
    // The package gives null, not a rate, at the first reading.
    const rate = stats.find(s => s.iface === nic.iface)
    const kibPerSecond = (bytes: number | null | undefined) => (typeof bytes === 'number' ? tenth(bytes / 1024) : undefined)
    const link = wifi.find(w => w.iface === nic.iface)
    return {
      name: nic.iface,
      kind: nic.type === 'wireless' ? 'wifi' : 'ethernet',
      link: nic.operstate,
      rx_kib_s: kibPerSecond(rate?.rx_sec),
      tx_kib_s: kibPerSecond(rate?.tx_sec),
      ...(link ? { wifi: { signal_dbm: link.signalLevel ?? undefined, tx_mbit_s: link.txRate ?? undefined } } : {}),
    }
  })

export const gpusOf = (controllers: readonly si.Systeminformation.GraphicsControllerData[]): Machine['gpus'] =>
  controllers.map((c, i) => ({
    id: c.busAddress || String(i),
    name: c.name ?? c.model,
    usage: c.utilizationGpu,
    temp_c: c.temperatureGpu,
    vram_used_mib: c.memoryUsed,
    vram_total_mib: c.memoryTotal ?? c.vram ?? undefined,
  }))

export const createWindows = (): Platform => {
  const release = holdPowerShell()
  const rates = createRates()
  const memory = poll(() => si.mem(), EVERY_MS)
  const disks = poll(async () => {
    const counters = diskCounters(await powerShell(DISKS))
    const now = Date.now()
    return counters.map(({ name, bytes }) => {
      const rate = rates(name, bytes, now)
      return { name, read_kib_s: rate?.[0], write_kib_s: rate?.[1] }
    })
  }, EVERY_MS)
  const wifi = poll(() => si.wifiConnections(), 15_000)
  const interfaces = poll(async () => {
    const nics = physicalNics([await si.networkInterfaces(false)].flat())
    const stats = nics.length ? await si.networkStats(nics.map(n => n.iface).join(',')) : []
    return interfacesOf(nics, stats, wifi.value() ?? [])
  }, EVERY_MS)
  // Only NVIDIA's own tool gives readings that change: the others are asked once.
  let controllers: si.Systeminformation.GraphicsControllerData[] | undefined
  const gpus = poll(async () => {
    if (!controllers || controllers.some(c => c.utilizationGpu !== undefined)) controllers = (await si.graphics()).controllers
    return gpusOf(controllers)
  }, 10_000)
  return {
    memory: memory.value,
    gpus: gpus.value,
    disks: disks.value,
    interfaces: interfaces.value,
    pressure: () => undefined,
    gateway: async () => (await powerShell(GATEWAY)).trim(),
    stop: () => {
      for (const p of [memory, disks, wifi, interfaces, gpus]) p.stop()
      release()
    },
  }
}
