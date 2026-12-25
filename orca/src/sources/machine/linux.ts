// What Linux says of the machine in /proc and /sys. The package reads the
// same files through a shell, several processes a reading, which is too much
// every two seconds; it only names the graphics cards and reads NVIDIA's.

import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { basename } from 'node:path'

import * as si from '../../../vendor/systeminformation/lib/index.js'
import type { Machine } from '../../model'
import { runCli } from '../../run'
import type { Platform } from '../machine'
import { poll } from './poll'
import { createRates, mib } from './units'

type Interface = Machine['network']['interfaces'][number]
type Pressure = NonNullable<Machine['pressure']>

const read = (path: string) => {
  try {
    return readFileSync(path, 'utf8').trim()
  } catch {
    return undefined
  }
}
const readNumber = (path: string) => {
  const text = read(path)
  return text ? Number(text) : undefined
}
const list = (path: string) => {
  try {
    return readdirSync(path)
  } catch {
    return []
  }
}

/** A device's own sensor, °C: the kernel hangs it on the device, in a `hwmon` folder or not. */
const temperature = (device: string) => {
  for (const dir of [device, `${device}/hwmon`]) {
    const sensor = list(dir).find(name => /^hwmon\d+$/.test(name))
    const milli = sensor && readNumber(`${dir}/${sensor}/temp1_input`)
    if (milli) return Math.round(milli / 1000)
  }
  return undefined
}

/** Bytes read and written since boot, per device of /proc/diskstats, whose sectors are always 512 bytes. */
export const diskCounters = (diskstats: string): Map<string, number[]> =>
  new Map(
    diskstats
      .trim()
      .split('\n')
      .map(line => line.trim().split(/\s+/))
      .map(f => [f[2]!, [Number(f[5]) * 512, Number(f[9]) * 512]])
  )

/** What `iw dev <name> link` says of a Wi-Fi link. */
export const wifiLink = (stdout: string): Interface['wifi'] => {
  const number = (label: RegExp) => {
    const found = label.exec(stdout)
    return found ? Number(found[1]) : undefined
  }
  return { signal_dbm: number(/signal:\s*(-?\d+)/), rx_mbit_s: number(/rx bitrate:\s*([\d.]+)/), tx_mbit_s: number(/tx bitrate:\s*([\d.]+)/) }
}

/** The signal in /proc/net/wireless, dBm: what is left where `iw` is not installed. */
export const wirelessSignal = (text: string, name: string): number | undefined => {
  const fields = text
    .split('\n')
    .map(line => line.trim().split(/\s+/))
    .find(f => f[0] === `${name}:`)
  return fields ? Number.parseFloat(fields[3]!) : undefined
}

/** The share of the last ten seconds when some work, and all of it, waited for a resource, percent. */
export const pressureOf = (text: string): { some?: number; full?: number } =>
  Object.fromEntries([...text.matchAll(/^(some|full) avg10=([\d.]+)/gm)].map(([, kind, share]) => [kind, Number(share)]))

const readPressure = (): Pressure | undefined => {
  const parts = (['cpu', 'memory', 'io'] as const).flatMap(name => {
    const text = read(`/proc/pressure/${name}`)
    return text ? [[name, pressureOf(text)]] : []
  })
  return parts.length ? Object.fromEntries(parts) : undefined
}

/** Physical disks: a partition, a loop or a mapped volume has no device behind it. */
const disks = () => list('/sys/block').filter(name => existsSync(`/sys/block/${name}/device`) && !name.startsWith('sr'))

const NVIDIA = '0x10de'
/** The graphics cards on the PCI bus. */
const cards = () =>
  list('/sys/class/drm')
    .filter(name => /^card\d+$/.test(name))
    .map(name => `/sys/class/drm/${name}/device`)
    .flatMap(device => {
      const vendor = read(`${device}/vendor`)
      return vendor ? [{ device, vendor, address: basename(realpathSync(device)) }] : []
    })
type Card = ReturnType<typeof cards>[number]
/** Asking a sleeping NVIDIA card for its readings wakes it, and it would never sleep again. */
const isAwake = (card: Card) => read(`${card.device}/power/runtime_status`) !== 'suspended'

