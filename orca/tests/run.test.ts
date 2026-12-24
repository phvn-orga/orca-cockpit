import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'

import { batchLine, orcaCli, runCli } from '../src/run'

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
  assert.equal(batchLine('orca.cmd', ['say "hi"']), null)
  assert.equal(batchLine('orca.cmd', ['two\nlines']), null)
})

test('on Windows, runs a batch file in a folder with a space', async () => {
  if (process.platform !== 'win32') return
  const dir = mkdtempSync(join(tmpdir(), 'orca cockpit '))
  try {
    writeFileSync(join(dir, 'print.js'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)))')
    writeFileSync(join(dir, 'print.cmd'), '@echo off\r\nnode "%~dp0print.js" %*\r\n')
    const args = ['a b', 'x&y', 'C:\\a b\\', 'https://example.com/a%20b?c=1&d=2']
    const ran = await runCli(join(dir, 'print.cmd'), args)
    assert.equal(ran.code, 0)
    assert.deepEqual(JSON.parse(ran.stdout), args)
    assert.equal((await runCli(join(dir, 'gone.cmd'), [])).isMissing, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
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
