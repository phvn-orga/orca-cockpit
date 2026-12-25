// The card that creates and edits a task: what a typed line says (`#project
// /section @label p1 tomorrow 18:00`), the fields that result from it and from
// the menus, and what to ask of Todoist. Pure, so the tests cover it.

import type { Change, Due, Label, NewTask, Project, Section, Task } from './model'
import { addDays, dueParts, nextMonday, weekday } from './today'

/** What a task is filed with. Empty strings for none; a priority is the API's (4 is the app's p1). */
export type Fields = { projectId: string; sectionId: string; labels: string[]; priority: number; date: string; time: string; recurrence: string }

export type Draft = {
  /** The task edited; null for a new one. */
  taskId: string | null
  /** The title as it was: only what another one adds to it is read. Empty for a new task. */
  savedTitle: string
  /** The line typed: a title, with what it says of the task. */
  text: string
  description: string
  /** What the task has and what the menus set. */
  picked: Fields
  /** The fields a menu set: the line no longer changes them. */
  locked: (keyof Fields)[]
}

/** Where tasks are filed, as the card reads it. */
export type Account = { projects: readonly Project[]; sections: readonly Section[]; labels: readonly Label[] }

type Parsed = {
  /** The line without the words understood. */
  title: string
  fields: Partial<Fields>
}

/** What a draft comes to: its title, its fields, and whether the line said any of them. */
export type Reading = { title: string; fields: Fields; isRead: boolean }

/** A name without accents, emoji, spaces or case, so `#home` finds `🏠 Home`. */
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase()

/** The name of a project without its parents'. */
export const ownName = (project: Project) => project.name.split(' / ').at(-1)!

/** What a typed word names: a whole name, else the first that starts with it. */
const named = <T extends { name: string }>(items: readonly T[], word: string, nameOf: (item: T) => string = i => i.name) => {
  const w = norm(word)
  if (!w) return undefined
  return items.find(i => norm(nameOf(i)) === w) ?? items.find(i => norm(nameOf(i)).startsWith(w) || norm(i.name).startsWith(w))
}

export const inboxOf = (projects: readonly Project[]) => projects.find(p => p.isInbox)?.id ?? projects[0]?.id ?? ''
export const sectionsOf = (account: Account, projectId: string) => account.sections.filter(s => s.projectId === projectId)

export const newDraft = (account: Account, text = ''): Draft => ({
  taskId: null,
  savedTitle: '',
  text,
  description: '',
  picked: { projectId: inboxOf(account.projects), sectionId: '', labels: [], priority: 1, date: '', time: '', recurrence: '' },
  locked: [],
})

export const fieldsOfTask = (task: Task, account: Account): Fields => {
  const { day, time } = dueParts(task.due)
  return {
    projectId: task.projectId ?? inboxOf(account.projects),
    sectionId: task.sectionId ?? '',
    labels: task.labels,
    priority: task.priority,
    date: day,
    time,
    recurrence: task.recurrence ?? '',
  }
}

export const draftOf = (task: Task, account: Account): Draft => ({
  taskId: task.id,
  savedTitle: task.content,
  text: task.content,
  description: task.description,
  picked: fieldsOfTask(task, account),
  locked: [],
})

// Marks set in the line while it is read; no field can hold them.
/** Before a word the saved title already had: it says nothing. */
const KEPT = '\0'
/** In the place of a day that was read: an hour may follow it. */
const DAY = '\x01'

