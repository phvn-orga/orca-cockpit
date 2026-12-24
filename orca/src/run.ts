// Runs the command-line tools the worker reads with (Orca's own, `gh`), each
// by its argument vector. Nothing here throws: what went wrong is in the
// result.

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join } from 'node:path'

/** `code` is null when the command did not start, or was stopped at its time limit. */
export type Ran = { code: number | null; stdout: string; stderr: string; isMissing: boolean }

const TIMEOUT_MS = 30_000
/** Orca's list of workspaces with their folders can outgrow Node's 1 MiB. */
const MAX_BYTES = 32 * 1024 * 1024

/** Windows runs a batch file through cmd.exe only, a program directly. */
const isBatch = (command: string) => process.platform === 'win32' && /\.(cmd|bat)$/i.test(command)

/**
 * The line cmd.exe gets for a batch file: every part quoted, which keeps
 * spaces and `& | < > ^` as they are. Null when a part cannot be carried
 * safely: nothing escapes a quote or a line break there.
 */
export const batchLine = (command: string, args: readonly string[]): string | null => {
  const parts = [command, ...args]
  if (parts.some(p => /["\r\n]/.test(p))) return null
  // A last backslash would escape the closing quote for the program behind the batch file.
  return parts.map(p => `"${p.replace(/\\+$/, '$&$&')}"`).join(' ')
}

// cmd.exe says that a command does not exist in the system's language, so its file is looked for first.
const isFound = (command: string) =>
  isAbsolute(command) ? existsSync(command) : (process.env.PATH ?? '').split(delimiter).some(dir => dir !== '' && existsSync(join(dir, command)))

export function runCli(command: string, args: string[], options: { timeoutMs?: number } = {}): Promise<Ran> {
  const failed = (stderr: string, isMissing = false): Ran => ({ code: null, stdout: '', stderr, isMissing })
  const isShell = isBatch(command)
  const line = isShell ? batchLine(command, args) : null
  if (isShell && line === null) return Promise.resolve(failed(`${command}: an argument holds a quote or a line break`))
  if (isShell && !isFound(command)) return Promise.resolve(failed(`${command}: not found`, true))
  return new Promise(resolve => {
    try {
      execFile(
        line ?? command,
        line === null ? args : [],
        { timeout: options.timeoutMs ?? TIMEOUT_MS, maxBuffer: MAX_BYTES, windowsHide: true, shell: isShell },
        (e, stdout, stderr) => {
          if (e === null) return resolve({ code: 0, stdout, stderr, isMissing: false })
          // An exit gives its number; a command that did not start, or printed too much, a name.
          resolve({ code: typeof e.code === 'number' ? e.code : null, stdout, stderr: stderr || e.message, isMissing: (e as { code?: unknown }).code === 'ENOENT' })
        },
      )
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
