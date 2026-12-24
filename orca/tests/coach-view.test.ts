import { assert, test } from 'orca/testing'

import type { SessionCoach } from '../src/api'
import { parseLines } from '../src/coach-rules'
import { esc } from '../src/format'
import type { Sheet } from '../src/view/coach'
import { coachRow, coachSheet, isReadable, isSameRules, linesOf, litUp, offersAt, offersMenu, rulesOf, settingOf, verdictFor, withOffer } from '../src/view/coach'
import { ACCOUNT, NOW, TODAY, task } from './tasks-fixture'

const coach = (over: Partial<SessionCoach> = {}): SessionCoach => ({ blocking: [], readAt: null, pausedUntil: null, isFree: false, block: 'timed', except: '', ...over })
const sheet = (block: string[], over: Partial<Sheet> = {}): Sheet => ({ rules: { block, except: [] }, sending: null, error: null, offered: null, ...over })
const values = (text: string, caret = text.length) => offersAt(text, caret, ACCOUNT).list.map(o => o.value)

test("a setting splits into the coach's own lines, and comes back as one", () => {
  const setting = 'timed, @"to read", #"a, b" from 9:00\n once'
  const lines = linesOf(setting)
  assert.deepEqual(lines, ['timed', '@"to read"', '#"a, b" from 9:00', 'once'])
  const read = parseLines(settingOf(lines))
  assert.deepEqual('error' in read ? read : read.map(r => r.text), lines)
  assert.equal(settingOf([' timed ', '', '  ']), 'timed')
  assert.equal(isSameRules({ block: ['timed', ''], except: [] }, { block: ['timed'], except: [] }), true)
  assert.deepEqual([isReadable({ block: ['timed', ''], except: [] }), isReadable({ block: ['timed from'], except: [] })], [true, false])
})

test('each word offered makes, or starts, a rule the coach accepts', () => {
  const seen = new Set<string>()
  const walk = (text: string, depth: number) => {
    for (const o of offersAt(text, text.length, ACCOUNT).list) {
      const next = text + o.value
      if (seen.has(next)) continue
      seen.add(next)
      const read = parseLines(next)
      // `from`, `on` and `outside` still wait for what they are about.
      if ('error' in read) assert.match(next, / (from|on|outside)$/, `${next}: ${read.error}`)
      if (depth > 1) walk(`${next} `, depth - 1)
    }
  }
  walk('', 3)
  assert.ok(seen.has('timed from 09:00') && seen.has('@"to read" on mon-fri') && seen.has('#Garden p2 recurring'))
})

test('what is offered follows what the rule says already and what is typed', () => {
  assert.deepEqual(values('re'), ['recurring'])
  assert.deepEqual(values('#'), ['#Inbox', '#Home', '#Garden', '#Admin'])
  assert.deepEqual(values('@to'), ['@"to read"'])
  assert.deepEqual(values('timed un'), [])
  assert.deepEqual(values('timed from 14'), ['14:00', '14:30'])
  assert.ok(!values('timed ').includes('untimed') && !values('#Home ').some(v => v.startsWith('#')))
  // A comma starts another rule, and a whole word needs no help.
  assert.ok(values('timed, ').includes('untimed'))
  assert.deepEqual(values('recurring'), [])
})

test('a word offered takes the place of the one at the caret', () => {
  const take = (text: string, caret: number) => {
    const offers = offersAt(text, caret, ACCOUNT)
    return withOffer(text, caret, offers, offers.list[0]!)
  }
  assert.deepEqual(take('@er', 3), { text: '@errand ', caret: 8 })
  assert.deepEqual(take('#ga from 9:00', 2), { text: '#Garden from 9:00', caret: 8 })
  assert.deepEqual(take('timed, @er, once', 10), { text: 'timed, @errand , once', caret: 15 })
})

test('the words a rule understands are lit up, each on its own colour, and the others are not', () => {
  const lit = (text: string) => [...litUp(text, ACCOUNT).matchAll(/<mark style="--c:([^"]+)">([^<]+)/g)].map(m => `${m[2]} ${m[1]}`)
  assert.deepEqual(lit('@errand timed p1 from 9:00 mon'), ['@errand #dd4466', 'timed var(--ac)', 'p1 var(--bad)', 'from var(--s2)', '9:00 var(--s2)', 'mon var(--s2)'])
  assert.deepEqual(lit('@nobody mon 9:00'), [])
  assert.equal(litUp('<b> timed', ACCOUNT), `${esc('<b>')} <mark style="--c:var(--ac)">timed</mark>`)
})

