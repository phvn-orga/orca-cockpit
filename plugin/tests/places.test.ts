// The places of the trail, with what git says of each.

import { expect, test } from 'claude-code/testing'

import { MAX_UNTRACKED, chosenFrom, committedIn, nameOf, statusFrom, temporaryFrom } from '../hooks/places'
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
const statusRuns = (calls: string[]) => calls.filter(c => c.startsWith('git ') && c.includes(' status ')).map(c => c.split(' @ ')[1])

test('the current place comes first, each with its branch and its changes, one outside git with its name alone', { plugins: MODS }, async ($, on) => {
  const moves = `HEAD@{${NOW / 1000}} commit: One\n`
  const w = world(on, { git: { '/work/app': { ...repo('main', ' M a.ts\0'), moves }, '/work/widget-2': { ...repo('fix', 'A  b.ts\0?? c.ts\0'), moves } } })
  await $.session.start(START)
  // Another session committed in the first one: this one only read there.
  await says($, 'trail', [entry('/work/widget-2', NOW, { writers: ['main'] }), entry('/work/app', NOW - 1, { active: true }), entry('/home/notes', NOW - 2, { repo: null, files: ['/home/notes/sub/todo.md'] })])
  const git = { name: 'widget', remote: 'https://example.com/acme/widget.git' }
  expect((await w.state()).places).toEqual([
    { path: '/work/app', ...git, branch: 'main', staged: 0, modified: 1, untracked: 0, files: [{ path: 'a.ts', change: 'modified', isStaged: false }], branches: [], isCurrent: true, isWritten: false },
    { path: '/work/widget-2', ...git, branch: 'fix', staged: 1, modified: 0, untracked: 1, files: [{ path: 'b.ts', change: 'added', isStaged: true }, { path: 'c.ts', change: 'untracked', isStaged: false }], branches: ['fix'], isCurrent: false, isWritten: true },
    { path: '/home/notes', name: 'notes', remote: null, branch: null, staged: 0, modified: 0, untracked: 0, files: [{ path: 'sub/todo.md', change: 'written', isStaged: false }], isCurrent: false, isWritten: false },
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
  w.now.git['/work/app'] = repo('main', ' M a.ts\0')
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

test('the files git lists are counted and named, one in conflict as modified', () => {
  const lines = ['M  a', ' M b', 'MM c', ' D d', 'R  f', 'e', 'UU g', 'AA h', '?? i j', '']
  const { files, ...counts } = statusFrom(lines.join('\0'))
  expect(counts).toEqual({ staged: 3, modified: 5, untracked: 1 })
  expect(files.map(f => `${f.isStaged ? '+' : ''}${f.change[0]} ${f.path}`)).toEqual(['+m a', '+m c', '+r f', 'm b', 'm c', 'd d', 'm g', 'm h', 'u i j'])
  expect(statusFrom('')).toEqual({ staged: 0, modified: 0, untracked: 0, files: [] })
})

test('the branches committed on are told from those only checked out or pulled', () => {
  const log = (...moves: string[]) => moves.map((m, i) => `HEAD@{${1000 - i}} ${m}`).join('\n')
  const sha = 'a'.repeat(40)
  expect(committedIn(log('commit: Two', 'checkout: moving from fix to pay', 'commit (amend): One', 'checkout: moving from main to fix'), 'pay', 0)).toEqual(['pay', 'fix'])
  expect(committedIn(log('pull: Fast-forward', 'reset: moving to HEAD', 'checkout: moving from main to theirs'), 'theirs', 0)).toEqual([])
  // Commits on no branch, and those of another time.
  expect(committedIn(log(`checkout: moving from ${sha} to main`, 'commit: Loose', `checkout: moving from fix to ${sha}`, 'commit: One'), 'main', 0)).toEqual(['fix'])
  expect(committedIn(log('checkout: moving from fix to main', 'commit: Old'), 'main', 1_000_000)).toEqual([])
  // A rebase moves commits only when it has some to move.
  expect(committedIn(log('rebase (finish): returning to refs/heads/fix', 'rebase (start): checkout main'), 'fix', 0)).toEqual([])
  expect(committedIn(log('rebase (finish): returning to refs/heads/fix', 'rebase (pick): One', 'rebase (start): checkout main'), 'fix', 0)).toEqual(['fix'])
  // A branch renamed since goes by the name it has now.
  expect(committedIn(log('checkout: moving from pay to main', 'Branch: renamed refs/heads/draft to refs/heads/pay', 'checkout: moving from main to draft', 'checkout: moving from draft to main', 'commit: One'), 'main', 0)).toEqual(['pay'])
})

test('past too many untracked files, a new folder counts as one', { plugins: MODS }, async ($, on) => {
  const many = Array.from({ length: MAX_UNTRACKED + 1 }, (_, i) => `?? data/${i}\0`).join('')
  const w = world(on, { git: { '/work/app': { ...repo('main', many), short: '?? data/\0' } } })
  await $.session.start(START)
  await says($, 'trail', [entry('/work/app', NOW, { active: true })])
  const [p] = (await w.state()).places
  expect([p?.untracked, p?.files]).toEqual([1, [{ path: 'data/', change: 'untracked', isStaged: false }]])
})

test('a temporary folder is no place unless the session is in it, and its written files are told apart', () => {
  const temp = (path: string, given: object = {}) => entry(path, 1, { repo: null, temporary: true, writers: ['main'], ...given })
  const many = Array.from({ length: 20 }, (_, i) => temp(`/tmp/${i}`))
  const trail = [...many, temp('/tmp/scratch', { files: ['/tmp/scratch/a.csv'] }), temp('/tmp/read', { writers: [] }), entry('/work/app', 1)]
  expect(chosenFrom(trail).map(e => e.path)).toEqual(['/work/app'])
  expect(chosenFrom([temp('/tmp/here', { active: true })]).map(e => e.path)).toEqual(['/tmp/here'])
  // A repository cloned there stays a place.
  const clone = temp('/tmp/clone', { repo: '/tmp/clone/.git' })
  expect(chosenFrom([clone]).map(e => e.path)).toEqual(['/tmp/clone'])
  expect(temporaryFrom([clone])).toEqual({ files: [], folders: [] })
  const { files, folders } = temporaryFrom(trail)
  expect(files).toEqual(['/tmp/scratch/a.csv'])
  expect([folders.length, folders[0]]).toEqual([20, '/tmp/0'])
})

test("a repository is named by its remote, else by its folder; a folder outside git by its own name", () => {
  expect(nameOf({ path: '/w/x', repo: '/r/.git' }, 'git@example.com:acme/widget.git')).toBe('widget')
  expect(nameOf({ path: '/w/x', repo: '/r/.git' }, 'https://example.com/acme/widget/')).toBe('widget')
  expect(nameOf({ path: '/w/x', repo: '/r/gadget/.bare' }, null)).toBe('gadget')
  expect(nameOf({ path: 'C:/w/notes', repo: null }, null)).toBe('notes')
  expect(nameOf({ path: 'C:/w/x', repo: 'C:/r/gadget/.git' }, 'C:\\remotes\\widget.git')).toBe('widget')
})
