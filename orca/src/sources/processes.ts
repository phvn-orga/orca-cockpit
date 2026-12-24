// What uses the processor and the memory: programs grouped by name, and each
// agent's terminal as one row for its whole process tree.

import * as si from '../../vendor/systeminformation/lib/index.js'
import type { ProcessRow } from '../model'
import { orcaCli, runCli } from '../run'
import { createLinuxProcesses } from './machine/linux-processes'
import { tenth } from './machine/units'
import { holdPowerShell } from './machine/windows'

/** `cpu` in percent of all cores. */
export type Process = { pid: number; parent: number; name: string; cpu: number; memoryMib: number }

type Usage = { cpu: number; memoryMib: number; processes: number }

export type ProcessReading = {
  /** An agent's row names its terminal, as `agents.list` does, for the worker to fill `sessionId`: the CLI does not give it. */
  rows: (ProcessRow & { terminalId?: string })[]
  /** What each Orca terminal of this machine uses, by the id `agents.list` gives it. */
  byTerminal: Record<string, Usage>
}

/** A terminal of Orca: its first process and, when an agent runs there, that agent's title. */
export type Terminal = { terminalId: string; pid: number; agent: string | null }

const EVERY_MS = process.platform === 'win32' ? 10_000 : 5_000
/** A program shows when it is among this many first ones, by processor or by memory. */
const TOP = 10
/** Orca sweeps every process to name its terminals' ones, so it is asked seldom. */
const TERMINALS_MS = 60_000

const sum = (processes: readonly Process[]): Usage => ({
  cpu: tenth(processes.reduce((n, p) => n + p.cpu, 0)),
  memoryMib: Math.round(processes.reduce((n, p) => n + p.memoryMib, 0)),
  processes: processes.length,
})

const groupBy = <K>(processes: readonly Process[], keyOf: (p: Process) => K): Map<K, Process[]> => {
  const groups = new Map<K, Process[]>()
  for (const p of processes) {
    const group = groups.get(keyOf(p))
    if (group) group.push(p)
    else groups.set(keyOf(p), [p])
  }
  return groups
}

export const readingOf = (processes: readonly Process[], terminals: readonly Terminal[]): ProcessReading => {
  const children = groupBy(processes, p => p.parent)
  const byPid = new Map(processes.map(p => [p.pid, p]))
  const inAgents = new Set<Process>()
  const agents: ProcessReading['rows'] = []
  const byTerminal: ProcessReading['byTerminal'] = {}
  for (const { terminalId, pid, agent } of terminals) {
    const root = byPid.get(pid)
    if (!root) continue
    // A set grows while it is walked; Windows can leave a parent id that loops.
    const tree = new Set([root])
    for (const p of tree) for (const child of children.get(p.pid) ?? []) tree.add(child)
    const usage = sum([...tree])
    byTerminal[terminalId] = usage
    if (agent === null) continue
    for (const p of tree) inAgents.add(p)
    agents.push({ name: agent, kind: 'agent', sessionId: null, terminalId, cpu: usage.cpu, memoryMib: usage.memoryMib, count: usage.processes })
  }
  const apps = [...groupBy(processes.filter(p => !inAgents.has(p)), p => p.name)].map(([name, group]): ProcessRow => {
    const { cpu, memoryMib, processes: count } = sum(group)
    return { name, kind: 'app', sessionId: null, cpu, memoryMib, count }
  })
  const first = (by: 'cpu' | 'memoryMib') => [...apps].sort((a, b) => b[by] - a[by]).slice(0, TOP)
  const rows = [...agents, ...new Set([...first('cpu'), ...first('memoryMib')])]
  return { rows: rows.sort((a, b) => b.cpu - a.cpu || b.memoryMib - a.memoryMib), byTerminal }
}

type MemoryReport = { worktrees: { sessions: { sessionId: string; pid: number }[] }[] }
type TerminalList = { terminals: { handle: string; ptyId: string; tabId: string; leafId: string }[] }
type AgentList = { agents: { paneKey?: string | null; title?: string | null; agent?: string | null }[] }

/** Joins what the three commands say: the pids, the ids `agents.list` uses, and the agents' titles. A terminal without a pid runs on another machine. */
export const terminalsOf = (memory: MemoryReport, { terminals }: TerminalList, { agents }: AgentList): Terminal[] => {
  const pids = new Map(memory.worktrees.flatMap(w => w.sessions).map(s => [s.sessionId, s.pid]))
  return terminals.flatMap(t => {
    const pid = pids.get(t.ptyId)
    if (!pid) return []
    const agent = agents.find(a => a.paneKey === `${t.tabId}:${t.leafId}`)
    return [{ terminalId: t.handle, pid, agent: agent ? agent.title || agent.agent || 'Agent' : null }]
  })
}

const readTerminals = async (): Promise<Terminal[]> => {
  const ask = async <T>(...args: string[]): Promise<T> => JSON.parse((await runCli(orcaCli(), [...args, '--json'], { timeoutMs: 15_000 })).stdout).result
  return terminalsOf(...(await Promise.all([ask<MemoryReport>('diagnostics', 'memory'), ask<TerminalList>('terminal', 'list'), ask<AgentList>('agent', 'list')])))
}

/** Windows counts its idle time as a process, which the package's percents need and nobody wants to read. */
export const windowsProcesses = (list: readonly Pick<si.Systeminformation.ProcessesProcessData, 'pid' | 'parentPid' | 'name' | 'cpu' | 'memRss'>[]): Process[] =>
  list.filter(p => p.pid !== 0).map(p => ({ pid: p.pid, parent: p.parentPid, name: p.name.replace(/\.exe$/i, ''), cpu: p.cpu, memoryMib: p.memRss / 1024 }))

export const startProcesses = (emit: (p: ProcessReading) => void): (() => void) => {
  const isWindows = process.platform === 'win32'
  const release = isWindows ? holdPowerShell() : () => {}
  const read = isWindows ? async () => windowsProcesses((await si.processes()).list) : createLinuxProcesses()
  let timer: ReturnType<typeof setTimeout> | undefined
  let isStopped = false
  let isFirst = true
  let terminals: Terminal[] = []
  let readAt = 0
  let shells = ''

  /** The processes beside the known terminals' ones: this changes as soon as a terminal opens. */
  const shellsOf = (processes: readonly Process[]) => {
    const hosts = new Set(processes.filter(p => terminals.some(t => t.pid === p.pid)).map(p => p.parent))
    return processes.filter(p => hosts.has(p.parent)).map(p => p.pid).join()
  }

  const tick = async () => {
    try {
      const processes = await read()
      if (Date.now() - readAt >= TERMINALS_MS || shellsOf(processes) !== shells) {
        readAt = Date.now()
        // Orca gave nothing: what was known still holds.
        terminals = await readTerminals().catch(() => terminals)
        shells = shellsOf(processes)
      }
      // Processor use is counted between two readings.
      if (!isStopped && !isFirst) emit(readingOf(processes, terminals))
    } catch {
      // Read again at the next turn.
    }
    if (!isStopped) timer = setTimeout(tick, isFirst ? 2_000 : EVERY_MS)
    isFirst = false
  }
  void tick()

  return () => {
    isStopped = true
    clearTimeout(timer)
    release()
  }
}
