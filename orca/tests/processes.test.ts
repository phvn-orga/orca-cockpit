import { assert, test } from 'orca/testing'

import { nameOf, statOf, totalTicks } from '../src/sources/machine/linux-processes'
import { roleOf } from '../src/sources/machine/role'
import { readingOf, startProcesses, terminalsOf, windowsProcesses } from '../src/sources/processes'
import type { Process } from '../src/sources/processes'
import { firstReading } from './first-reading'

const part = (name: string, cpu: number, memoryMib: number, ...pids: number[]) => ({ name, cpu, memoryMib, count: pids.length, pids })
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
    ],
    10_000
  )
  assert.deepEqual(rows, [
    { name: 'Fix the login', kind: 'agent', sessionId: null, terminalId: 'term_a', cpu: 5.5, memoryMib: 605, count: 3, pids: [11, 12, 10], parts: [part('claude', 2, 500, 11), part('node', 3.5, 100, 12), part('bash', 0, 5, 10)] },
    { name: 'browser', kind: 'app', sessionId: null, cpu: 5, memoryMib: 3000, count: 2, pids: [31, 30], parts: [part('browser', 5, 3000, 31, 30)] },
    { name: 'node', kind: 'app', sessionId: null, cpu: 0.5, memoryMib: 50, count: 1, pids: [40], parts: [] },
    { name: 'bash', kind: 'app', sessionId: null, cpu: 0, memoryMib: 5, count: 1, pids: [20], parts: [] },
    { name: 'init', kind: 'app', sessionId: null, cpu: 0, memoryMib: 0, count: 1, pids: [1], parts: [] },
  ])
  assert.deepEqual(byTerminal, { term_a: { cpu: 5.5, memoryMib: 605, processes: 3 }, term_b: { cpu: 0, memoryMib: 5, processes: 1 } })
})

test('a browser is told apart by what its processes are for, and a Node script by its name', () => {
  const processes = [
    proc(1, 0, 'browser', 1, 300),
    { ...proc(2, 1, 'browser', 0, 400), kind: 'pages' },
    { ...proc(3, 1, 'browser', 0, 500), kind: 'pages' },
    { ...proc(4, 1, 'browser', 20, 100), kind: 'graphics' },
    proc(10, 0, 'bash'),
    { ...proc(11, 10, 'node', 0, 50), script: 'vite' },
    { ...proc(12, 10, 'browser', 0, 90), kind: 'pages' },
    proc(13, 10, 'browser', 0, 10),
  ]
  const { rows } = readingOf(processes, [{ terminalId: 't', pid: 10, agent: 'Agent' }], 10_000)
  assert.deepEqual(rows.map(r => r.parts), [
    // 20% of the processors is more than 9% of the memory.
    [part('graphics', 20, 100, 4), part('pages', 0, 900, 3, 2), part('main process', 1, 300, 1)],
    // An agent's browser is one part.
    [part('browser', 0, 100, 12, 13), part('vite', 0, 50, 11), part('bash', 0, 0, 10)],
  ])
})

test('eight parts at most, the rest as one', () => {
  const tree = (n: number) => [proc(1, 0, 'shell'), ...Array.from({ length: n - 1 }, (_, i) => proc(i + 2, 1, `p${i}`, 0, 100 - i))]
  const names = (n: number) => readingOf(tree(n), [{ terminalId: 't', pid: 1, agent: 'Agent' }], 10_000).rows[0]!.parts
  assert.deepEqual([names(8).length, names(8).at(-1)!.name], [8, 'shell'])
  assert.deepEqual([names(10).length, names(10).at(-1)], [8, { ...part('3 more', 0, 93 + 92, 9, 10, 1), isRest: true }])
})

test('what a process is for is read from its command line, and nothing else of it shows', () => {
  const kind = (line: string, comm?: string) => roleOf('browser', line, comm).kind
  assert.equal(kind('/opt/b/browser --type=renderer --lang=en'), 'pages')
  assert.equal(kind('/opt/b/browser --type=renderer --extension-process --lang=en'), 'extensions')
  assert.equal(kind('/opt/b/browser\0--type=gpu-process\0--x\0'), 'graphics')
  assert.equal(kind('/opt/b/browser --type=utility --utility-sub-type=network.mojom.NetworkService'), 'network service')
  assert.equal(kind('/opt/b/browser --type=utility --utility-sub-type=a token'), 'utility')
  assert.equal(kind('/opt/b/tool\0--type=hunter2\0'), undefined)
  assert.equal(kind('/opt/b/tool\0--type=constructor\0'), undefined)
  assert.equal(kind('/opt/b/browser -contentproc -isForBrowser -appDir /opt/b/browser 16 tab', 'Isolated Web Co'), 'pages')
  assert.equal(kind('/opt/b/browser -contentproc -isForBrowser -appDir /opt/b/browser 2 tab', 'WebExtensions'), 'extensions')
  assert.equal(kind('/opt/b/browser\0https://example.org/tab\0'), undefined)
  const script = (...args: string[]) => roleOf('node', ['/usr/bin/node', ...args, ''].join('\0')).script
  assert.equal(script('/w/node_modules/vite/bin/vite.js', '--port', '1'), 'vite')
  assert.equal(script('/w/node_modules/.bin/some-server'), 'some-server')
  assert.equal(script('/w/node_modules/@acme/tool/dist/cli.js'), 'tool')
  assert.equal(script('--watch', 'apps/worker/dist/main.js', '--token=hunter2'), 'worker')
  assert.equal(script('--import', 'file:///w/hook.mjs', 'scripts/sync.ts'), 'sync')
  assert.equal(script('-e', 'fetch("https://example.org/hunter2.js")'), undefined)
  assert.equal(script('--eval', 'hunter2.js'), undefined)
  assert.equal(script('hunter2'), undefined)
  assert.equal(script('/w/' + 'x'.repeat(40) + '.js'), undefined)
  assert.equal(roleOf('node', '"C:\\Program Files\\nodejs\\node.exe" "C:\\w\\node_modules\\vite\\bin\\vite.js" --port 1').script, 'vite')
  assert.deepEqual(roleOf('python3', 'python3\0/w/main.py\0'), {})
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
  assert.equal(nameOf('/opt/A Long App Name/A Long App Name\0', 'A Long App Name'), 'A Long App Name')
  // A title written over the command line can hold a secret.
  assert.equal(nameOf('worker token=hunter2', 'node'), 'node')
  assert.equal(nameOf('mytool postgres://me:hunter2@db', 'mytool'), 'mytool')
})

test('windows: the idle time is left out and names lose their extension', () => {
  assert.deepEqual(
    windowsProcesses([
      { pid: 0, parentPid: 0, name: 'System Idle Process', cpu: 91, memRss: 8, command: '' },
      { pid: 4100, parentPid: 900, name: 'Code.exe', cpu: 1.5, memRss: 204800, command: '"C:\\Program Files\\Code\\Code.exe" --type=renderer --lang=en' },
    ]),
    [{ pid: 4100, parent: 900, name: 'Code', kind: 'pages', cpu: 1.5, memoryMib: 200 }]
  )
})

test('the processes of this machine are read', async () => {
  const { rows } = await firstReading(startProcesses)
  assert.ok(rows.every(r => r.count > 0 && r.cpu >= 0 && r.cpu <= 100))
  assert.ok(rows.some(r => r.memoryMib > 0))
})
