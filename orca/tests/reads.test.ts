import { assert, test } from 'orca/testing'

import { EMPTY_LIVE } from '../src/model'
import { articleUrl, isoWeek, readsBadge, readsTab, weekName } from '../src/view/reads'
import { scene } from './sample'

const { live } = scene('busy')
const closed = { week: null, opened: new Set<string>() }

test('names a week as the reports do, across the ends of a year', () => {
  const week = (y: number, m: number, d: number) => isoWeek(new Date(y, m - 1, d, 12).getTime())
  assert.deepEqual([week(2026, 1, 1), week(2027, 1, 3), week(2027, 1, 4), week(2026, 12, 20)], ['2026-W01', '2026-W53', '2027-W01', '2026-W51'])
  assert.equal(weekName('2026-W05'), 'Week 5')
})

test('counts the unread articles of the latest report, without those opened here', () => {
  assert.equal(readsBadge(live, closed), 4)
  assert.equal(readsBadge(live, { week: null, opened: new Set(['2026-W52:a1']) }), 3)
  assert.equal(readsBadge(EMPTY_LIVE, closed), null)
})

test('opens an article at its place in the report', () => {
  const [report] = live.reads!.reports
  assert.equal(articleUrl({ ...report!, url: 'https://example.com/r#top' }, 'a 1'), 'https://example.com/r#a%201')
})

test('without a reading, says how to get one; without a report, that there is none', () => {
  const draw = (reads: typeof live.reads) => readsTab({ ...live, reads }, closed, Date.now())
  assert.match(draw(null), /<code>\/config<\/code>.*Weekly reading reports/)
  assert.match(draw({ at: 0, reports: [] }), /No report yet/)
})

test('goes back to the list when the open week is gone', () => {
  const html = readsTab(live, { week: '2020-W01', opened: new Set() }, Date.now())
  assert.ok(html.includes('Small databases that outgrow their server'))
})
