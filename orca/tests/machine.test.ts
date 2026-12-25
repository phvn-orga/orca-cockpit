import { assert, test } from 'orca/testing'

import { filesystemsOf, startMachine } from '../src/sources/machine'
import { cpuUsage } from '../src/sources/machine/cpu'
import { cardName, diskCounters, pressureOf, wifiLink, wirelessSignal } from '../src/sources/machine/linux'
import { poll } from '../src/sources/machine/poll'
import { probeOf, repliesOf } from '../src/sources/machine/probes'
import { createRates } from '../src/sources/machine/units'
import * as windows from '../src/sources/machine/windows'
import { firstReading } from './first-reading'

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

test('cpu: the use of each core and of them all is counted between two readings', () => {
  const at = (user: number, idle: number) => ({ user, nice: 0, sys: 0, irq: 0, idle })
  assert.deepEqual(cpuUsage([at(100, 100), at(0, 100)], [at(175, 125), at(0, 200)]), { usage: 37.5, cores: [75, 0] })
  assert.deepEqual(cpuUsage([at(1, 1)], [at(1, 1)]), {}, 'nothing elapsed')
  assert.deepEqual(cpuUsage([at(1, 1)], [at(2, 2), at(2, 2)]), {}, 'a core came online')
})

test('rates: absent at the first reading and when a counter starts over', () => {
  const rates = createRates()
  assert.equal(rates('sda', [0, 1024], 1000), undefined)
  assert.deepEqual(rates('sda', [4096, 1024], 3000), [2, 0])
  assert.equal(rates('sda', [0, 0], 5000), undefined)
  assert.deepEqual(rates('sda', [2048, 0], 7000), [1, 0])
})

test('poll: a failure or a hung reading empties its value, and a hung one is not doubled', async () => {
  let reads = 0
  let release = () => {}
  const p = poll(
    () => {
      reads++
      if (reads === 1) return 'first'
      if (reads === 2) throw new Error('gone')
      return new Promise<string>(resolve => (release = () => resolve('late')))
    },
    20,
    40
  )
  await wait(5)
  assert.equal(p.value(), 'first')
  await wait(25)
  assert.equal(p.value(), undefined)
  await wait(100)
  assert.equal(reads, 3)
  release()
  await wait(5)
  assert.equal(p.value(), 'late')
  p.stop()
  await wait(40)
  assert.equal(reads, 3)
})

test('ping: replies are read in any language, lost and unreachable ones are not', () => {
  const linux = `PING 192.0.2.1 (192.0.2.1) 56(84) bytes of data.
64 bytes from 192.0.2.1: icmp_seq=1 ttl=57 time=9.01 ms
From 198.51.100.4 icmp_seq=2 Destination Host Unreachable
64 octets de 192.0.2.1 : icmp_seq=3 ttl=57 temps=11,2 ms

--- 192.0.2.1 ping statistics ---
3 packets transmitted, 2 received, 33% packet loss, time 1002ms
rtt min/avg/max/mdev = 9.010/10.105/11.200/1.095 ms`
  assert.deepEqual(repliesOf(linux), [9.01, 11.2])
  const windowsPing = "\r\nEnvoi d'une requête 'Ping'  192.0.2.1 avec 32 octets de données :\r\nRéponse de 192.0.2.1 : octets=32 temps=9 ms TTL=57\r\nRéponse de 192.0.2.1 : octets=32 temps<1ms TTL=57\r\nDélai d'attente de la demande dépassé.\r\n\r\nDurée approximative des boucles en millisecondes :\r\n    Minimum = 0ms, Maximum = 9ms, Moyenne = 4ms\r\n"
  assert.deepEqual(repliesOf(windowsPing), [9, 1])
})

test('probe: the median round trip and the loss of the last rounds', () => {
  assert.deepEqual(probeOf([{ at: 0, sent: 3, replies: [8, 100, 9] }, { at: 1, sent: 3, replies: [10] }]), { rtt_ms: 9.5, loss: 33 })
  assert.deepEqual(probeOf([{ at: 0, sent: 3, replies: [] }]), { loss: 100 })
  assert.equal(probeOf([]), undefined)
})

test('filesystems: those on a disk, writable, once each, without the boot ones', () => {
  const fs = (fs: string, mount: string, rw: boolean | null = true) => ({ fs, mount, rw, size: 2 * 1024 ** 3, available: 1024 ** 3 })
  const mounts = (all: ReturnType<typeof fs>[]) => filesystemsOf(all).map(f => f.mount)
  assert.deepEqual(filesystemsOf([fs('/dev/sda2', '/')]), [{ mount: '/', total_mib: 2048, available_mib: 1024 }])
  assert.deepEqual(
    mounts([fs('/dev/sda2', '/'), fs('/dev/sda2', '/var/snapshots'), fs('/dev/sda1', '/boot/efi'), fs('efivarfs', '/sys/firmware/efi/efivars', false), fs('tmpfs', '/run'), fs('/dev/sdb1', '/data'), fs('/dev/sr0', '/media/disc', false)]),
    ['/', '/data']
  )
  assert.deepEqual(mounts([fs('rpool/root', '/')]), ['/'])
  assert.deepEqual(mounts([fs('C:', 'C:'), fs('D:', 'D:', null)]), ['C:', 'D:'])
})

