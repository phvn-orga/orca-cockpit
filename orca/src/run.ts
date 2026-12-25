// Runs the command-line tools the worker reads with (Orca's own, `gh`), each
// by its argument vector. Nothing here throws: what went wrong is in the
// result.

import { execFile } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, delimiter, dirname, isAbsolute, join } from 'node:path'

/** `code` is null when the command did not start, or was stopped at its time limit. */
export type Ran = {
  code: number | null
  stdout: string
  stderr: string
  isMissing: boolean
  /** Why it was not run at all, in words for the person. */
  refusal?: string
}

const TIMEOUT_MS = 30_000
/** Orca's list of workspaces with their folders can outgrow Node's 1 MiB. */
const MAX_BYTES = 32 * 1024 * 1024

/** Windows runs a batch file through cmd.exe only, a program directly. */
const isBatch = (command: string) => process.platform === 'win32' && /\.(cmd|bat)$/i.test(command)

/**
 * The line cmd.exe gets for a batch file: every part quoted, which keeps
 * spaces and `& | < > ^` as they are. Null when a part cannot be carried
 * safely: a quote or a line break ends it, and cmd.exe expands `%NAME%`, and
 * `!NAME!` where that is turned on, even between quotes. Nothing escapes them.
 */
export const batchLine = (command: string, args: readonly string[]): string | null => {
  const parts = [command, ...args]
  if (parts.some(p => /["\r\n%!]/.test(p))) return null
  // A last backslash would escape the closing quote for the program behind the batch file.
  return parts.map(p => `"${p.replace(/\\+$/, '$&$&')}"`).join(' ')
}

/** Where a command is, by its path or along PATH. cmd.exe says that one does not exist in the system's language, so it is looked for first. */
const find = (command: string): string | undefined =>
  (isAbsolute(command) ? [command] : (process.env.PATH ?? '').split(delimiter).flatMap(dir => (dir ? [join(dir, command)] : []))).find(p => existsSync(p))

/** Stops a command. On Windows with what it started, which would outlive it: orca.exe waits for the program that does the work. Elsewhere Orca's launcher becomes that program. */
const kill = (child: ChildProcess) => {
  // What it started may hold them open.
  child.stdout?.destroy()
  child.stderr?.destroy()
  if (process.platform !== 'win32') return child.kill()
  const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe')
  return execFile(taskkill, ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }, () => child.kill())
}

export function runCli(command: string, args: string[], options: { timeoutMs?: number } = {}): Promise<Ran> {
  const failed = (stderr: string, more: Partial<Ran> = {}): Ran => ({ code: null, stdout: '', stderr, isMissing: false, ...more })
  let program = command
  let line: string | null = null
  if (isBatch(command)) {
    const batch = find(command)
    if (!batch) return Promise.resolve(failed(`${command}: not found`, { isMissing: true }))
    // Orca's orca.cmd only starts the orca.exe beside it, which sets up its own environment and takes any argument.
    const beside = batch.replace(/\.\w+$/, '.exe')
    if (existsSync(beside)) program = beside
    else {
      line = batchLine(batch, args)
      const refusal = `Windows would misread a quote, a line break, "%" or "!" given to ${basename(batch)}, and ${basename(beside)} is not beside it`
      if (line === null) return Promise.resolve(failed(refusal, { refusal }))
    }
  }
  return new Promise(resolve => {
    try {
      let isLate = false
      const child = execFile(line ?? program, line === null ? args : [], { maxBuffer: MAX_BYTES, windowsHide: true, shell: line !== null }, (e, stdout, stderr) => {
        clearTimeout(timer)
        if (e === null) return resolve({ code: 0, stdout, stderr, isMissing: false })
        // An exit gives its number; a command that did not start, or printed too much, a name.
        resolve({ code: typeof e.code === 'number' && !isLate ? e.code : null, stdout, stderr: stderr || e.message, isMissing: (e as { code?: unknown }).code === 'ENOENT' })
      })
      const timer = setTimeout(() => {
        isLate = true
        kill(child)
      }, options.timeoutMs ?? TIMEOUT_MS)
    } catch (e) {
      resolve(failed(String(e)))
    }
  })
}

/**
 * Orca's CLI. Orca names it in its terminals (ORCA_CLI_COMMAND) but not to
 * its plugins, whose PATH lacks it too: on Linux it is the launcher Orca
 * keeps in its data folder, on Windows the one shipped beside the app, whose
 * program runs this worker.
 */
export const orcaCli = (): string => {
  if (process.env.ORCA_CLI_COMMAND) return process.env.ORCA_CLI_COMMAND
  const name = process.platform === 'win32' ? 'orca.cmd' : 'orca-ide'
  const shipped = join(dirname(process.execPath), 'resources', 'bin', name)
  const places = process.platform === 'win32' ? [shipped] : [join(process.env.ORCA_USER_DATA_PATH || join(homedir(), '.config', 'orca'), 'linux-orca-cli-shim', name), shipped]
  return places.find(p => existsSync(p)) ?? name
}
