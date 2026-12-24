import { assert, test } from 'orca/testing'

import { metricsOf, machineTab } from '../src/view/machine'
import { EMPTY_LIVE } from '../src/model'
import type { Live } from '../src/model'
import { machine, scene, series } from './sample'

const now = Date.now()
const { live } = scene('busy', now)
const metrics = metricsOf(live.machine!, live.series, now)
const draw = (l: Live, by: 'cpu' | 'mem' = 'cpu') => machineTab(l, metrics, { isOpen: (_, byDefault = false) => byDefault, tile: null, by })
const names = (html: string) => [...html.matchAll(/data-f="pr-[^"]*">.*?<span class="el">([^<]*)/g)].map(m => m[1])

test('has a tile for what the machine reports, and none for the rest', () => {
  assert.deepEqual(metrics.map(m => m.id), ['cpu', 'mem', 'gpu', 'net', 'disk'])
  const bare = { ...machine(0.5), gpus: [], filesystems: [], cpu: {}, memory: {} }
  assert.deepEqual(metricsOf(bare, live.series, now).map(m => m.id), ['net'])
})

test('says the age of a reading that stopped', () => {
  assert.equal(metricsOf(machine(0.5), series(now - 5 * 60_000), now)[0]!.sub, 'Read 5 min ago')
})

test('ranks the programs by what is asked, this session with its rank', () => {
  const rows = names(draw(live))
  assert.deepEqual([rows[0], rows.at(-1)], ['Browser', 'This session'])
  assert.ok(draw(live).includes('5th of 7'))
  assert.equal(names(draw(live, 'mem'))[3], 'Compiler')
})

test('waits for the first reading in words', () => {
  assert.ok(draw(EMPTY_LIVE).includes('No reading yet'))
})
