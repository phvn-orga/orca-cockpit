import { assert, test } from 'orca/testing'

import { assess } from '../src/assess'
import { EMPTY_LIVE } from '../src/model'
import type { Machine } from '../src/model'
import { machine } from './sample'

const well = machine(0.5)
const judge = (over: Partial<Machine>, series = EMPTY_LIVE.series) => assess({ ...well, ...over }, series)

test('finds nothing to say about a machine that is well', () => {
  assert.deepEqual(Object.values(judge({})).map(d => d.level), ['ok', 'ok', 'ok', 'ok', 'ok'])
})

test('names the disk that is almost full', () => {
  const { disk } = assess(machine(0.91), EMPTY_LIVE.series)
  assert.deepEqual(disk, { level: 'warn', alerts: [{ level: 'warn', text: '/ is 91% full' }] })
})

test('puts the worst first', () => {
  const { mem } = judge({ memory: { total_mib: 100, available_mib: 12 }, pressure: { memory: { full: 3 } } })
  assert.equal(mem.level, 'error')
  assert.deepEqual(mem.alerts.map(a => a.level), ['error', 'warn'])
})

test('names what fails on the network: the link, the gateway, then the provider', () => {
  const [up] = well.network.interfaces
  const net = (over: Partial<Machine['network']>) => judge({ network: { ...well.network, ...over } }).net.alerts[0]?.text ?? ''
  assert.ok(net({ interfaces: [] }).startsWith('No link'))
  assert.ok(net({ probes: { gateway: { loss: 100 }, internet: { loss: 100 } } }).includes('gateway does not answer: check the Wi-Fi'))
  assert.ok(net({ probes: { gateway: { rtt_ms: 3, loss: 0 }, internet: { loss: 100 } } }).includes('provider'))
  assert.equal(net({ interfaces: [{ ...up!, wifi: { signal_dbm: -80 } }] }), 'Weak Wi-Fi, -80 dBm')
  // A machine that is not probed is not a machine without a network.
  assert.equal(net({ probes: undefined }), '')
})

test('calls the CPU busy once it lasts, not on a spike', () => {
  const run = (cpu: number[]) => judge({}, { ...EMPTY_LIVE.series, at: cpu.map((_, i) => i * 5000), cpu }).cpu.level
  assert.equal(run([10, 10, 10, 10, 10, 10, 10, 99]), 'ok')
  assert.equal(run([10, ...Array<number>(8).fill(95)]), 'warn')
  assert.equal(run([95, 95]), 'ok')
})
