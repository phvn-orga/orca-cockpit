// When the worker reads Todoist again, and what a change made here looks like
// until that reading comes.

import type { Change, Task } from './model'
import type { Failure, Reading } from './todoist'

/** How often Todoist is read again on its own (ms). Only what changed since the last reading comes back, so a reading costs next to nothing. */
export const POLL_MS = 60_000

/** `run`, one at a time: asked during a run, it runs once more after it. Resolves when the last one is over. */
export const oneAtATime = (run: () => Promise<void>): (() => Promise<void>) => {
  let running: Promise<void> | null = null
  let isAskedAgain = false
  return () => {
    if (running) {
      isAskedAgain = true
      return running
    }
    running = (async () => {
      try {
        do {
          isAskedAgain = false
          await run()
        } while (isAskedAgain)
      } finally {
        // In the same step as the last check: asked after it, a new run starts.
        running = null
      }
    })()
    return running
  }
}

export type Sync = {
  /** Reads Todoist now. A reading already under way may have come before the change that asks for this one: another follows it. */
  read(): Promise<void>
  stop(): void
}

/** Reads every `everyMs`, and whenever asked. `on` gets each reading, or why there is none. */
export function createSync(o: { read: () => Promise<Reading | Failure>; on: (reading: Reading | Failure) => void; everyMs?: number }): Sync {
  const read = oneAtATime(async () => o.on(await o.read().catch(() => 'unreachable' as const)))
  const timer = setInterval(() => void read(), o.everyMs ?? POLL_MS)
  return { read, stop: () => clearInterval(timer) }
}

/**
 * `task` as a change Todoist took leaves it, until the next reading says it
 * exactly: a new repeat's next date is Todoist's to work out, so a due date
 * whose repeat changes keeps the day and hour asked for.
 */
export const changed = (task: Task, change: Change): Task => {
  const due = change.due
  return {
    ...task,
    ...(change.content !== undefined ? { content: change.content } : {}),
    ...(change.description !== undefined ? { description: change.description } : {}),
    ...(change.labels !== undefined ? { labels: change.labels } : {}),
    ...(change.priority !== undefined ? { priority: change.priority } : {}),
    ...(due === undefined
      ? {}
      : due === null || (!due.date && !due.recurrence)
        ? { due: null, isRecurring: false, recurrence: null }
        : { due: due.date ? due.date + (due.time ? `T${due.time}:00` : '') : task.due, isRecurring: !!due.recurrence, recurrence: due.recurrence || null }),
    ...(change.place ? { projectId: change.place.projectId, sectionId: change.place.sectionId } : {}),
  }
}