test("a task's place under rules is the coach's own answer", () => {
  const fields = { projectId: 'garden', sectionId: '', labels: [], priority: 4, date: TODAY, time: '', recurrence: '' }
  const under = (block: string, over = {}) => verdictFor('x', { ...fields, ...over }, ACCOUNT, { block: [block], except: [] }, NOW)
  // The API's priority 4 is the coach's p1; a project compares by its own name.
  assert.equal(under('#garden p1')?.kind, 'blocks')
  assert.equal(under('p4')?.kind, 'never')
  assert.deepEqual(under('timed', { time: '20:00' }), { kind: 'later', at: '20:00', rule: 'timed' })
  assert.equal(under('timed', { date: '' }), null)
})

test('the row says what the coach does, and what to press', () => {
  const row = (c: SessionCoach | null, n = 0) => coachRow(c, n, NOW)
  assert.match(row(coach(), 2), /2 blocking.*Pause 1h.*Coach settings/)
  assert.match(row(coach()), /Nothing blocks/)
  assert.match(row(coach({ pausedUntil: NOW + 3_600_000 })), /Paused until 19:42<.*Resume/)
  assert.match(row(coach({ pausedUntil: NOW - 1 })), /Nothing blocks/)
  assert.match(row(coach({ isFree: true })), /Off for this conversation.*Resume/)
  assert.ok(!row(null).includes('<button'))
})

test('the settings flag a line that does not read, and only save what does and differs', () => {
  const saved = rulesOf(coach())
  const draw = (s: Sheet, own: typeof saved | null = saved) => coachSheet(s, own, [task({ id: 'a', content: 'Mow <the> lawn', due: `${TODAY}T09:00:00` })], ACCOUNT, NOW)
  const canSave = (html: string) => !/data-f="save" disabled/.test(html)
  assert.equal(canSave(draw(sheet(['timed']))), false)
  assert.match(draw(sheet(['timed'])), /Same as in Claude Code/)
  assert.equal(canSave(draw(sheet(['once']))), true)
  const wrong = draw(sheet(['timed', 'gardens']))
  assert.equal(canSave(wrong), false)
  assert.match(wrong, /value="gardens"[^>]*aria-invalid="true"/)
  assert.ok(wrong.includes(`class="er">${esc('"gardens" is not a word')}`))
  // Between `from` and its hour it only is not finished.
  assert.match(draw(sheet(['timed from '])), /aria-invalid="false"/)
  assert.ok(draw(sheet(['timed'])).includes(`${esc('Mow <the> lawn')}</span><small>Blocks`))
  // Why the coach refused, and that nothing listens.
  assert.match(draw(sheet(['once'], { error: 'Not this one' })), /var\(--bad\)">Not this one/)
  assert.match(draw(sheet(['once']), null), /No live session: nothing can be saved/)
  assert.equal(canSave(draw(sheet(['once']), null)), false)
  assert.equal(canSave(draw(sheet(['once'], { sending: { rules: saved, refusedAt: null } }))), false)
})

test('the suggestions name their groups once, with the one Enter takes selected', () => {
  const html = offersMenu({ key: 'block', index: 0, offers: offersAt('', 0, ACCOUNT), chosen: 1 })
  assert.deepEqual([...html.matchAll(/<h5[^>]*>([^<]+)/g)].map(m => m[1]), ['Tasks', 'Projects', 'Labels', 'Priority'])
  assert.match(html, /id="ac-1"[^>]*aria-selected="true"/)
  assert.equal(html.match(/aria-selected="true"/g)?.length, 1)
})

test('a pause asked for shows until the session makes it, and is not asked twice', () => {
  const row = coachRow(coach(), 1, NOW, { isOn: true, when: 'when the turn ends' })
  assert.match(row, /Pauses when the turn ends/)
  assert.match(row, /data-a="pause"[^>]* disabled/)
  assert.match(coachRow(coach({ pausedUntil: NOW + 3_600_000 }), 1, NOW, { isOn: false, when: 'in a moment' }), /Resumes in a moment.*data-a="resume"[^>]* disabled/)
})
