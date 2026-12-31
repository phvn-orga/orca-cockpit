import { assert, test } from 'orca/testing'

import { metricsOf } from '../src/metrics'
import { EMPTY_LIVE } from '../src/model'
import type { Live } from '../src/model'
import { machineTab, ranked } from '../src/view/machine'
import type { MachineUi } from '../src/view/machine'
import { machine, scene, series } from './sample'

const now = Date.now()
const { live } = scene('busy', now)
const metrics = metricsOf(live.machine!, live.series, now)
const ui = (over: Partial<MachineUi> = {}): MachineUi => ({ isOpen: (_, byDefault = false) => byDefault, tile: null, by: 'cpu', held: new Map(), ask: { open: null, asked: new Map() }, asking: null, ...over })
const draw = (l: Live, by: 'cpu' | 'mem' = 'cpu') => machineTab(l, metrics, ui({ by }))
const names = (html: string) => [...html.matchAll(/data-f="(?:pr-|x-proc:)[^"]*"[^>]*>.*?<span class="el">([^<]*)/g)].map(m => m[1])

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

test('a program opens on what it is made of, the largest first, but not a lone process', () => {
  const html = machineTab(live, metrics, ui({ isOpen: key => key !== 'procs-more', by: 'mem' }))
  assert.match(html, /data-x="proc:app:Browser"[^>]*aria-expanded="true"/)
  const parts = [...html.matchAll(/class="pr sub akw"[^>]*><span><\/span><span class="el">([^<]*)/g)].map(m => m[1])
  assert.deepEqual(parts.slice(0, 3), ['Renderer', 'GPU process', 'Network service'])
  assert.ok(html.includes('data-f="pr-app:Compiler"') && !html.includes('data-x="proc:app:Compiler"'))
})

test('an open program keeps its place while readings change, then goes back to its rank', () => {
  const rows = live.processes!
  const reading = (cpu: Record<string, number>) => rows.map(p => ({ ...p, cpu: cpu[p.name] ?? p.cpu }))
  const held = new Map<string, number>()
  const open = new Set(['proc:app:Database containers'])
  const order = (list: typeof rows) => ranked(list, 'cpu', key => open.has(key), held).map(p => p.name).slice(0, 3)
  assert.deepEqual(order(rows), ['Browser', 'Database containers', 'Orca'])
  assert.deepEqual(order(reading({ 'Database containers': 0, Orca: 9 })), ['Orca', 'Database containers', 'Browser'])
  // One that leaves the list for a reading comes back where it was.
  assert.deepEqual(order(rows.filter(p => p.name !== 'Database containers')), ['Browser', 'Orca', 'Compiler'])
  assert.deepEqual(order(reading({ 'Database containers': 99 })), ['Browser', 'Database containers', 'Orca'])
  open.clear()
  assert.deepEqual(order(reading({ 'Database containers': 99 })), ['Database containers', 'Browser', 'Orca'])
})

test('every target has a button that says what it asks about', () => {
  const asks = (html: string) => [...html.matchAll(/data-a="ask" data-v="([^"]*)"[^>]*aria-label="([^"]*)"/g)].map(m => [m[1]!.replace(/&#34;/g, '"'), m[2]])
  const html = asks(machineTab(live, metrics, ui({ tile: 'mem', isOpen: key => key === 'g-procs' || key === 'proc:app:Browser' })))
  assert.deepEqual(html.slice(0, 4), [
    ['{"domain":"cpu"}', 'Ask an agent about CPU'],
    ['{"domain":"mem"}', 'Ask an agent about Memory'],
    ['{"domain":"mem","measure":"Used"}', 'Ask an agent about Used'],
    ['{"domain":"mem","measure":"Swap"}', 'Ask an agent about Swap'],
  ])
  assert.ok(html.some(([key, name]) => key === '{"program":"app:Browser"}' && name === 'Ask an agent about Browser'))
  assert.ok(html.some(([key, name]) => key === '{"program":"app:Browser","part":"Renderer"}' && name === 'Ask an agent about Renderer, Browser'))
  // Nobody can tell what the rest of the parts is.
  const rows = live.processes!.map(p => ({ ...p, parts: p.parts.map((x, i) => (i ? { ...x, isRest: true as const } : x)) }))
  assert.equal(asks(machineTab({ ...live, processes: rows }, metrics, ui({ isOpen: key => key === 'proc:app:Browser' || key === 'g-procs' }))).filter(([key]) => key!.includes('part')).length, 1)
})

test('a program whose question is open keeps its place, folded or not', () => {
  const held = new Map<string, number>()
  const first = (list: Live['processes'], asking: string | null) => names(machineTab({ ...live, processes: list }, metrics, ui({ held, asking })))[1]
  const quiet = live.processes!.map(p => (p.name === 'Database containers' ? { ...p, cpu: 0 } : p))
  assert.deepEqual([first(live.processes, 'app:Database containers'), first(quiet, 'app:Database containers'), first(quiet, null)], ['Database containers', 'Database containers', 'Orca'])
})

test('waits for the first reading in words', () => {
  assert.ok(draw(EMPTY_LIVE).includes('No reading yet'))
})
