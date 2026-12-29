import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { assert, test } from 'orca/testing'

import { TEXT_MAX, copyInto, copyPath, textCopy, workspaceOf } from '../src/files'

const workspaces = [
  { id: 'root', kind: 'folder', path: '/w/epic', hostId: null },
  { id: 'repo', kind: 'worktree', path: '/w/epic/repo', hostId: 'local' },
  { id: 'nested', kind: 'worktree', path: '/w/epic/repo/.trees/x', hostId: 'local' },
  { id: 'sub', kind: 'folder', path: '/w/epic/repo/docs' },
  { id: 'other', kind: 'worktree', path: '/w/other', hostId: 'local' },
  { id: 'far', path: '/w/far', hostId: 'remote' },
  { id: 'win', path: 'C:\\Work\\app' },
]

test('the workspace of a file is the session’s own folder when it holds it, else the deepest of its host', () => {
  assert.equal(workspaceOf('/w/epic/repo/a.ts', workspaces, 'root'), 'root')
  assert.equal(workspaceOf('/w/epic/repo/a.ts', workspaces, 'other'), 'repo')
  assert.equal(workspaceOf('/w/other/a.ts', workspaces, 'root'), 'other')
  assert.equal(workspaceOf('/w/epic/repo/docs/a.md', workspaces, 'repo'), 'repo')
  assert.equal(workspaceOf('/w/epic/repo/.trees/x/a.ts', workspaces, 'repo'), 'nested')
  assert.equal(workspaceOf('/w/others/a.ts', workspaces, 'root'), null)
  assert.equal(workspaceOf('/w/far/a.ts', workspaces, 'root'), null)
  assert.equal(workspaceOf('c:/work/APP/a.ts', workspaces, 'root'), 'win')
})

test('shows as text no file that is binary, too large or not there', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orca-text-'))
  await writeFile(join(dir, 'bin'), new Uint8Array([1, 0, 2]))
  await writeFile(join(dir, 'big'), 'a'.repeat(TEXT_MAX + 1))
  assert.deepEqual(await textCopy(join(dir, 'bin'), dir), { reason: 'Not a text file' })
  assert.deepEqual(await textCopy(join(dir, 'big'), dir), { reason: 'Too large to show here' })
  assert.deepEqual(await textCopy(join(dir, 'gone'), dir), { reason: 'This file cannot be read' })
  await rm(dir, { recursive: true, force: true })
})

test('a copy is named after the whole path of its original', () => {
  const at = (path: string) => copyPath(path, '/w').replaceAll('\\', '/')
  assert.equal(at('/tmp/x/../a b.md'), '/w/.drafts/copy-of/tmp/a b.md')
  assert.equal(at('C:\\Temp\\a.md'), '/w/.drafts/copy-of/C/Temp/a.md')
  assert.equal(at('c:/Temp/a.md'), '/w/.drafts/copy-of/c/Temp/a.md')
  assert.equal(at('\\\\server\\share\\a.md'), '/w/.drafts/copy-of/server/share/a.md')
})

test('a copy follows its original, and what the person changed in it is never lost', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orca-copy-'))
  const folder = await mkdtemp(join(tmpdir(), 'orca-workspace-'))
  const path = join(dir, 'a.md')
  const text = (file: string) => readFile(file, 'utf8')
  const open = () => copyInto(path, folder, join(dir, 'records'))
  await writeFile(path, 'one')
  const copy = await open()
  assert.equal(copy, copyPath(path, folder))
  assert.deepEqual([await text(copy), await text(join(folder, '.drafts', '.gitignore'))], ['one', '*\n'])
  await writeFile(path, 'two')
  await open()
  assert.equal(await text(copy), 'two')
  // The original is the same: the person finds their copy as they left it.
  await writeFile(copy, 'mine')
  await open()
  assert.equal(await text(copy), 'mine')
  for (const [original, mine] of [['three', 'mine again'], ['four', '']] as const) {
    await writeFile(path, original)
    await open()
    assert.equal(await text(copy), original)
    await writeFile(copy, mine)
  }
  await writeFile(path, 'five')
  await open()
  assert.deepEqual((await readdir(dirname(copy))).sort(), ['a.edited-2.md', 'a.edited-3.md', 'a.edited.md', basename(copy)].sort())
  assert.deepEqual(await Promise.all(['a.edited.md', 'a.edited-2.md', 'a.edited-3.md', 'a.md'].map(f => text(join(dirname(copy), f)))), ['mine', 'mine again', '', 'five'])
  // Pressed twice at once: one edit, set aside once.
  await writeFile(copy, 'last')
  await writeFile(path, 'six')
  assert.deepEqual(await Promise.all([open(), open()]), [copy, copy])
  assert.equal(await text(join(dirname(copy), 'a.edited-4.md')), 'last')
  assert.equal((await readdir(dirname(copy))).length, 5)
  if (process.platform !== 'win32') assert.deepEqual([(await stat(copy)).mode & 0o777, (await stat(dirname(copy))).mode & 0o777], [0o600, 0o700])
  // A workspace that is gone is not made again.
  await rm(folder, { recursive: true })
  await assert.rejects(open())
  await assert.rejects(readdir(folder))
  await rm(dir, { recursive: true, force: true })
})

test('a `.drafts` folder the project already has keeps its own rules', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'orca-workspace-'))
  await mkdir(join(folder, '.drafts'))
  await writeFile(join(folder, 'a.md'), 'one')
  await copyInto(join(folder, 'a.md'), folder, join(folder, 'records'))
  assert.deepEqual(await readdir(join(folder, '.drafts')), ['copy-of'])
  assert.equal(await readFile(join(folder, '.drafts', 'copy-of', '.gitignore'), 'utf8'), '*\n')
  await rm(folder, { recursive: true, force: true })
})
