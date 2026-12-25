import { assert, test } from 'orca/testing'

import { addRequest, changeOf, draftOf, newDraft, parseLine, readDraft, withChange, withPick } from '../src/compose'
import type { Draft } from '../src/compose'
import type { Task } from '../src/model'
import { ACCOUNT, TODAY, task } from './tasks-fixture'

const parse = (text: string, projectId = 'inbox') => parseLine(text, ACCOUNT, TODAY, projectId)
const typed = (text: string): Draft => newDraft(ACCOUNT, text)
const read = (d: Draft) => readDraft(d, ACCOUNT, TODAY)
const asked = (d: Draft) => addRequest(d, read(d), ACCOUNT)

test('a line says the project, the section, the labels, the priority, the day and the hour', () => {
  assert.deepEqual(parse('Pay the gas bill #admin /pay @err @info p1 tomorrow 18:00'), {
    title: 'Pay the gas bill',
    fields: { projectId: 'admin', sectionId: 'bills', priority: 4, date: '2026-09-17', time: '18:00', labels: ['errand', 'info'] },
  })
  // A section is one of the project named, else of the one the task is in.
  assert.deepEqual(parse('x /repairs', 'home').fields, { sectionId: 'repairs' })
  assert.deepEqual(parse('x /repairs').fields, {})
  // What names nothing known stays in the title.
  assert.deepEqual(parse('Ask #nobody /nowhere @anyone p7'), { title: 'Ask #nobody /nowhere @anyone p7', fields: {} })
})

test('a name is found without its emoji, accents or case, whole before by its start', () => {
  assert.equal(parse('x #HOME').fields.projectId, 'home')
  assert.equal(parse('x #garden').fields.projectId, 'garden')
  const account = { ...ACCOUNT, projects: [{ id: 'homework', name: 'Homework', color: '', isInbox: false }, { id: 'ete', name: 'Été', color: '', isInbox: false }, ...ACCOUNT.projects] }
  assert.equal(parseLine('x #home', account, TODAY, '').fields.projectId, 'home')
  assert.equal(parseLine('x #homew', account, TODAY, '').fields.projectId, 'homework')
  assert.equal(parseLine('x #ete', account, TODAY, '').fields.projectId, 'ete')
})

test('days and hours read in English and in French', () => {
  const when = (text: string) => {
    const { date = '', time = '' } = read(typed(`x ${text}`)).fields
    return `${date} ${time}`.trim()
  }
  assert.deepEqual(
    ['today', "aujourd'hui", 'demain', 'in 3 days', 'next week', 'monday', 'wednesday', 'dimanche', 'samedi 9h', 'tomorrow at 6pm', '18h30', 'at 12am'].map(when),
    ['2026-09-16', '2026-09-16', '2026-09-17', '2026-09-19', '2026-09-21', '2026-09-21', '2026-09-23', '2026-09-20', '2026-09-19 09:00', '2026-09-17 18:00', '2026-09-16 18:30', '2026-09-16 00:00'],
  )
  assert.deepEqual(parse('x 25:00').fields, {})
})

test('a repeat runs to the end of the line, and is left to Todoist', () => {
  assert.deepEqual(parse('Call the plumber every friday 9am #home'), { title: 'Call the plumber', fields: { projectId: 'home', recurrence: 'every friday 9am' } })
  assert.deepEqual(parse('Stretch every 2 days').fields, { recurrence: 'every 2 days' })
  assert.deepEqual(parse('Courir tous les lundis à 7h').fields, { recurrence: 'tous les lundis à 7h' })
})

test('a repeat may list its days, or its hour, after a comma', () => {
  const repeat = (text: string) => {
    const { title, fields } = parse(text)
    return [title, fields.recurrence, fields.date, fields.time]
  }
  assert.deepEqual(repeat('Water the plants every mon, wed, fri'), ['Water the plants', 'every mon, wed, fri', undefined, undefined])
  assert.deepEqual(repeat('Back up every day, 9am #home'), ['Back up', 'every day, 9am', undefined, undefined])
  assert.deepEqual(repeat('Arroser tous les lundis, mercredis et vendredis'), ['Arroser', 'tous les lundis, mercredis et vendredis', undefined, undefined])
  assert.deepEqual(repeat('Sortir le chien chaque jour, 9h'), ['Sortir le chien', 'chaque jour, 9h', undefined, undefined])
})