/** A card as the package names it (`Strix [Radeon 880M / 890M]`), by the name people know. */
export const cardName = (model: string) => /\[(.+)\]/.exec(model)?.[1] ?? model

const readGpu = (card: Card, controllers: readonly si.Systeminformation.GraphicsControllerData[]): Machine['gpus'][number] => {
  const known = controllers.find(c => c.busAddress && card.address.endsWith(c.busAddress.toLowerCase()))
  const base = { id: card.address, ...(known?.model ? { name: cardName(known.name ?? known.model) } : {}) }
  if (card.vendor === NVIDIA)
    return isAwake(card)
      ? { ...base, usage: known?.utilizationGpu, temp_c: known?.temperatureGpu, vram_used_mib: known?.memoryUsed, vram_total_mib: known?.memoryTotal }
      : base
  const memory = (name: string) => {
    const bytes = readNumber(`${card.device}/mem_info_${name}`)
    return bytes === undefined ? undefined : mib(bytes)
  }
  return {
    ...base,
    usage: readNumber(`${card.device}/gpu_busy_percent`),
    temp_c: temperature(card.device),
    vram_used_mib: memory('vram_used'),
    vram_total_mib: memory('vram_total'),
    gtt_used_mib: memory('gtt_used'),
    gtt_total_mib: memory('gtt_total'),
  }
}

export const createLinux = (): Platform => {
  const rates = createRates()
  let controllers: si.Systeminformation.GraphicsControllerData[] | undefined
  const graphics = poll(async () => {
    if (!controllers || cards().some(c => c.vendor === NVIDIA && isAwake(c))) controllers = (await si.graphics()).controllers
    return controllers
  }, 10_000)
  const diskTemperatures = poll(() => new Map(disks().map(name => [name, temperature(`/sys/block/${name}/device`)])), 30_000)
  const isWifi = (name: string) => existsSync(`/sys/class/net/${name}/phy80211`)
  const wifi = poll(async () => {
    const names = list('/sys/class/net').filter(isWifi)
    return new Map(await Promise.all(names.map(async name => [name, wifiLink((await runCli('iw', ['dev', name, 'link'])).stdout)] as const)))
  }, 10_000)

  const readDisks = () => {
    const counters = diskCounters(readFileSync('/proc/diskstats', 'utf8'))
    const now = Date.now()
    return disks().map(name => {
      const rate = rates(`disk ${name}`, counters.get(name) ?? [], now)
      return { name, temp_c: diskTemperatures.value()?.get(name), read_kib_s: rate?.[0], write_kib_s: rate?.[1] }
    })
  }
  /** A bridge, a tunnel or a container's end has no device behind it. */
  const readInterfaces = () =>
    list('/sys/class/net')
      .filter(name => existsSync(`/sys/class/net/${name}/device`))
      .map((name): Interface => {
        const path = `/sys/class/net/${name}`
        const rate = rates(`net ${name}`, [readNumber(`${path}/statistics/rx_bytes`) ?? 0, readNumber(`${path}/statistics/tx_bytes`) ?? 0], Date.now())
        const link = read(`${path}/operstate`) ?? 'unknown'
        const common = { name, link, rx_kib_s: rate?.[0], tx_kib_s: rate?.[1] }
        if (!isWifi(name)) return { ...common, kind: 'ethernet' }
        const known = wifi.value()?.get(name)
        const signal = known?.signal_dbm ?? wirelessSignal(read('/proc/net/wireless') ?? '', name)
        return { ...common, kind: 'wifi', ...(link === 'up' && signal !== undefined ? { wifi: { ...known, signal_dbm: signal } } : {}) }
      })

  return {
    memory: si.mem,
    gpus: () => cards().map(card => readGpu(card, graphics.value() ?? [])),
    disks: readDisks,
    interfaces: readInterfaces,
    pressure: readPressure,
    gateway: () => si.networkGatewayDefault(),
    stop: () => [graphics, diskTemperatures, wifi].forEach(p => p.stop()),
  }
}
