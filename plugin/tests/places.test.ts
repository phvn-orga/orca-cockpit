// The places of the trail, with what git says of each.

import { expect, test } from 'claude-code/testing'

import { chosenFrom, countsFrom, nameOf } from '../hooks/places'
import { MODS, NOW, START, says, world } from './world'

const entry = (path: string, lastAt: number, given: object = {}) => ({
  path,
  repo: `${path}/.git` as string | null,
  readers: [],
  writers: [] as ('main' | 'subagent' | 'workflow')[],
  firstAt: lastAt,
  lastAt,
  active: false,
  ...given,
})
const repo = (branch: string, status = '') => ({ branch, remote: 'https://example.com/acme/widget.git', status })
const statusRuns = (calls: string[]) => calls.filter(c => c.startsWith('git ')).map(c => c.split(' @ ')[1])

test('the current place comes first, each with its branch and its changes, one outside git with its name alone', { plugins: MODS }, async ($, on) => {
  const w = world(on, { git: { '/work/app': repo('main', ' M a.ts\n'), '/work/widget-2': repo('fix', 'A  b.ts\n?? c.ts\n') } })
  await $.session.start(START)
  await says($, 'trail', [entry('/work/widget-2', NOW, { writers: ['main'] }), entry('/work/app', NOW - 1, { active: true }), entry('/tmp/notes', NOW - 2, { repo: null })])
  const git = { name: 'widget', remote: 'https://example.com/acme/widget.git' }
  expect((await w.state()).places).toEqual([
    { path: '/work/app', ...git, branch: 'main', staged: 0, modified: 1, untracked: 0, isCurrent: true, isWritten: false },
    { path: '/work/widget-2', ...git, branch: 'fix', staged: 1, modified: 0, untracked: 1, isCurrent: false, isWritten: true },
    { path: '/tmp/notes', name: 'notes', remote: null, branch: null, staged: 0, modified: 0, untracked: 0, isCurrent: false, isWritten: false },
  ])
})

test('git is read again after a turn, and after a changing tool where it worked, never on its own', { plugins: MODS }, async ($, on) => {
  const w = world(on, { git: { '/work/app': repo('main'), '/work/lib': repo('main') } })
  await $.session.start(START)
  const [app, lib] = [entry('/work/app', NOW, { active: true }), entry('/work/lib', NOW - 1)]
  await says($, 'trail', [app, lib])
  await w.state()
  w.calls.length = 0
  await w.clock.advance(3_600_000)
  await says($, 'topics', [])
  await w.state()
  expect(statusRuns(w.calls)).toEqual([])

  const at = await w.clock.now()
  await $.tool.run({ tool: 'Read', file_path: '/work/app/a.ts', tool_use_id: 'u1' } as never)
  await says($, 'trail', [{ ...app, lastAt: at + 1 }, lib])
  await w.state()
  expect(statusRuns(w.calls)).toEqual([])
  await $.tool.run({ tool: 'Bash', command: 'make', tool_use_id: 'u2' } as never)
  await w.state()
  expect(statusRuns(w.calls)).toEqual(['/work/app'])

  await $.turn.complete({ answer: '', durationMs: 5, isAborted: false, turnId: 't', reason: 'answer' })
  await w.state()
  expect(statusRuns(w.calls)).toEqual(['/work/app', '/work/app', '/work/lib'])
})

test('what git did not tell stays as it last did, and is unknown until it told', { plugins: MODS }, async ($, on) => {
  const w = world(on)
  const place = async () => {
    const [p] = (await w.state()).places
    return p && [p.name, p.branch, p.staged, p.modified, p.untracked]
  }
  const end = () => $.turn.complete({ answer: '', durationMs: 5, isAborted: false, turnId: 't', reason: 'answer' })
  await $.session.start(START)
  await says($, 'trail', [entry('/work/app', NOW, { active: true })])
  expect(await place()).toEqual(['app', null, null, null, null])
  w.now.git['/work/app'] = repo('main', ' M a.ts\n')
  await end()
  expect(await place()).toEqual(['widget', 'main', 0, 1, 0])
  // The status alone fails, then git altogether.
  w.now.git['/work/app'] = { ...repo('fix'), status: null }
  await end()
  expect(await place()).toEqual(['widget', 'fix', 0, 1, 0])
  w.now.git = {}
  await end()
  expect(await place()).toEqual(['widget', 'fix', 0, 1, 0])
})

test('past the bound, the places only read leave before those written in', () => {
  const read = Array.from({ length: 20 }, (_, i) => entry(`/read/${i}`, 100 - i))
  const chosen = chosenFrom([...read, entry('/written', 5, { writers: ['main'] }), entry('/here', 1, { active: true })]).map(e => e.path)
  expect(chosen.length).toBe(12)
  expect([chosen[0], chosen[1], chosen.at(-1)]).toEqual(['/here', '/read/0', '/written'])
})

test('the files git lists are counted, one in conflict as modified, on Windows line ends too', () => {
  const lines = ['M  a', ' M b', 'MM c', ' D d', 'R  e -> f', 'UU g', 'AA h', '?? i', '']
  expect(countsFrom(lines.join('\n'))).toEqual({ staged: 3, modified: 5, untracked: 1 })
  expect(countsFrom(lines.join('\r\n'))).toEqual({ staged: 3, modified: 5, untracked: 1 })
  expect(countsFrom('')).toEqual({ staged: 0, modified: 0, untracked: 0 })
})

test("a repository is named by its remote, else by its folder; a folder outside git by its own name", () => {
  expect(nameOf({ path: '/w/x', repo: '/r/.git' }, 'git@example.com:acme/widget.git')).toBe('widget')
  expect(nameOf({ path: '/w/x', repo: '/r/.git' }, 'https://example.com/acme/widget/')).toBe('widget')
  expect(nameOf({ path: '/w/x', repo: '/r/gadget/.bare' }, null)).toBe('gadget')
  expect(nameOf({ path: 'C:/w/notes', repo: null }, null)).toBe('notes')
  expect(nameOf({ path: 'C:/w/x', repo: 'C:/r/gadget/.git' }, 'C:\\remotes\\widget.git')).toBe('widget')
})