test('a duration is no hour of the day', () => {
  for (const title of ['Run 2h', 'Courir 2h', 'Run 2h30', 'Prepare the 3h meeting', 'Préparer la réunion de 3h', 'Réunion 1h']) assert.deepEqual(parse(title), { title, fields: {} })
  assert.deepEqual(parse('Walk 3h friday'), { title: 'Walk 3h', fields: { date: '2026-09-18' } })
  assert.deepEqual(parse('Courir 2h demain 9h'), { title: 'Courir 2h', fields: { date: '2026-09-17', time: '09:00' } })
  // After `at`, after a day, or from noon on, it is one.
  const hour = (text: string) => [parse(text).title, parse(text).fields.time]
  assert.deepEqual(['Call Ana at 9h', 'Appeler Ana à 9h', 'Appeler Ana samedi 9h30', 'Appeler Ana demain à 8h', 'Appeler Ana 18h', 'Courir 2h 18:00'].map(hour), [
    ['Call Ana', '09:00'],
    ['Appeler Ana', '09:00'],
    ['Appeler Ana', '09:30'],
    ['Appeler Ana', '08:00'],
    ['Appeler Ana', '18:00'],
    ['Courir 2h', '18:00'],
  ])
})

test('words a title also uses stay in it', () => {
  for (const title of ['Buy sun cream', 'Sat nav update', 'Call every client about it', 'Relire chaque contrat', 'Ratio 3: 1', 'Pay 30 euros']) assert.deepEqual(parse(title), { title, fields: {} })
})

test("a menu's choice holds against the line, which sets the rest", () => {
  let d = withPick(typed('Call #admin p2 tomorrow 9:00'), { projectId: 'home', sectionId: 'repairs' })
  d = withPick(d, { date: '2026-09-20' })
  assert.deepEqual(read(d), { title: 'Call', fields: { projectId: 'home', sectionId: 'repairs', labels: [], priority: 3, date: '2026-09-20', time: '09:00', recurrence: '' }, isRead: true })
  // Labels picked are the whole list; no date is no hour either.
  assert.deepEqual(read(withPick(typed('x @info'), { labels: ['errand'] })).fields.labels, ['errand'])
  const undated = read(withPick(typed('x tomorrow 9:00'), { date: '', time: '', recurrence: '' })).fields
  assert.deepEqual([undated.date, undated.time], ['', ''])
  // Another project drops a section that is not its own.
  assert.equal(read(withPick(typed('x #admin /letters'), { projectId: 'home' })).fields.sectionId, '')
})

test('a saved title is read again once it changes, over what the task had', () => {
  const was = task({ content: 'Call Ana tomorrow', due: '2026-09-18T10:00:00', projectId: 'admin', sectionId: 'bills', labels: ['errand'], priority: 3 })
  const d = draftOf(was, ACCOUNT)
  assert.deepEqual(read(d), { title: 'Call Ana tomorrow', fields: d.picked, isRead: false })
  assert.deepEqual(changeOf(was, d, read(d), ACCOUNT), {})
  const change = (over: Partial<Draft>) => changeOf(was, { ...d, ...over }, read({ ...d, ...over }), ACCOUNT)
  assert.deepEqual(change({ text: 'Call Ana @info p1' }), { content: 'Call Ana', labels: ['errand', 'info'], priority: 4 })
  // An hour alone keeps the task's day, a day alone its hour.
  assert.deepEqual(change({ text: 'Call Ana 18:00' }), { content: 'Call Ana', due: { date: '2026-09-18', time: '18:00', recurrence: '' } })
  assert.deepEqual(change({ text: 'Call Ana monday' }), { content: 'Call Ana', due: { date: '2026-09-21', time: '10:00', recurrence: '' } })
  // A repeat sets its own first day.
  assert.deepEqual(change({ text: 'Call Ana every friday' }), { content: 'Call Ana', due: { date: '', time: '', recurrence: 'every friday' } })
})

