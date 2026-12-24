// The worker's Todoist side: it keeps the last reading, answers each of the
// panel's task requests, and says when the panel should draw again. Every
// change goes through here, then Todoist is read again.

import type { PluginRequestInput, PluginRequestOutput, PluginRequests } from 'orca'

import './protocol'
import { EMPTY_TODO, UNDO_GRACE_MS, UNDO_MS } from './model'
import type { Task, Todo } from './model'
import { changed, createSync } from './sync'
import type { Todoist } from './todoist'

/** The undated tasks the panel gets, at most. */
export const TASKS_SENT = 500
/** The characters of a description's first line the panel gets. */
const DESCRIPTION_SENT = 120
/** What one post to the panel may weigh: Orca refuses 256 KiB. */
export const POST_MAX = 200 * 1024

/**
 * The Todoist reading as the panel gets it, under what Orca posts: of a
 * description its first line (the editor asks for the whole), and of a very
 * long backlog its first undated tasks. `hidden` are the tasks a delete
 * waits on, which the panel no longer shows.
 */
export const todoForPanel = (state: Todo, hidden: ReadonlySet<string> = new Set()): Todo => {
  const { tasks } = state
  if (!tasks) return state
  const shown = tasks.filter(t => !hidden.has(t.id))
  const undated = shown.filter(t => !t.due)
  const build = (count: number, chars: number): Todo => {
    const kept = new Set(undated.slice(0, count))
    const short = (text: string) => text.split('\n')[0]!.slice(0, chars)
    return {
      ...state,
      tasks: shown.filter(t => t.due || kept.has(t)).map(t => (t.description === short(t.description) ? t : { ...t, description: short(t.description) })),
      moreTasks: undated.length - kept.size,
    }
  }
  // An account of long titles: the descriptions go first, then half the backlog at a time.
  let count = TASKS_SENT
  let chars = DESCRIPTION_SENT
  for (;;) {
    const sent = build(count, chars)
    if (Buffer.byteLength(JSON.stringify(sent)) <= POST_MAX || (!count && !chars)) return sent
    if (chars) chars = 0
    else count = Math.floor(count / 2)
  }
}

/** The panel's requests this side answers. */
type TaskRequest = Extract<keyof PluginRequests, 'todoist' | 'todoist.sync' | `task.${string}`>
export type Handle = <K extends Exclude<TaskRequest, 'task.targets' | 'task.send'>>(name: K, handler: (input: PluginRequestInput<K>) => Promise<PluginRequestOutput<K>>) => void

export type Tasks = {
  /** What the panel draws of Todoist now. */
  view(): Todo
  /** Does the deletes still waiting for their undo delay, then resolves. */
  stop(): Promise<void>
}

export type TasksOptions = {
  todoist: Todoist
  handle: Handle
  /** Called whenever what the panel draws changed. */
  post: (todo: Todo) => void
  notice: (text: string) => void
  /** The active tasks, at each reading. */
  onTasks: (ids: ReadonlySet<string>) => void
  /** The panel checked a task off. */
  onClosed: (id: string) => void
  undoMs?: number
  everyMs?: number
}

