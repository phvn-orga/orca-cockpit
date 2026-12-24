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

/**
 * Every process, as the package reads them. It asks in a command of two lines,
 * which the session only runs once an empty line follows: without one, neither
 * this command nor any later one is ever answered.
 */
export const readProcesses = async () => {
  const asked = si.processes()
  // The package writes its command within the current tick.
  setImmediate(() => void powerShell(''))
  return (await asked).list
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

// The package keeps one adapter for each hardware address, which a virtual
// one can share with the card it runs on, and gives no rate for a name with a
// space (`Ethernet 2`).
const NICS =
  '@{ adapters = @(Get-NetAdapter -Physical | Select-Object Name,NdisPhysicalMedium,InterfaceOperationalStatus); counters = @(Get-NetAdapterStatistics | Select-Object Name,ReceivedBytes,SentBytes) } | ConvertTo-Json -Compress -Depth 3'

type RawNics = {
  adapters: { Name: string; NdisPhysicalMedium: number; InterfaceOperationalStatus: number }[]
  counters: { Name: string; ReceivedBytes: number; SentBytes: number }[]
}

/** Windows' numbers for what an adapter runs on: 1 and 9 are Wi-Fi, 10 is Bluetooth. */
const WIFI = [1, 9]
const BLUETOOTH = 10

/** The physical network adapters, with their bytes received and sent since boot: none for one that is off. */
export const nicCounters = (json: string) => {
  const { adapters, counters }: RawNics = JSON.parse(json)
  return adapters
    .filter(a => a.NdisPhysicalMedium !== BLUETOOTH)
    .map(a => {
      const c = counters.find(c => c.Name === a.Name)
      return {
        name: a.Name,
        kind: WIFI.includes(a.NdisPhysicalMedium) ? ('wifi' as const) : ('ethernet' as const),
        link: a.InterfaceOperationalStatus === 1 ? 'up' : 'down',
        bytes: c && [c.ReceivedBytes, c.SentBytes],
      }
    })
}

type Wifi = Pick<si.Systeminformation.WifiConnectionData, 'iface' | 'signalLevel' | 'txRate'>

export const wifiOf = (connections: readonly Wifi[], name: string): Machine['network']['interfaces'][number]['wifi'] => {
  const link = connections.find(w => w.iface === name)
  return link && { signal_dbm: link.signalLevel ?? undefined, tx_mbit_s: link.txRate ?? undefined }
}

export const gpusOf = (controllers: readonly si.Systeminformation.GraphicsControllerData[]): Machine['gpus'] =>
  controllers.map((c, i) => ({
    id: c.busAddress || String(i),
    name: c.name ?? c.model,
    usage: c.utilizationGpu,
    temp_c: c.temperatureGpu,
    vram_used_mib: c.memoryUsed,
    // A virtual machine's card says 0.
    vram_total_mib: c.memoryTotal ?? (c.vram || undefined),
  }))

export const createWindows = (): Platform => {
  const release = holdPowerShell()
  const rates = createRates()
  const memory = poll(() => si.mem(), EVERY_MS)
  const disks = poll(async () => {
    const counters = diskCounters(await powerShell(DISKS))
    const now = Date.now()
    return counters.map(({ name, bytes }) => {
      const rate = rates(`disk ${name}`, bytes, now)
      return { name, read_kib_s: rate?.[0], write_kib_s: rate?.[1] }
    })
  }, EVERY_MS)
  const wifi = poll(() => si.wifiConnections(), 15_000)
  const interfaces = poll(async () => {
    const nics = nicCounters(await powerShell(NICS))
    const now = Date.now()
    return nics.map(({ bytes, ...nic }) => {
      const rate = bytes && rates(`net ${nic.name}`, bytes, now)
      const link = wifiOf(wifi.value() ?? [], nic.name)
      return { ...nic, rx_kib_s: rate?.[0], tx_kib_s: rate?.[1], ...(link ? { wifi: link } : {}) }
    })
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