test('the words a saved title already held say nothing of the task', () => {
  const change = (content: string, text: string, over: Partial<Task> = {}) => {
    const was = task({ content, due: '2026-10-07', ...over })
    const d = { ...draftOf(was, ACCOUNT), text }
    return changeOf(was, d, read(d), ACCOUNT)
  }
  for (const [was, now] of [
    ['Prepare Monday meeting', 'Prepare Monday meetings'],
    ['Préparer la réunion de lundi', 'Préparer les réunions de lundi'],
    ['Read today p1 18:00 #home @errand', 'Reread today p1 18:00 #home @errand'],
    ['Courir 18h demain', 'Courir à 18h, demain'],
    ['Check every day', 'Check it every day'],
    ['Lire le journal tous les lundis', 'Relire le journal tous les lundis'],
    ['Call Monday, Ana', 'call monday Ana'],
  ] as const)
    assert.deepEqual(change(was, now), { content: now })
  // What is added is read, next to them too.
  assert.deepEqual(change('Prepare Monday meeting', 'Prepare Monday meetings friday'), { content: 'Prepare Monday meetings', due: { date: '2026-09-18', time: '', recurrence: '' } })
  assert.deepEqual(change('Read #home', 'Read #home #admin'), { place: { projectId: 'admin', sectionId: null } })
  assert.deepEqual(change('Lunch at 12:00', 'Lunch at 13:00'), { content: 'Lunch', due: { date: '2026-10-07', time: '13:00', recurrence: '' } })
  // A repeat takes no word the title had, but for its own.
  assert.deepEqual(change('Call the plumber', 'Call every friday the plumber'), { due: { date: '', time: '', recurrence: 'every friday' } })
  assert.deepEqual(change('Call every monday', 'Call every friday'), { content: 'Call', due: { date: '', time: '', recurrence: 'every friday' } })
  assert.deepEqual(change('Trip 2 days', 'Trip every 2 days'), { content: 'Trip', due: { date: '', time: '', recurrence: 'every 2 days' } })
})

test('saving asks only for what differs', () => {
  const was = task({ content: 'Old', description: 'One\ntwo', due: '2026-09-18T09:00:00', isRecurring: true, recurrence: 'every week', projectId: 'admin', sectionId: 'bills' })
  const d = draftOf(was, ACCOUNT)
  const change = (over: Draft) => changeOf(was, over, read(over), ACCOUNT)
  assert.deepEqual(change({ ...d, description: 'One' }), { description: 'One' })
  // A routine moved keeps its repeat.
  assert.deepEqual(change(withPick(d, { date: '2026-09-20' })), { due: { date: '2026-09-20', time: '09:00', recurrence: 'every week' } })
  assert.deepEqual(change(withPick(d, { date: '', time: '', recurrence: '' })), { due: null })
  assert.deepEqual(change(withPick(d, { projectId: 'admin', sectionId: 'letters' })), { place: { projectId: 'admin', sectionId: 'letters' } })
  assert.deepEqual(change(withPick(d, { projectId: 'home', sectionId: '' })), { place: { projectId: 'home', sectionId: null } })
})

test('a line that says nothing goes to Todoist to read, any other with its fields', () => {
  assert.deepEqual(asked(typed('Call Ana on 20 January')), { text: 'Call Ana on 20 January' })
  const plain = { projectId: null, sectionId: null, labels: [], priority: 1, due: null }
  assert.deepEqual(asked({ ...typed('Call Ana'), description: ' Her new number ' }), { task: { ...plain, content: 'Call Ana', description: 'Her new number' } })
  assert.deepEqual(asked(withPick(typed('Call Ana'), { priority: 2 })), { task: { ...plain, content: 'Call Ana', priority: 2 } })
  assert.deepEqual(asked(typed('Call Ana every friday 9am')), { task: { ...plain, content: 'Call Ana', due: { date: '', time: '', recurrence: 'every friday 9am' } } })
  assert.deepEqual(asked(typed('Pay #admin /to @info p2 tomorrow 14:30')), {
    task: { content: 'Pay', projectId: 'admin', sectionId: 'bills', labels: ['info'], priority: 3, due: { date: '2026-09-17', time: '14:30', recurrence: '' } },
  })
  // Nothing to do is no task.
  assert.equal(asked(typed('  ')), null)
  assert.equal(asked(typed('#home p1')), null)
})

test('a change draws at once, but for the first day of a new repeat', () => {
  const was = task({ due: '2026-09-18T09:00:00', projectId: 'admin', sectionId: 'bills' })
  assert.deepEqual(withChange(was, { content: 'New', place: { projectId: 'home', sectionId: null } }), { ...was, content: 'New', projectId: 'home', sectionId: null })
  assert.equal(withChange(was, { due: { date: '2026-09-20', time: '', recurrence: '' } }).due, '2026-09-20')
  assert.equal(withChange(was, { due: { date: '2026-09-20', time: '10:00', recurrence: '' } }).due, '2026-09-20T10:00:00')
  assert.equal(withChange(was, { due: null }).due, null)
  const repeated = withChange(was, { due: { date: '', time: '', recurrence: 'every friday' } })
  assert.deepEqual([repeated.due, repeated.isRecurring, repeated.recurrence], [was.due, true, 'every friday'])
})
