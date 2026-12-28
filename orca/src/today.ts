// The day's tasks: which band of the panel each goes in, which of them block
// the prompts, and how a date reads. Pure, so the tests cover it. Days are
// `YYYY-MM-DD` and hours `HH:MM`, local, which compare as text.

import type { SessionCoach } from './api'
import type { Task } from './model'

/** Late: dated before today. Now: today, without an hour or past it. Later: today, at an hour to come. */
export type Bands = { late: Task[]; now: Task[]; later: Task[]; upcoming: Task[]; undated: Task[] }

const pad = (n: number) => String(n).padStart(2, '0')
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** Noon, so that no change of the clocks moves the day. */
const noon = (day: string) => new Date(`${day}T12:00:00`)

export const localClock = (ms: number) => {
  const d = new Date(ms)
  return { day: dayOf(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }
}

export const addDays = (day: string, n: number) => {
  const d = noon(day)
  d.setDate(d.getDate() + n)
  return dayOf(d)
}

/** 0 for Sunday. */
export const weekday = (day: string) => noon(day).getDay()
export const daysBetween = (from: string, to: string) => Math.round((noon(to).getTime() - noon(from).getTime()) / 86_400_000)
export const nextMonday = (day: string) => addDays(day, (8 - weekday(day)) % 7 || 7)

/** A due date's two halves; both empty without one. */
export const dueParts = (due: string | null) => ({ day: due?.slice(0, 10) ?? '', time: due?.slice(11, 16) ?? '' })

const byPriority = (a: Task, b: Task) => b.priority - a.priority
const byDue = (a: Task, b: Task) => (a.due ?? '').localeCompare(b.due ?? '')

export const bandsOf = (tasks: readonly Task[], now: number): Bands => {
  const today = localClock(now)
  const bands: Bands = { late: [], now: [], later: [], upcoming: [], undated: [] }
  for (const t of tasks) {
    const { day, time } = dueParts(t.due)
    if (!day) bands.undated.push(t)
    else if (day < today.day) bands.late.push(t)
    else if (day === today.day) bands[time > today.time ? 'later' : 'now'].push(t)
    // A routine comes back on its day by itself: its next date is not news.
    else if (!t.isRecurring) bands.upcoming.push(t)
  }
  bands.late.sort((a, b) => byDue(a, b) || byPriority(a, b))
  bands.now.sort((a, b) => byPriority(a, b) || byDue(a, b))
  bands.later.sort((a, b) => byDue(a, b) || byPriority(a, b))
  bands.upcoming.sort((a, b) => byDue(a, b) || byPriority(a, b))
  return bands
}

export const isPaused = (coach: SessionCoach, now: number) => coach.pausedUntil !== null && coach.pausedUntil > now

/**
 * The tasks the coach holds the session to, by its own word. It reads its tasks
 * less often than the panel: one done or moved since is left out.
 */
const heldTo = (tasks: readonly Task[], coach: SessionCoach, now: number): Task[] => {
  if (coach.isFree) return []
  const ids = new Set(coach.blocking.map(b => b.id))
  const today = localClock(now).day
  return tasks.filter(t => ids.has(t.id) && t.due !== null && dueParts(t.due).day <= today)
}

/** The tasks that stop the session's prompts. */
export const blockingIn = (tasks: readonly Task[], coach: SessionCoach | null, now: number) => (coach && !isPaused(coach, now) ? heldTo(tasks, coach, now) : [])
/** Those that would, once the coach's pause ends. */
export const pausedIn = (tasks: readonly Task[], coach: SessionCoach | null, now: number) => (coach && isPaused(coach, now) ? heldTo(tasks, coach, now) : [])

/** The tasks that need the person now, those that block apart from those only late: a row each in "Needs you". */
export const pressingOf = (tasks: readonly Task[], coach: SessionCoach | null, now: number) => {
  const blocking = blockingIn(tasks, coach, now)
  return { blocking, late: bandsOf(tasks, now).late.filter(t => !blocking.includes(t)) }
}

const written = (day: string, options: Intl.DateTimeFormatOptions) => noon(day).toLocaleDateString('en-GB', options)

/** `Wed 16`, as the date menu shows its choices. */
export const shortDay = (day: string) => written(day, { weekday: 'short', day: 'numeric' })
export const monthName = (day: string) => written(day, { month: 'long', year: 'numeric' })

const nth = (n: number) => `${n}${[11, 12, 13].includes(n) ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`

/**
 * Todoist's repeats from `day`: the words it reads, the name the menu shows
 * and the first day. No hour in the words: one written there takes back, at
 * each next date, a task whose hour was moved since.
 */
export const repeatsOf = (day: string) => {
  const dayName = written(day, { weekday: 'long' })
  const monthDay = written(day, { day: 'numeric', month: 'long' })
  const rank = nth(noon(day).getDate())
  return [
    { words: 'every day', name: 'Every day', day },
    { words: `every ${dayName.toLowerCase()}`, name: `Every week on ${dayName}`, day },
    { words: 'every weekday', name: 'Every weekday', day: weekday(day) % 6 ? day : nextMonday(day) },
    { words: `every month on the ${rank}`, name: `Every month on the ${rank}`, day },
    { words: `every year on ${monthDay}`, name: `Every year on ${monthDay}`, day },
  ]
}

/** `Today`, `Tomorrow`, `Friday`, `21 Oct`, `21 Oct 2027`. */
export const dayText = (day: string, today: string) => {
  const n = daysBetween(today, day)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n > 1 && n < 7) return written(day, { weekday: 'long' })
  return written(day, { day: 'numeric', month: 'short', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) })
}

/** When a task is due: `2 days late`, `18:00`, `Today`, `Tomorrow 09:00`; empty without a day. */
export const dueText = (day: string, time: string, today: string) => {
  if (!day) return ''
  const late = daysBetween(day, today)
  if (late > 0) return `${late} ${late === 1 ? 'day' : 'days'} late`
  if (late === 0 && time) return time
  return dayText(day, today) + (time ? ` ${time}` : '')
}
