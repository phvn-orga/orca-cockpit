import { assert, test } from 'orca/testing'

import { nameOf, statOf, totalTicks } from '../src/sources/machine/linux-processes'
import { readingOf, startProcesses, terminalsOf, windowsProcesses } from '../src/sources/processes'
import type { Process, ProcessReading } from '../src/sources/processes'

const proc = (pid: number, parent: number, name: string, cpu = 0, memoryMib = 0): Process => ({ pid, parent, name, cpu, memoryMib })

test('an agent is one row for its whole tree, the rest is grouped by name', () => {
  const { rows, byTerminal } = readingOf(
    [
      proc(1, 0, 'init'),
      proc(10, 1, 'bash', 0, 5),
      proc(11, 10, 'claude', 2, 500),
      proc(12, 11, 'node', 3.5, 100),
      proc(20, 1, 'bash', 0, 5),
      proc(30, 1, 'browser', 4, 1000),
      proc(31, 30, 'browser', 1, 2000),
      proc(40, 1, 'node', 0.5, 50),
    ],
    [
      { terminalId: 'term_a', pid: 10, agent: 'Fix the login' },
      { terminalId: 'term_b', pid: 20, agent: null },
      { terminalId: 'term_gone', pid: 99, agent: 'Ended' },
    ]
  )
  assert.deepEqual(rows, [
    { name: 'Fix the login', kind: 'agent', sessionId: null, terminalId: 'term_a', cpu: 5.5, memoryMib: 605, count: 3 },
    { name: 'browser', kind: 'app', sessionId: null, cpu: 5, memoryMib: 3000, count: 2 },
    { name: 'node', kind: 'app', sessionId: null, cpu: 0.5, memoryMib: 50, count: 1 },
    { name: 'bash', kind: 'app', sessionId: null, cpu: 0, memoryMib: 5, count: 1 },
    { name: 'init', kind: 'app', sessionId: null, cpu: 0, memoryMib: 0, count: 1 },
  ])
  assert.deepEqual(byTerminal, { term_a: { cpu: 5.5, memoryMib: 605, processes: 3 }, term_b: { cpu: 0, memoryMib: 5, processes: 1 } })
})

test('only the first programs by processor or by memory are kept', () => {
  const busy = Array.from({ length: 20 }, (_, i) => proc(i + 1, 0, `busy${i}`, 20 - i))
  const big = Array.from({ length: 20 }, (_, i) => proc(i + 100, 0, `big${i}`, 0, 2000 - i))
  const names = readingOf([...busy, ...big], []).rows.map(r => r.name)
  assert.equal(names.length, 20)
  assert.ok(names.includes('busy9') && !names.includes('busy10') && names.includes('big9') && !names.includes('big10'))
})

test('parent ids that loop, as Windows can leave them, end', () => {
  const { byTerminal } = readingOf([proc(5, 6, 'a', 1), proc(6, 5, 'b', 1)], [{ terminalId: 't', pid: 5, agent: null }])
  assert.equal(byTerminal.t!.processes, 2)
})

test('terminals join their first process, their id and their agent', () => {
  const terminals = terminalsOf(
    { worktrees: [{ sessions: [{ sessionId: 'w@@1', pid: 10 }, { sessionId: 'w@@2', pid: 20 }] }, { sessions: [{ sessionId: 'far@@3', pid: 0 }] }] },
    {
      terminals: [
        { handle: 'term_a', ptyId: 'w@@1', tabId: 'tab1', leafId: 'leaf1' },
        { handle: 'term_b', ptyId: 'w@@2', tabId: 'tab2', leafId: 'leaf2' },
        { handle: 'term_c', ptyId: 'far@@3', tabId: 'tab3', leafId: 'leaf3' },
      ],
    },
    { agents: [{ paneKey: 'tab1:leaf1', title: 'Fix the login', agent: 'claude' }, { paneKey: null, title: 'A chat' }] }
  )
  assert.deepEqual(terminals, [
    { terminalId: 'term_a', pid: 10, agent: 'Fix the login' },
    { terminalId: 'term_b', pid: 20, agent: null },
  ])
})

test('linux: a process is read whatever its name holds', () => {
  const line = '4242 (tmux: a (b) c) S 1 4242 4242 0 -1 4194304 100 0 0 0 30 12 0 0 20 0 1 0 987654 10000000 2560 18446744073709551615 1 1 0'
  assert.deepEqual(statOf(line), { pid: 4242, comm: 'tmux: a (b) c', parent: 1, ticks: 42, started: '987654', pages: 2560 })
  assert.equal(totalTicks('cpu  10 20 30 40 50 60 70 80 90 100\ncpu0 1 2 3 4 5 6 7 8 9 10\n'), 360)
})

test('linux: programs are named as people know them', () => {
  assert.equal(nameOf('/opt/browser/browser\0https://example.org/a/b\0', 'browser'), 'browser')
  assert.equal(nameOf('/opt/browser/browser --type=renderer --lang=en', 'browser'), 'browser')
  assert.equal(nameOf('/home/user/tool/versions/1.2.3\0--flag\0', '1.2.3'), 'tool')
  assert.equal(nameOf('postgres: writer process', 'postgres'), 'postgres')
  assert.equal(nameOf('-bash\0', 'bash'), 'bash')
  assert.equal(nameOf('/opt/My App/My App\0', 'My App'), 'My App')
  assert.equal(nameOf('', 'kworker/3:1-events'), 'kworker')
})

test('windows: the idle time is left out and names lose their extension', () => {
  assert.deepEqual(
    windowsProcesses([
      { pid: 0, parentPid: 0, name: 'System Idle Process', cpu: 91, memRss: 8 },
      { pid: 4100, parentPid: 900, name: 'Code.exe', cpu: 1.5, memRss: 204800 },
    ]),
    [{ pid: 4100, parent: 900, name: 'Code', cpu: 1.5, memoryMib: 200 }]
  )
})

test('the machine this runs on gives a first reading', async () => {
  const { rows } = await new Promise<ProcessReading>(resolve => {
    const stop = startProcesses(p => {
      stop()
      resolve(p)
    })
  })
  assert.ok(rows.length > 0 && rows.every(r => r.count > 0 && r.cpu >= 0 && r.cpu <= 100))
})