/** Starts the Todoist side: reads at once, then every minute, after each change made here and when the panel asks. */
export function startTasks(o: TasksOptions): Tasks {
  const { todoist } = o
  let state: Todo = EMPTY_TODO
  // Tasks deleted from the panel: each stays in Todoist until its undo delay is over.
  const deleting = new Map<string, ReturnType<typeof setTimeout>>()
  // Those whose delay is over, while Todoist deletes them: too late to bring back.
  const erasing = new Set<string>()
  const view = () => todoForPanel(state, new Set([...deleting.keys(), ...erasing]))
  const post = () => o.post(view())

  // The changes Todoist took from here, and how many there were when the reading under way began.
  let writes = 0
  let writesRead = 0
  const sync = createSync({
    read: () => {
      writesRead = writes
      return todoist.read()
    },
    on(reading) {
      // It may not have the last change: the reading that change asked for follows.
      if (typeof reading !== 'string' && writesRead !== writes) return
      if (typeof reading === 'string') state = { ...state, status: reading }
      else {
        state = { ...state, ...reading, status: 'ok', tasksAt: Date.now() }
        o.onTasks(new Set(reading.tasks.map(t => t.id)))
      }
      post()
    },
    everyMs: o.everyMs,
  })
  let isFirstOver = false
  const first = sync.read().then(() => void (isFirstOver = true))

  /** A change Todoist took: drawn at once as `apply` leaves the tasks, then read again. */
  const wrote = (apply: (tasks: Task[]) => Task[]) => {
    writes++
    if (state.tasks) state = { ...state, tasks: apply(state.tasks) }
    post()
    void sync.read()
  }
  const without = (id: string) => (tasks: Task[]) => tasks.filter(t => t.id !== id)
  const taskOf = (id: string) => state.tasks?.find(t => t.id === id) ?? null

  o.handle('todoist', async () => view())

  // The person opened the tasks: what changed elsewhere since the last reading shows.
  o.handle('todoist.sync', async () => {
    await sync.read()
    return { ok: state.status === 'ok' }
  })

  // The task whole: the panel holds the first line of a description only.
  // Asked before the first reading is over, it waits for one.
  o.handle('task.get', async ({ id }) => {
    if (!state.tasks) await (isFirstOver ? sync.read() : first)
    return taskOf(id)
  })

  o.handle('task.close', async ({ id }) => {
    const ok = await todoist.closeTask(id)
    // A routine comes back on its next date, which the reading brings.
    if (ok) {
      o.onClosed(id)
      wrote(without(id))
    }
    return { ok }
  })

  o.handle('task.reopen', async ({ id }) => {
    const ok = await todoist.reopenTask(id)
    if (ok) wrote(tasks => tasks)
    return { ok }
  })

  o.handle('task.add', async input => {
    const task = 'text' in input ? await todoist.quickAdd(String(input.text)) : await todoist.addTask(input.task)
    if (task) wrote(tasks => [...without(task.id)(tasks), task])
    return { ok: !!task, task }
  })

  o.handle('task.update', async ({ id, change }) => {
    const ok = await todoist.updateTask(id, change, taskOf(id))
    // A part may have been taken even when another was refused: the reading tells.
    wrote(tasks => (ok ? tasks.map(t => (t.id === id ? changed(t, change) : t)) : tasks))
    return { ok }
  })

  /** Deletes for good once the undo delay is over. A refusal brings the task back, with a word to the panel. */
  const erase = async (id: string) => {
    // No longer waiting once Todoist is asked: an undo arriving meanwhile is told it came too late.
    deleting.delete(id)
    erasing.add(id)
    const ok = await todoist.deleteTask(id)
    erasing.delete(id)
    if (ok) return wrote(without(id))
    post()
    o.notice('Todoist refused to delete the task')
  }

  // Todoist keeps no bin: the task leaves the panel at once, and Todoist
  // only after the delay the panel offers to bring it back in.
  o.handle('task.delete', async ({ id, isNow }) => {
    if (deleting.has(id) || erasing.has(id)) return { ok: true }
    if (isNow) {
      const ok = await todoist.deleteTask(id)
      if (ok) wrote(without(id))
      return { ok }
    }
    deleting.set(id, setTimeout(() => void erase(id), o.undoMs ?? UNDO_MS + UNDO_GRACE_MS))
    post()
    return { ok: true }
  })

  o.handle('task.undelete', async ({ id }) => {
    const waiting = deleting.get(id)
    if (waiting === undefined) return { ok: false }
    clearTimeout(waiting)
    deleting.delete(id)
    post()
    return { ok: true }
  })

  return {
    view,
    // A delete the person did not take back is done before the worker goes.
    async stop() {
      sync.stop()
      const pending = [...deleting.keys()]
      for (const waiting of deleting.values()) clearTimeout(waiting)
      deleting.clear()
      await Promise.all(pending.map(id => todoist.deleteTask(id)))
    },
  }
}
