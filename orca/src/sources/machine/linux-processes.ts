// The processes, straight from /proc. The package starts a `ps` and reads
// every process a second time, about six times the cost, and takes a program's
// name from its arguments when one of them holds a slash.

import { readFileSync, readdirSync } from 'node:fs'

import { runCli } from '../../run'
import type { Process } from '../processes'
import { roleOf } from './role'
import type { Role } from './role'

export type Stat = { pid: number; comm: string; parent: number; ticks: number; started: string; pages: number }

/** A line of /proc/<pid>/stat. The name is written as it is, parentheses included: it ends at the last one. */
export const statOf = (text: string): Stat => {
  const open = text.indexOf('(')
  const close = text.lastIndexOf(')')
  const f = text.slice(close + 2).split(' ')
  return { pid: Number(text.slice(0, open)), comm: text.slice(open + 1, close), parent: Number(f[1]), ticks: Number(f[11]) + Number(f[12]), started: f[19]!, pages: Number(f[21]) }
}

/** The program's name, from its command line. Some rewrite theirs (`postgres: writer`, a browser's `chrome --type=renderer`), kernel threads have none, and a file named by its version (`tool/versions/1.2.3`) takes its folder's name. One written over with something else after a space, which can hold a secret, gives way to the name the system has. */
export const nameOf = (cmdline: string, comm: string): string => {
  const program = cmdline.split('\0')[0]!.split(/ -|: /)[0]!.replace(/^-|:$/g, '').trim()
  const name = program
    .split('/')
    .reverse()
    .find(part => /[a-z]/i.test(part) && part !== 'versions')
  // The system cuts its own at 15 characters.
  const isComm = name === comm || (comm.length === 15 && name?.startsWith(comm))
  return name && (!program.includes(' ') || isComm) ? name : comm.split('/')[0]!
}

const programOf = (cmdline: string, comm: string) => {
  const name = nameOf(cmdline, comm)
  return { name, ...roleOf(name, cmdline, comm) }
}

/** Every core's ticks since boot, idle ones included. The guests' are already in the user's. */
export const totalTicks = (stat: string): number =>
  stat
    .slice(0, stat.indexOf('\n'))
    .trim()
    .split(/\s+/)
    .slice(1, 9)
    .reduce((sum, n) => sum + Number(n), 0)

export const createLinuxProcesses = () => {
  let pageKib: number | undefined
  let total = 0
  let ticks = new Map<string, number>()
  let programs = new Map<string, Role & { name: string }>()

  return async (): Promise<Process[]> => {
    pageKib ??= (Number((await runCli('getconf', ['PAGESIZE'])).stdout) || 4096) / 1024
    const now = totalTicks(readFileSync('/proc/stat', 'utf8'))
    const elapsed = now - total
    const isFirst = total === 0
    const nextTicks = new Map<string, number>()
    const nextPrograms: typeof programs = new Map()
    const processes: Process[] = []
    for (const pid of readdirSync('/proc')) {
      if (!/^\d+$/.test(pid)) continue
      try {
        const stat = statOf(readFileSync(`/proc/${pid}/stat`, 'utf8'))
        // A pid is used again, and a shell becomes the program it runs.
        const born = `${pid} ${stat.started}`
        const key = `${born} ${stat.comm}`
        const program = programs.get(key) ?? programOf(readFileSync(`/proc/${pid}/cmdline`, 'utf8'), stat.comm)
        nextTicks.set(born, stat.ticks)
        nextPrograms.set(key, program)
        const used = isFirst ? 0 : stat.ticks - (ticks.get(born) ?? 0)
        processes.push({ pid: stat.pid, parent: stat.parent, ...program, cpu: elapsed > 0 ? (100 * used) / elapsed : 0, memoryMib: (stat.pages * pageKib) / 1024 })
      } catch {
        // It ended while being read.
      }
    }
    total = now
    ticks = nextTicks
    programs = nextPrograms
    return processes
  }
}
