import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'

import { TEXT_MAX, textCopy, workspaceOf } from '../src/files'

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