test('linux: disks, Wi-Fi, pressure and card names', () => {
  const diskstats = '   7       0 loop0 14 0 34 0 0 0 0 0 0 6 0\n 259       0 nvme0n1 413203 11 16000 87780 2110435 99 32000 2475673 0 700 2639897'
  assert.deepEqual(diskCounters(diskstats).get('nvme0n1'), [16000 * 512, 32000 * 512])
  const link = 'Connected to 02:00:00:00:00:01 (on wlan0)\n\tsignal: -55 dBm\n\trx bitrate: 1921.5 MBit/s 160MHz\n\ttx bitrate: 780.0 MBit/s\n'
  assert.deepEqual(wifiLink(link), { signal_dbm: -55, rx_mbit_s: 1921.5, tx_mbit_s: 780 })
  const wireless = 'Inter-| sta-|   Quality        |   Discarded packets\n face | tus | link level noise |  nwid  crypt\n wlan0: 0000   55.  -61.  -256        0      0\n'
  assert.equal(wirelessSignal(wireless, 'wlan0'), -61)
  assert.equal(wirelessSignal(wireless, 'wlan1'), undefined)
  assert.deepEqual(pressureOf('some avg10=1.25 avg60=0.00 avg300=0.00 total=893\nfull avg10=0.50 avg60=0.00 avg300=0.00 total=0'), { some: 1.25, full: 0.5 })
  assert.equal(cardName('Strix [Radeon 880M / 890M]'), 'Radeon 880M / 890M')
  assert.equal(cardName('UHD Graphics 620'), 'UHD Graphics 620')
})

test('windows: disks by their letters, one or several', () => {
  const many = '[{"Name":"0 C: D:","DiskReadBytesPersec":1024,"DiskWriteBytesPersec":2048},{"Name":"1","DiskReadBytesPersec":0,"DiskWriteBytesPersec":0},{"Name":"_Total","DiskReadBytesPersec":1024,"DiskWriteBytesPersec":2048}]'
  assert.deepEqual(windows.diskCounters(many), [
    { name: 'C: D:', bytes: [1024, 2048] },
    { name: '1', bytes: [0, 0] },
  ])
  assert.equal(windows.diskCounters('{"Name":"0 C:","DiskReadBytesPersec":1,"DiskWriteBytesPersec":2}').length, 1)
})

test('windows: network adapters with their counters, and the Wi-Fi link of the connected one', () => {
  const json =
    '{"counters":[{"Name":"Wi-Fi","ReceivedBytes":2048,"SentBytes":1024},{"Name":"vEthernet (WSL)","ReceivedBytes":1,"SentBytes":1}],' +
    '"adapters":[{"Name":"Wi-Fi","NdisPhysicalMedium":9,"InterfaceOperationalStatus":1},{"Name":"Ethernet 2","NdisPhysicalMedium":14,"InterfaceOperationalStatus":2},{"Name":"Bluetooth Network Connection","NdisPhysicalMedium":10,"InterfaceOperationalStatus":2}]}'
  assert.deepEqual(windows.nicCounters(json), [
    { name: 'Wi-Fi', kind: 'wifi', link: 'up', bytes: [2048, 1024] },
    { name: 'Ethernet 2', kind: 'ethernet', link: 'down', bytes: undefined },
  ])
  const connected = [{ iface: 'Wi-Fi', signalLevel: -58, txRate: 866 }]
  assert.deepEqual(windows.wifiOf(connected, 'Wi-Fi'), { signal_dbm: -58, tx_mbit_s: 866 })
  assert.equal(windows.wifiOf(connected, 'Ethernet 2'), undefined)
})

test('the machine this runs on is read whole', async () => {
  const isWindows = process.platform === 'win32'
  // Windows answers one question after the other, and a rate takes two answers.
  const machine = await firstReading(startMachine, m => m.memory.total_mib !== undefined && m.filesystems.length > 0 && (!isWindows || (m.disks.some(d => d.read_kib_s !== undefined) && m.network.interfaces.some(n => n.rx_kib_s !== undefined))))
  assert.ok(machine.cpu.usage! >= 0 && machine.cpu.usage! <= 100)
  assert.ok(machine.cpu.cores!.length > 0)
  assert.ok(machine.memory.available_mib! > 0 && machine.memory.available_mib! <= machine.memory.total_mib!)
  assert.ok(machine.filesystems.every(f => f.available_mib <= f.total_mib))
})
