import { assert, test } from 'orca/testing'

import type { Ran } from '../src/run'
import { LOG_LINES, logEnd, readable, toldErrors } from '../src/sources/checks'
import { createDetails, detailsOf } from '../src/sources/details'
import type { PullRef } from '../src/sources/details'
import type { Answer } from '../src/sources/github'
import { checks, pr } from './worker-fixtures'

const at = (text: string) => `2026-01-05T10:00:00.1234567Z ${text}`
const error = (message: string, path: string | null = null, line: number | null = null) => ({ message, path, line, url: null })

/** What GitHub answers for a pull request with one failed check. */
const ANSWER = {
  repository: {
    pullRequest: {
      body: 'Splits the total.',
      additions: 12,
      deletions: 3,
      changedFiles: 140,
      headRefOid: 'c0ffee',
      url: 'https://github.com/acme/shop/pull/66',
      commits: { totalCount: 2, nodes: [{ commit: { oid: 'a1', messageHeadline: 'One', messageBody: '', committedDate: '2026-01-05T09:00:00Z', url: 'https://github.com/acme/shop/commit/a1' } }, { commit: { oid: 'b2', messageHeadline: 'Two', messageBody: 'Why.\n', committedDate: '2026-01-05T10:00:00Z', url: 'https://github.com/acme/shop/commit/b2' } }] },
      files: { nodes: [{ path: 'src/a b.ts', additions: 12, deletions: 0, changeType: 'ADDED' }, { path: 'old.ts', additions: 0, deletions: 3, changeType: 'DELETED' }, { path: 'x', additions: 0, deletions: 0, changeType: 'CHANGED' }] },
      head: {
        nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [
          { databaseId: 7, conclusion: 'FAILURE', annotations: { nodes: [
            { path: 'src/a b.ts', message: 'Type error', annotationLevel: 'FAILURE', location: { start: { line: 4 } } },
            { path: 'src/a b.ts', message: 'Unused', annotationLevel: 'WARNING', location: { start: { line: 1 } } },
            { path: '.github', message: 'Process completed with exit code 1.', annotationLevel: 'FAILURE', location: { start: { line: 459 } } },
          ] } },
          { databaseId: 8, conclusion: 'SUCCESS', annotations: { nodes: [] } },
          {},
        ] } } } }],
      },
    },
  },
}

test('reads what a GitHub pull request holds, the last commit first', () => {
  const d = detailsOf(ANSWER, 'acme/shop')!
  assert.deepEqual([d.description, d.added, d.removed, d.fileCount, d.commitCount], ['Splits the total.', 12, 3, 140, 2])
  assert.deepEqual(d.commits.map(c => [c.sha, c.title, c.body, c.at]), [['b2', 'Two', 'Why.', Date.parse('2026-01-05T10:00:00Z')], ['a1', 'One', '', Date.parse('2026-01-05T09:00:00Z')]])
  assert.deepEqual(d.files.map(f => [f.path, f.change]), [['src/a b.ts', 'added'], ['old.ts', 'deleted'], ['x', 'modified']])
  // GitHub names a file in the page by the hash of its path.
  assert.equal(d.files[1]?.url, 'https://github.com/acme/shop/pull/66/files#diff-fcdc8616d2e2e15f43cdbb205da3ac039b07201f186e446a588755b22bf89dd9')
  assert.equal(detailsOf({ repository: { pullRequest: null } }, 'acme/shop'), null)
})

test('gives the errors of a failed check with their place, without what says nothing of why', () => {
  assert.deepEqual(detailsOf(ANSWER, 'acme/shop')!.errors, { 7: [{ message: 'Type error', path: 'src/a b.ts', line: 4, url: 'https://github.com/acme/shop/blob/c0ffee/src/a%20b.ts#L4' }] })
  for (const nothing of ['Process completed with exit code 1.', "Bash exited with code '1'.", "The process '/usr/bin/bash' failed with exit code 2", '']) assert.deepEqual(toldErrors([error(nothing)]), [], nothing)
  // Jobs that run the same tool report the same error.
  assert.deepEqual(toldErrors([error('Bad', 'a.ts', 1), error('Bad', 'a.ts', 1), error('Bad', 'a.ts', 2)]).length, 2)
})

