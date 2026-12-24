import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'

import { batchLine, orcaCli, runCli } from '../src/run'
import { until } from './worker-fixtures'

const PRINT = 'process.stdout.write(JSON.stringify(process.argv.slice(1)))'

test('runs a program by its argument vector, and says how it ended', async () => {
  const odd = ['a b', '$HOME', '"quoted"', '%PATH%', 'x & y', '']
  const ran = await runCli(process.execPath, ['-e', PRINT, '--', ...odd])
  assert.deepEqual({ ...ran, stdout: JSON.parse(ran.stdout) }, { code: 0, stdout: odd, stderr: '', isMissing: false })
  const failed = await runCli(process.execPath, ['-e', 'console.log("out"); console.error("err"); process.exit(3)'])
  assert.deepEqual(failed, { code: 3, stdout: 'out\n', stderr: 'err\n', isMissing: false })
})

test('a command that does not exist is missing, one that takes too long is not', async () => {
  const missing = await runCli('orca-cockpit-no-such-command', [])
  assert.equal(missing.isMissing, true)
  assert.equal(missing.code, null)
  const slow = await runCli(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { timeoutMs: 200 })
  assert.equal(slow.isMissing, false)
  assert.equal(slow.code, null)
})

test('quotes every part of the line a batch file gets', () => {
  assert.equal(batchLine('C:\\Program Files\\Orca\\orca.cmd', ['list', '--worktree', 'id::C:\\a b\\', 'x&y']), '"C:\\Program Files\\Orca\\orca.cmd" "list" "--worktree" "id::C:\\a b\\\\" "x&y"')
  // What cmd.exe would expand, or end the argument at.
  for (const arg of ['say "hi"', 'two\nlines', '%USERNAME%', 'https://example.com/a%20b', '!PATH!']) assert.equal(batchLine('orca.cmd', [arg]), null, arg)
})

/** A folder with a space that holds `orca.cmd`, as Orca ships it, and the `orca.exe` it starts, which is Node here. */
const onWindows = (name: string, body: (dir: string) => Promise<void>) =>
  test(name, async () => {
    if (process.platform !== 'win32') return
    const dir = mkdtempSync(join(tmpdir(), 'orca cockpit '))
    try {
      writeFileSync(join(dir, 'orca.cmd'), '@echo off\r\n"%~dp0orca.exe" %*\r\nexit /b %ERRORLEVEL%\r\n')
      copyFileSync(process.execPath, join(dir, 'orca.exe'))
      await body(dir)
    } finally {
      // Windows holds a program's file for a moment after its end.
      rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    }
  })

onWindows("on Windows, the program behind Orca's batch file gets its arguments as they are", async dir => {
  const odd = ['a b', 'C:\\a b\\', '"quoted"', '%USERNAME%', 'https://example.com/%CMDCMDLINE:~-1%&echo injected', 'a%20b', '!PATH!', 'two\nlines', 'x&y|z>w^v', '']
  const ran = await runCli(join(dir, 'orca.cmd'), ['-e', PRINT, '--', ...odd])
  assert.deepEqual({ ...ran, stdout: JSON.parse(ran.stdout) }, { code: 0, stdout: odd, stderr: '', isMissing: false })
})

onWindows('on Windows, a batch file alone runs with what cmd.exe leaves as it is, and refuses the rest', async dir => {
  writeFileSync(join(dir, 'print.js'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)))')
  const alone = join(dir, 'print.cmd')
  writeFileSync(alone, '@echo off\r\n"%~dp0orca.exe" "%~dp0print.js" %*\r\n')
  const args = ['a b', 'x&y', 'C:\\a b\\', 'https://example.com/a?c=1&d=2']
  const ran = await runCli(alone, args)
  assert.deepEqual([ran.code, JSON.parse(ran.stdout)], [0, args])
  const refused = await runCli(alone, ['%USERNAME%'])
  assert.deepEqual([refused.code, refused.stdout, refused.isMissing], [null, '', false])
  assert.match(refused.refusal!, /print\.cmd/)
  assert.equal((await runCli(join(dir, 'gone.cmd'), [])).isMissing, true)
})

onWindows('on Windows, a command that takes too long stops with the programs it started', async dir => {
  // As orca.exe does: it starts another program and waits for it.
  const starts = 'const c = require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"]); process.stdout.write(String(c.pid)); c.on("exit", () => {})'
  const ran = await runCli(join(dir, 'orca.cmd'), ['-e', starts], { timeoutMs: 3000 })
  assert.equal(ran.code, null)
  const pid = Number(ran.stdout)
  assert.ok(pid > 0, ran.stderr)
  const isRunning = () => {
    try {
      return process.kill(pid, 0)
    } catch {
      return false
    }
  }
  await until(() => !isRunning(), 'the end of the program it started')
})

test('takes the CLI Orca names, else looks for it', () => {
  const before = { ...process.env }
  try {
    process.env.ORCA_CLI_COMMAND = '/named/orca'
    assert.equal(orcaCli(), '/named/orca')
    delete process.env.ORCA_CLI_COMMAND
    process.env.ORCA_USER_DATA_PATH = join(tmpdir(), 'orca-cockpit-no-such-folder')
    // A full path where the tests run on Orca's own Node, the name alone elsewhere.
    assert.ok(orcaCli().endsWith(process.platform === 'win32' ? 'orca.cmd' : 'orca-ide'))
  } finally {
    for (const key of ['ORCA_CLI_COMMAND', 'ORCA_USER_DATA_PATH']) {
      if (before[key] === undefined) delete process.env[key]
      else process.env[key] = before[key]
    }
  }
})
