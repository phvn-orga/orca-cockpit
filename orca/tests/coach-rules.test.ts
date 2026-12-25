// The coach's own cases for its rules, on the panel's copy of them: the same
// lines must be read, and refused, on both sides.

import { assert, test } from 'orca/testing'

import { blockingTasks, describeRule, parseLines, parseRules, verdictOf } from '../src/coach-rules'
import type { Rules, Task } from '../src/coach-rules'

// The week the tests live in: Monday 5 to Sunday 11 January 2026.
const MON = 5
const WED = 7
const SAT = 10
const SUN = 11
const at = (day: number, hour: string) => new Date(2026, 0, day, Number(hour.slice(0, 2)), Number(hour.slice(3))).getTime()
const due = (day: number, time: string | null = null) => ({ day: `2026-01-${String(day).padStart(2, '0')}`, time })
const task = (over: Partial<Task> = {}): Task => ({ id: 't', title: 'a task', due: due(WED), isRecurring: false, labels: [], project: null, priority: 4, ...over })

const rulesOf = (block: string, except = ''): Rules => {
  const r = parseRules(block, except)
  if ('error' in r) throw new Error(r.error)
  return r
}
const errorOf = (text: string) => {
  const r = parseLines(text)
  return 'error' in r ? r.error : 'no error'
}
const blocks = (t: Task, rules: Rules, now: number) => blockingTasks([t], rules, now).length === 1

const RULES = rulesOf('timed, recurring from 10:00', '@garden, @errand outside tue, @desk outside mon-thu 11:00-15:00')

test('a task blocks from its hour, a routine without one from the hour of its line', () => {
  const evening = task({ due: due(WED, '18:00') })
  assert.deepEqual([blocks(evening, RULES, at(WED, '17:59')), blocks(evening, RULES, at(WED, '18:00'))], [false, true])
  assert.deepEqual(verdictOf(evening, RULES, at(WED + 1, '00:10')), { kind: 'blocks', since: null, rule: 'timed' })
  const routine = task({ isRecurring: true })
  assert.deepEqual([blocks(routine, RULES, at(WED, '09:59')), blocks(routine, RULES, at(WED, '10:00'))], [false, true])
  assert.equal(blocks(task(), RULES, at(WED + 1, '23:00')), false)
  assert.deepEqual(verdictOf(task({ due: due(WED + 1, '06:00') }), RULES, at(WED, '12:00')), { kind: 'never', except: null })
})

test('an except line wins, on its days and hours only', () => {
  const desk = task({ isRecurring: true, labels: ['desk'], due: due(MON) })
  assert.deepEqual([blocks(desk, RULES, at(WED, '14:59')), blocks(desk, RULES, at(WED, '15:00')), blocks(desk, RULES, at(SAT, '12:00'))], [true, false, false])
  assert.deepEqual(verdictOf(desk, RULES, at(WED, '10:30')), { kind: 'later', at: '11:00', rule: 'recurring from 10:00' })
  assert.deepEqual(verdictOf(task({ labels: ['garden'], due: due(MON, '09:00') }), RULES, at(WED, '12:00')), { kind: 'never', except: '@garden' })
})

test('the selectors of a line all have to match', () => {
  const rules = rulesOf('@a @b p1 untimed')
  assert.equal(blocks(task({ priority: 1, labels: ['b', 'c', 'a'] }), rules, at(WED, '12:00')), true)
  assert.equal(blocks(task({ priority: 1, labels: ['a'] }), rules, at(WED, '12:00')), false)
  assert.equal(blocks(task({ labels: ['a', 'b'] }), rules, at(WED, '12:00')), false)
  assert.equal(blocks(task({ priority: 1, labels: ['a', 'b'], due: due(WED, '08:00') }), rules, at(WED, '12:00')), false)
})

test('a name compares without case nor what surrounds it, accents counting', () => {
  const isIn = (line: string, project: string | null) => blocks(task({ project }), rulesOf(line), at(WED, '12:00'))
  assert.equal(isIn('#home', '🏠 Home'), true)
  assert.equal(isIn('#"Home, sweet home"', 'home, sweet HOME ❤️'), true)
  // The same accent, composed on one side and not on the other.
  assert.equal(isIn('#e\u0301te\u0301', '\u00c9t\u00e9'), true)
  assert.equal(isIn('#ete', '\u00c9t\u00e9'), false)
  assert.equal(isIn('#home', 'Homework'), false)
  assert.equal(isIn('#home', null), false)
})

test('days may wrap over the week, and a day may end at 24:00', () => {
  const rules = rulesOf('untimed ON Sat-Mon 20:00-24:00')
  const days = [MON, MON + 1, SAT - 1, SAT, SUN].map(d => blocks(task({ due: due(MON) }), rules, at(d, '23:59')))
  assert.deepEqual(days, [true, false, false, true, true])
})

test('lines are separated by commas or newlines, and empty ones are no line', () => {
  const lines = parseLines(' timed ,\r\n@"a, b"\n\n, once,')
  assert.deepEqual('error' in lines ? lines : lines.map(l => l.text), ['timed', '@"a, b"', 'once'])
  assert.deepEqual(parseLines(' '), [])
})

test('a line reads in plain English', () => {
  const lines = parseLines('recurring from 8:00, @errand outside sun, once untimed p1 @a @b #"Around the house" on mon-fri sun 10:00-16:00')
  if ('error' in lines) throw new Error(lines.error)
  assert.deepEqual(lines.map(describeRule), [
    'recurring tasks, from 08:00',
    'tasks labelled errand, outside Sunday',
    'one-off tasks without an hour of priority 1 labelled a and b in Around the house, on Monday to Friday and Sunday 10:00-16:00',
  ])
})

test('a line that does not read says which word and what is accepted', () => {
  assert.equal(errorOf('timed, gardens'), '"gardens" is not a word a line knows: @label, #project, p1 to p4, recurring, once, timed, untimed, then from, on or outside.')
  for (const [line, part] of [
    ['from 08:00', '"from 08:00" names no task'],
    ['#a #b', '"#b" contradicts the same line, a task is in one project: write two lines'],
    ['p1 p2', '"p2" contradicts'],
    ['recurring once', '"once" contradicts'],
    ['timed untimed', '"untimed" contradicts'],
    ['#"Around the house, timed', '"#"Around the house, timed" is not a full name'],
    ['timed @', '"@" is not a full name'],
    ['timed from', '"from" needs an hour'],
    ['timed from 24:00', '"24:00" is not an hour'],
    ['timed from 08:00-18:00', 'or on 08:00-18:00'],
    ['timed outside', '"outside" needs days or hours'],
    ['timed on monday', '"monday" is not a day'],
    ['timed on 08:00', '"08:00" is not a range of hours'],
    ['timed on 22:00-06:00', '"22:00-06:00" has to end after it starts'],
    ['timed on 08:00-08:00', 'has to end after it starts'],
    ['timed from 08:00 recurring', '"recurring" comes too late'],
  ] as const) {
    assert.ok(errorOf(line).includes(part), `${line}: ${errorOf(line)}`)
  }
})
