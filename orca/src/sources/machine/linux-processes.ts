// The processes, straight from /proc. The package starts a `ps` and reads
// every process a second time, about six times the cost, and takes a program's
// name from its arguments when one of them holds a slash.

import { readFileSync, readdirSync } from 'node:fs'

import { runCli } from '../../run'
import type { Process } from '../processes'

export type Stat = { pid: number; comm: string; parent: number; ticks: number; started: string; pages: number }

/** A line of /proc/<pid>/stat. The name is written as it is, parentheses included: it ends at the last one. */
export const statOf = (text: string): Stat => {
  const open = text.indexOf('(')
  const close = text.lastIndexOf(')')
  const f = text.slice(close + 2).split(' ')
  return { pid: Number(text.slice(0, open)), comm: text.slice(open + 1, close), parent: Number(f[1]), ticks: Number(f[11]) + Number(f[12]), started: f[19]!, pages: Number(f[21]) }
}

/** The program's name, from its command line. Some rewrite theirs (`postgres: writer`, a browser's `chrome --type=renderer`), kernel threads have none, and a file named by its version (`tool/versions/1.2.3`) takes its folder's name. */
export const nameOf = (cmdline: string, comm: string): string => {
  const program = cmdline.split('\0')[0]!.split(/ -|: /)[0]!.replace(/^-|:$/g, '').trim()
  const name = program
    .split('/')
    .reverse()
    .find(part => /[a-z]/i.test(part) && part !== 'versions')
  return name ?? comm.split('/')[0]!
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
  let names = new Map<string, string>()

  return async (): Promise<Process[]> => {
    pageKib ??= (Number((await runCli('getconf', ['PAGESIZE'])).stdout) || 4096) / 1024
    const now = totalTicks(readFileSync('/proc/stat', 'utf8'))
    const elapsed = now - total
    const isFirst = total === 0
    const nextTicks = new Map<string, number>()
    const nextNames = new Map<string, string>()
    const processes: Process[] = []
    for (const pid of readdirSync('/proc')) {
      if (!/^\d+$/.test(pid)) continue
      try {
        const stat = statOf(readFileSync(`/proc/${pid}/stat`, 'utf8'))
        // A pid is used again, and a shell becomes the program it runs.
        const born = `${pid} ${stat.started}`
        const key = `${born} ${stat.comm}`
        const name = names.get(key) ?? nameOf(readFileSync(`/proc/${pid}/cmdline`, 'utf8'), stat.comm)
        nextTicks.set(born, stat.ticks)
        nextNames.set(key, name)
        const used = isFirst ? 0 : stat.ticks - (ticks.get(born) ?? 0)
        processes.push({ pid: stat.pid, parent: stat.parent, name, cpu: elapsed > 0 ? (100 * used) / elapsed : 0, memoryMib: (stat.pages * pageKib) / 1024 })
      } catch {
        // It ended while being read.
      }
    }
    total = now
    ticks = nextTicks
    names = nextNames
    return processes
  }
}