/** A word as it compares: without its case, nor the punctuation around it. */
const bare = (word: string) => word.toLowerCase().replace(/^["'([«“]+|["')\]»”.,;:!?…]+$/g, '')

/** `text` with a mark before each word that `saved` has too, as many times as it has it. */
const markKept = (text: string, saved: string) => {
  const left = saved.split(/\s+/).map(bare)
  return text.replace(/\S+/g, word => {
    const at = left.indexOf(bare(word))
    if (at < 0) return word
    left.splice(at, 1)
    return KEPT + word
  })
}

// What can follow `every`, `chaque`, `tous les` or `toutes les` in a repeat: a count or a rank and its unit, or a period.
const UNIT =
  '(?:(?:day|week|weekday|workday|weekend|month|year|quarter|hour|morning|afternoon|evening|night|jour|semaine|an|année|matin|soir|heure|' +
  'mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|' +
  'jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)s?|mois)'
const COUNT = '(?:\\d+\\S*|other|first|second|third|fourth|last|premier|première|dernier|dernière|deux|trois|quatre)'
// It runs to the end of the line, or to the first word the title already had.
const REPEAT = new RegExp(`\\s((\0?(?:every|tous\\s+\0?les|toutes\\s+\0?les|chaque))\\s+(\0?(?:${COUNT}(?:\\s+\0?${UNIT})?|${UNIT}))(?:[\\s,][^\0]*?)?)\\s*(?=\0|$)`, 'i')

const DAYS: [string, string][] = [['sun', 'dimanche'], ['mon', 'lundi'], ['tue', 'mardi'], ['wed', 'mercredi'], ['thu', 'jeudi'], ['fri', 'vendredi'], ['sat', 'samedi']]

/**
 * What a line says, read from `today`: the first `#project` and `/section` (of
 * that project, else of `projectId`), every `@label`, `p1` to `p4`, then either
 * a repeat, which runs to the end of the line and is Todoist's to read (`every
 * friday 9am`), or a day (`today`, `tomorrow`, `next week`, `in 3 days`, a
 * weekday) and an hour (`18:00`, `18h`, `6pm`). Dates read in English and in
 * French. A word naming nothing known stays in the title, and so do the ones a
 * title also uses: a repeat starts only where a period follows (`every client`
 * is none), `mon`, `sat` and `sun` are no weekdays, and `2h` is how long it
 * takes unless it follows `at` or a day; from `12h` on, it is an hour.
 *
 * `saved` is the title of an edited task: the words it held stay as they are,
 * and only what was added is read.
 */
export const parseLine = (text: string, account: Account, today: string, projectId: string, saved = ''): Parsed => {
  const fields: Parsed['fields'] = {}
  const labels: string[] = []
  let t = ` ${markKept(text, saved)} `
  const take = (re: RegExp, read: (...groups: string[]) => boolean, left = ' ') => {
    // After the groups come the match's place and the whole line.
    t = t.replace(re, (m, ...g) => (read(...(g.slice(0, -2) as string[])) ? left : m))
  }
  const takeDay = (re: RegExp, dayOf: (...groups: string[]) => string) => take(re, (...groups) => ((fields.date = dayOf(...groups)), true), ` ${DAY}`)
  const titled = () => ({ title: t.replaceAll(KEPT, '').replaceAll(DAY, '').replace(/\s+/g, ' ').trim(), fields: labels.length ? { ...fields, labels } : fields })

  take(/\s#(\S+)/, w => {
    const p = named(account.projects, w, ownName)
    if (p) fields.projectId = p.id
    return !!p
  })
  take(/\s\/(\S+)/, w => {
    const sections = sectionsOf(account, fields.projectId ?? projectId)
    const s = named(sections, w) ?? sections.find(s => norm(w) && norm(s.name).includes(norm(w)))
    if (s) fields.sectionId = s.id
    return !!s
  })
  take(/\s@(\S+)/g, w => {
    const l = named(account.labels, w)
    if (l && !labels.includes(l.name)) labels.push(l.name)
    return !!l
  })
  take(/\sp([1-4])(?=\s)/i, n => ((fields.priority = 5 - Number(n)), true))
  take(REPEAT, (phrase, every, period) => {
    if (every.startsWith(KEPT) && period.startsWith(KEPT)) return false
    fields.recurrence = phrase.replaceAll(KEPT, '').replace(/\s+/g, ' ').trim()
    return true
  })
  if (fields.recurrence) return titled()
  takeDay(/\s(today|aujourd'hui)(?=\s)/i, () => today)
  takeDay(/\s(tomorrow|demain)(?=\s)/i, () => addDays(today, 1))
  takeDay(/\snext week(?=\s)/i, () => nextMonday(today))
  takeDay(/\sin (\d{1,3}) days?(?=\s)/i, n => addDays(today, Number(n)))
  takeDay(/\s(monday|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|saturday|sunday|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(?=\s)/i, w => {
    const i = DAYS.findIndex(([en, fr]) => w.toLowerCase().startsWith(en) || w.toLowerCase() === fr)
    return addDays(today, (i - weekday(today) + 7) % 7 || 7)
  })
  take(/\s(?:(\0?(?:at|à)|\x01)\s+)?(\d{1,2})(?::(\d{2})|h(\d{2})?)(?=\s)/gi, (lead, h, colon, after) => {
    const min = colon ?? after ?? '00'
    if (fields.time || Number(h) > 23 || Number(min) > 59) return false
    if (!colon && !lead && Number(h) < 12) return false
    fields.time = `${h.padStart(2, '0')}:${min}`
    return true
  })
  take(/\s(?:\0?at\s+)?(\d{1,2})\s?(am|pm)(?=\s)/i, (h, half) => {
    if (Number(h) < 1 || Number(h) > 12) return false
    fields.time = `${String((Number(h) % 12) + (half.toLowerCase() === 'pm' ? 12 : 0)).padStart(2, '0')}:00`
    return true
  })
  return titled()
}

/**
 * The title and the fields a draft comes to: a menu's choice holds, else what
 * the line says, else what the task had. A section of another project is
 * dropped, a repeat sets its own first day, and an hour alone is today's.
 */
export const readDraft = (draft: Draft, account: Account, today: string): Reading => {
  const { picked, locked } = draft
  const { title, fields: said } = draft.text === draft.savedTitle ? { title: draft.text.trim(), fields: {} } : parseLine(draft.text, account, today, picked.projectId, draft.savedTitle)
  const f: Fields = { ...picked, labels: [...picked.labels] }
  if (said.recurrence && !locked.includes('recurrence')) Object.assign(f, { date: '', time: '' })
  Object.assign(f, said, { labels: [...new Set([...picked.labels, ...(said.labels ?? [])])] })
  for (const key of locked) Object.assign(f, { [key]: picked[key] })
  if (!sectionsOf(account, f.projectId).some(s => s.id === f.sectionId)) f.sectionId = ''
  if (f.time && !f.date && !f.recurrence) Object.assign(f, locked.includes('date') ? { time: '' } : { date: today })
  return { title, fields: f, isRead: Object.keys(said).length > 0 }
}

/** Whether a card holds something to lose: `was` is the task it edits, null for a new one. */
export const isTouched = (draft: Draft, was: Task | null) =>
  draft.locked.length > 0 || draft.text.trim() !== (was?.content ?? '').trim() || draft.description.trim() !== (was?.description ?? '').trim()

/** `draft` with a menu's choice, which the line no longer changes. */
export const withPick = (draft: Draft, part: Partial<Fields>): Draft => ({
  ...draft,
  picked: { ...draft.picked, ...part },
  locked: [...new Set([...draft.locked, ...(Object.keys(part) as (keyof Fields)[])])],
})

export const dueOf = ({ date, time, recurrence }: Fields): Due | null => (date || recurrence ? { date, time, recurrence } : null)

/**
 * How a new task is asked of Todoist. A line that said nothing, with nothing
 * else set, goes to Todoist's own quick add, which reads more dates than the
 * card does (`20 dec`). Null without a title.
 */
export const addRequest = (draft: Draft, { title, fields, isRead }: Reading, account: Account): { text: string } | { task: NewTask } | null => {
  if (!title) return null
  const description = draft.description.trim()
  if (!draft.locked.length && !isRead && !description) return { text: title }
  const isInbox = fields.projectId === inboxOf(account.projects) && !fields.sectionId
  return {
    task: {
      content: title,
      ...(description ? { description } : {}),
      projectId: isInbox ? null : fields.projectId,
      sectionId: fields.sectionId || null,
      labels: fields.labels,
      priority: fields.priority,
      due: dueOf(fields),
    },
  }
}

const isSameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every(x => b.includes(x))

/** What saving an edited task changes of it: only what differs. */
export const changeOf = (was: Task, draft: Draft, { title, fields }: Reading, account: Account): Change => {
  const before = fieldsOfTask(was, account)
  const change: Change = {}
  if (title && title !== was.content) change.content = title
  if (draft.description.trim() !== was.description.trim()) change.description = draft.description.trim()
  if (!isSameSet(fields.labels, was.labels)) change.labels = fields.labels
  if (fields.priority !== was.priority) change.priority = fields.priority
  if (fields.date !== before.date || fields.time !== before.time || fields.recurrence !== before.recurrence) change.due = dueOf(fields)
  if (fields.projectId !== before.projectId || fields.sectionId !== before.sectionId) change.place = { projectId: fields.projectId, sectionId: fields.sectionId || null }
  return change
}

/** A task as a change leaves it, drawn until Todoist's own answer. A repeat's first day is Todoist's to say. */
export const withChange = (task: Task, { due, place, ...rest }: Change): Task => {
  const next = { ...task, ...rest, ...place }
  if (due === undefined) return next
  const date = due?.date ? due.date + (due.time ? `T${due.time}:00` : '') : due && task.due
  return { ...next, due: date, recurrence: due?.recurrence || null, isRecurring: !!due?.recurrence }
}
