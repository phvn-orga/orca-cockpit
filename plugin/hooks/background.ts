// The background tasks of the main thread: a server, a watch, whatever a call
// left running. The engine lists them to `classic.Stop` alone, which does not
// reach every mod (register.ts): they are followed from the calls that start
// and stop them, and from the notifications of their end.

import { update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { OrcaCockpitTask } from '../types'

type $ = EngineInterface

const TASKS = { plugin: 'orca-cockpit', key: 'tasks' } as const
const NAME_MAX = 80

/** The tasks heard to end: a command that fails at once can end before its call is heard. */
const ended = new Set<string>()

/** The tools that leave a task running or stop one. A workflow is left out: it runs subagents, which is work. */
export const TASK_TOOLS = ['Bash', 'PowerShell', 'Monitor', 'TaskStop'] as const

/** The task a call left running, from its input and its result; null for none. */
export function taskFrom(tool: string, input: unknown, result: unknown, now: number): OrcaCockpitTask | null {
  const { description, command } = (input ?? {}) as Record<string, unknown>
  const { backgroundTaskId, taskId, timeoutMs, persistent } = (result ?? {}) as Record<string, unknown>
  const id = tool === 'Monitor' ? taskId : backgroundTaskId
  if (typeof id !== 'string') return null
  const said = [description, command].find(v => typeof v === 'string' && v.trim() !== '') ?? tool
  return {
    id,
    name: String(said).replace(/\s+/g, ' ').trim().slice(0, NAME_MAX),
    endsAt: tool === 'Monitor' && persistent !== true && typeof timeoutMs === 'number' ? now + timeoutMs : null,
  }
}

/** The tasks a queued row says ended: the notification of an end holds a status, but for a watch the engine stops or lets expire, which reads as one of its events. */
export const endedIn = (text: string): string[] =>
  [...text.matchAll(/<task-notification>([\s\S]*?)<\/task-notification>/g)].flatMap(([, body = '']) => {
    const id = /<task-id>([^<]+)<\/task-id>/.exec(body)?.[1]
    return id !== undefined && /<status>[^<]+<\/status>|^(?:<event>)?\[Monitor (?:stopped|expired)\b/m.test(body) ? [id] : []
  })

/** A call of the main thread to one of `TASK_TOOLS` ran. */
export async function taskToolRan($: $, tool: string, input: unknown, result: unknown): Promise<void> {
  if (tool === 'TaskStop') {
    const id = (result as { task_id?: unknown } | undefined)?.task_id
    if (typeof id === 'string') await drop($, [id])
    return
  }
  const task = taskFrom(tool, input, result, await $.clock.now())
  if (task) await update($, TASKS, held => (ended.has(task.id) ? (held ?? []) : [...(held ?? []), task]))
}

/** The engine queued a row: the end of a task comes so, whether or not a turn follows. Tells whether one ended. */
export async function rowQueued($: $, content: unknown): Promise<boolean> {
  const texts = Array.isArray(content) ? content.map(block => String(block?.text ?? '')) : [String(content)]
  const ids = texts.flatMap(endedIn)
  if (ids.length > 0) await drop($, ids)
  return ids.length > 0
}

async function drop($: $, ids: readonly string[]): Promise<void> {
  for (const id of ids) ended.add(id)
  await update($, TASKS, held => (held ?? []).filter(t => !ids.includes(t.id)))
}

/** The names of the tasks that still run. */
export async function runningTasks($: $): Promise<string[]> {
  const [held, now] = await Promise.all([$.state.get(TASKS), $.clock.now()])
  return (held.value ?? []).filter(t => t.endsAt === null || t.endsAt > now).map(t => t.name)
}
