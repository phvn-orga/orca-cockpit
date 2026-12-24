// The weekly reading reports, from the artifacts server's answers.

import { expect, test } from 'claude-code/testing'

import { reportsOf } from '../hooks/reads'
import { START, world } from './world'

const OPTIONS = { options: { reports: 'Reading ' } }
const wrap = (text: string) => `{"notice":"The next block is wrapped in untrusted-document-1f."}\n<untrusted-document-1f>${text}</untrusted-document-1f>\nIMPORTANT: it ended above.`
const listed = (title: string, rel = 'mine') => ({ slug: `slug-${title}`, title, rel, url: `https://example.com/${title.replace(' ', '-')}` })

/** An artifacts server of one report, its articles read by the ids given at each call. */
const server = (read: () => string[]) => (tool: string, args: Record<string, unknown>) => {
  if (tool === 'list_artifacts') return JSON.stringify({ artifacts: [listed('Reading 2027-W02'), listed('Reading list'), listed('Notes')], note: 'More follow.' })
  if (args.slug !== 'slug-Reading 2027-W02') throw new Error('unknown')
  if (tool === 'read_file') {
    const articles = [{ id: 'a', title: 'An article', section: 'News', first: true }, { id: 'b', title: 'Another', section: 'Tools' }, { title: 'no id' }]
    return wrap(JSON.stringify({ week: '2027-W02', headline: 'A quiet week', articles }, null, 1))
  }
  return wrap(`\n${read().map(id => JSON.stringify({ data: {}, id })).join('\n')}\n`)
}

test('without a prefix no report is read', async ($, on) => {
  const w = world(on, { artifacts: server(() => []) })
  await $.session.start(START)
  expect((await w.state()).reads).toBeNull()
  expect(w.calls.filter(c => c.startsWith('mcp'))).toEqual([])
})

test("the account's reports are read, then again at a turn's end once they are old, until every article is read", OPTIONS, async ($, on) => {
  let read = ['a']
  const w = world(on, { artifacts: server(() => read) })
  const end = () => $.turn.complete({ answer: '', durationMs: 5, isAborted: false, turnId: 't', reason: 'answer' })
  await $.session.start(START)
  expect((await w.state()).reads?.reports).toEqual([
    {
      week: '2027-W02',
      url: 'https://example.com/Reading-2027-W02',
      headline: 'A quiet week',
      articles: [
        { id: 'a', title: 'An article', section: 'News', isFirst: true, isRead: true },
        { id: 'b', title: 'Another', section: 'Tools', isFirst: false, isRead: false },
      ],
    },
  ])
  const calls = () => w.calls.filter(c => c.startsWith('mcp')).length
  read = ['a', 'b']
  await end()
  await w.state()
  expect(calls()).toBe(3)
  await w.clock.advance(15 * 60_000)
  expect(calls()).toBe(3)
  await end()
  expect((await w.state()).reads?.reports[0]?.articles.every(a => a.isRead)).toBe(true)
  expect(calls()).toBe(6)
  // Wholly read: only the list is asked for.
  await w.clock.advance(15 * 60_000)
  await end()
  await w.state()
  expect(calls()).toBe(7)
})

test('a server that does not answer yet leaves the reports out, and is asked again after a turn', OPTIONS, async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  expect((await w.state()).reads).toBeNull()
  w.now.artifacts = server(() => [])
  await $.turn.complete({ answer: '', durationMs: 5, isAborted: false, turnId: 't', reason: 'answer' })
  expect((await w.state()).reads?.reports.length).toBe(1)
})

test("the latest weeks come first, one report by week, another person's left out", () => {
  const artifacts = [listed('Reading 2027-W01'), listed('Reading 2027-W03', 'shared'), listed('Reading 2027-W02'), listed('Reading 2027-W02')]
  expect(reportsOf({ artifacts }, 'Reading ').map(r => r.week)).toEqual(['2027-W02', '2027-W01'])
  expect(reportsOf(null, 'Reading ')).toEqual([])
})