test('the end of a job’s log is that of the step that failed, not of what cleans up after it', () => {
  const log = ['\ufeff' + at('##[group]Run npm ci'), at('##[endgroup]'), at('added 3 packages'), at('##[group]Run npm test'), at('npm test'), at('##[endgroup]'), at('##[group]a suite'), at('\u001b[31m1 failed\u001b[0m'), at('##[endgroup]'), at('##[error]Process completed with exit code 1.'), at('Post job cleanup.'), ''].join('\r\n')
  assert.deepEqual(logEnd(log), { step: 'Run npm test', lines: ['a suite', '1 failed', 'Error: Process completed with exit code 1.'], total: 3 })
  assert.ok(readable(log).startsWith('##[group]Run npm ci\n') && readable(log).endsWith('Post job cleanup.'))
})

test('a long log keeps its last lines and says how many there were, one with no mark its end', () => {
  const lines = Array.from({ length: 100 }, (_, i) => at(`line ${i}`))
  const end = logEnd(lines.join('\n'))
  assert.deepEqual([end.step, end.lines.length, end.lines.at(-1), end.total], [null, LOG_LINES, 'line 99', 100])
  assert.ok(logEnd(at('x'.repeat(5000))).lines[0]!.length < 600)
  // On Azure DevOps the log is the step's alone.
  assert.deepEqual(logEnd([at('##[section]Starting: Build'), at('src/a.ts(1,2): error TS1'), at('##[section]Finishing: Build')].join('\n'), 'Build'), { step: 'Build', lines: ['src/a.ts(1,2): error TS1'], total: 1 })
})

const PULL: PullRef = { forge: 'github', repo: 'acme/shop', pr: pr(), checks: checks({ state: 'failed', jobs: [{ name: 'test', state: 'failed', startedAt: 1, finishedAt: 2, id: '7' }] }) }
const ran = (over: Partial<Ran>): Ran => ({ code: 0, stdout: '', stderr: '', isMissing: false, ...over })

test('asks GitHub for one pull request, and says why it could not be read', async () => {
  const asked: unknown[] = []
  const reader = (answer: Partial<Answer>) => createDetails({ ask: async (_, variables) => (asked.push(variables), { status: 'ok', data: ANSWER, errors: [], isScopeMissing: false, ...answer }) })
  assert.equal((await reader({}).read(PULL) as { description: string }).description, 'Splits the total.')
  assert.deepEqual(asked, [{ owner: 'acme', name: 'shop', number: 66 }])
  assert.equal(await reader({ status: 'signed_out', data: null }).read(PULL), 'signed_out')
  assert.equal(await reader({ data: { repository: null } }).read(PULL), 'not_found')
})

test('a log is read once, with the option a recent gh asks for, and an older one does not know', async () => {
  const calls: string[][] = []
  const recent = createDetails({ run: async (_, args) => (calls.push(args), args.includes('--allow-escape-sequences') ? ran({ stdout: 'the log' }) : ran({ code: 1, stderr: 'pass --allow-escape-sequences to output it anyway' })) })
  assert.deepEqual([await recent.log(PULL, '7'), await recent.log(PULL, '7')], [{ text: 'the log', step: null }, { text: 'the log', step: null }])
  assert.deepEqual(calls.map(c => c.length), [2, 3])
  // A build run again keeps its id: its log is another.
  const again = { ...PULL, checks: checks({ jobs: [{ id: '7', name: 'Test', state: 'failed', startedAt: 1, finishedAt: 9 }] }) }
  await recent.log(again, '7')
  assert.equal(calls.length, 4)
  const old = createDetails({ run: async (_, args) => (args.length === 2 ? ran({ stdout: 'the log' }) : ran({ code: 1, stderr: 'unknown flag' })) })
  assert.equal((await old.log(PULL, '7'))?.text, 'the log')
  // A check another service runs has none.
  assert.equal(await createDetails({ run: async () => ran({ code: 1, stderr: 'HTTP 404' }) }).log(PULL, '7'), null)
})
