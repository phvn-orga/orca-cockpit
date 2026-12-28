// Todoist, read and written by the worker: every active task with the
// projects, sections and labels it is filed under, and each change the panel
// makes. The API token is the coach mod's: the file $TODOIST_TOKEN_FILE names,
// ~/.config/todoist/api-token by default. Orca 1.4.321 does not hand that
// variable to its plugins, so only the default serves there. The token goes
// into the Authorization header and nowhere else.
//
// Reading is Todoist's incremental sync: the first reading gives the whole
// account, each later one only what changed since. Writing is the REST API,
// and the sync API where REST would lose a routine's repeat.

import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import type { Change, Due, Label, NewTask, Project, Section, Task, TodoStatus } from './model'

const API = 'https://api.todoist.com/api/v1'
const TIMEOUT_MS = 15_000
/** The whole account is read again this often (ms): a change the increments did not tell of does not stay forever. */
const FULL_MS = 6 * 3600_000

const tokenFile = () => process.env.TODOIST_TOKEN_FILE || join(homedir(), '.config', 'todoist', 'api-token')

async function token(): Promise<string | null> {
  try {
    return (await readFile(tokenFile(), 'utf8')).trim() || null
  } catch {
    return null
  }
}

export type Reading = { tasks: Task[]; projects: Project[]; sections: Section[]; labels: Label[] }
/** Why there is no reading. */
export type Failure = Exclude<TodoStatus, 'ok' | 'reading'>

// ---- What the API gives, as the panel uses it ----

const text = (v: unknown) => (typeof v === 'string' && v ? v : null)
const pad = (n: number) => String(n).padStart(2, '0')

/** A time as Todoist writes a floating date, on the local clock. */
const localStamp = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** A due date as Todoist writes it, on the local clock: one fixed to a timezone (ending in `Z`) is converted, a floating one is read as written. */
const localDue = (date: string) => {
  const at = date.endsWith('Z') ? Date.parse(date) : NaN
  return Number.isNaN(at) ? date : localStamp(at)
}

/** A task as the Todoist API v1 returns it, reduced to what the panel uses. Null when it is not one. */
export const toTask = (raw: any): Task | null => {
  if (!raw || typeof raw.id !== 'string' || typeof raw.content !== 'string') return null
  return {
    id: raw.id,
    content: raw.content,
    priority: typeof raw.priority === 'number' ? raw.priority : 1,
    labels: Array.isArray(raw.labels) ? raw.labels.map(String) : [],
    due: typeof raw.due?.date === 'string' ? localDue(raw.due.date) : null,
    isRecurring: !!raw.due?.is_recurring,
    description: typeof raw.description === 'string' ? raw.description : '',
    recurrence: raw.due?.is_recurring && typeof raw.due.string === 'string' ? raw.due.string : null,
    projectId: text(raw.project_id),
    sectionId: text(raw.section_id),
    parentId: text(raw.parent_id),
    order: typeof raw.child_order === 'number' ? raw.child_order : 0,
  }
}

/**
 * Todoist's colour names as the panel draws them: its own hues, lightened to
 * read on the panel's dark surfaces as on its light ones. A name Todoist adds
 * later reads as `charcoal`, as its API asks.
 */
const COLORS: Record<string, string> = {
  berry_red: '#e0709c',
  red: '#f0848d',
  orange: '#f2a65a',
  yellow: '#e6c35c',
  olive_green: '#a3b86a',
  lime_green: '#b4e35a',
  green: '#6fcf97',
  mint_green: '#6fd3c0',
  teal: '#5eead4',
  sky_blue: '#6cc4e6',
  light_blue: '#9bb7d1',
  blue: '#6fa8f5',
  grape: '#cf8fe0',
  violet: '#b79cf5',
  lavender: '#c9a0bd',
  magenta: '#ee8cbb',
  salmon: '#e3a59f',
  charcoal: '#9a9aa3',
  grey: '#b3b3ba',
  taupe: '#b8a595',
}
const colorOf = (name: unknown) => COLORS[String(name)] ?? COLORS.charcoal!

const byOrder = <T extends { order_key?: unknown }>(list: T[]) =>
  list
    .map((raw, at) => ({ raw, at, key: typeof raw.order_key === 'string' ? raw.order_key : '' }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.at - b.at))
    .map(x => x.raw)

/** The API's projects in the app's order, the Inbox first, each child after its parent and named with it. */
export const toProjects = (raw: unknown): Project[] => {
  const list = byOrder((Array.isArray(raw) ? raw : []).filter(p => typeof p?.id === 'string' && typeof p?.name === 'string' && !p.is_archived && !p.is_deleted))
  const out: Project[] = []
  const add = (parent: string | null, prefix: string, depth: number) => {
    for (const p of list.filter(x => (text(x.parent_id) ?? null) === parent)) {
      out.push({ id: p.id, name: prefix + p.name, color: colorOf(p.color), isInbox: p.inbox_project === true })
      if (depth < 6) add(p.id, `${prefix}${p.name} / `, depth + 1)
    }
  }
  add(null, '', 0)
  // A child whose parent is not listed (archived) still shows.
  for (const p of list) if (!out.some(o => o.id === p.id)) out.push({ id: p.id, name: p.name, color: colorOf(p.color), isInbox: p.inbox_project === true })
  return out.sort((a, b) => Number(b.isInbox) - Number(a.isInbox))
}

export const toSections = (raw: unknown): Section[] =>
  byOrder((Array.isArray(raw) ? raw : []).filter(s => typeof s?.id === 'string' && typeof s?.project_id === 'string' && typeof s?.name === 'string' && !s.is_archived && !s.is_deleted)).map(s => ({
    id: s.id,
    projectId: s.project_id,
    name: s.name,
  }))

export const toLabels = (raw: unknown): Label[] =>
  byOrder((Array.isArray(raw) ? raw : []).filter(l => typeof l?.name === 'string')).map(l => ({ name: l.name, color: colorOf(l.color) }))

const suffixOf = (time: string) => (time ? `T${time}:00` : '')

/** A repeat in English, which every account may write whatever its language. */
const ENGLISH = /^(every|after|daily|weekly|monthly|quarterly|yearly)\b/i

/**
 * A due date as the API's task fields. A repeat goes as Todoist's own words,
 * which set its next date; a day with an hour as a string too, which Todoist
 * reads as a floating time in the account's timezone; a day alone as a date.
 * `lang` is the language the account writes its dates in.
 */
export const dueFields = (due: Due | null, lang: string | null = null): Record<string, string> => {
  if (!due || (!due.date && !due.recurrence)) return { due_string: 'no date' }
  // Todoist reads a repeat in English unless told otherwise.
  if (due.recurrence) return { due_string: due.recurrence, ...(lang && !ENGLISH.test(due.recurrence) ? { due_lang: lang } : {}) }
  return due.time ? { due_string: `${due.date} ${due.time}` } : { due_date: due.date }
}

/** Whether a task's due date already is the day and hour `due` asks for. */
const isAt = (task: Task | null, due: Due) => !due.date || task?.due === due.date + suffixOf(due.time) || (!due.time && task?.due?.slice(0, 10) === due.date)

/** The day a repeat starts on: the one asked for, else, to set an hour on, the one its words gave. */
const startOf = (task: Task | null, due: Due) => due.date || (due.time ? (task?.due?.slice(0, 10) ?? '') : '')

/** The parts of the account the worker reads, as the sync API names them. */
const PARTS = ['items', 'projects', 'sections', 'labels'] as const
type Part = (typeof PARTS)[number]

/** The account as the last sync left it: the API's own objects by id, and where the next sync starts. */
type Account = Record<Part, Map<string, any>> & { token: string; me: string | null; lang: string | null }

const noAccount = (): Account => ({ items: new Map(), projects: new Map(), sections: new Map(), labels: new Map(), token: '*', me: null, lang: null })

/** `account` with a sync's answer: what it names is taken over, what it says is over leaves. A full answer replaces everything. */
const synced = (account: Account, answer: any): Account => {
  const next = answer.full_sync ? noAccount() : { ...account }
  for (const part of PARTS) {
    next[part] = new Map(next[part])
    for (const raw of Array.isArray(answer[part]) ? answer[part] : []) {
      if (typeof raw?.id !== 'string') continue
      if (raw.is_deleted || raw.is_archived || raw.checked) next[part].delete(raw.id)
      else next[part].set(raw.id, raw)
    }
  }
  const user = answer.user
  // Nothing of the user changed: the answer has none, or an empty one.
  if (user?.id) {
    next.me = text(user.id)
    next.lang = text(user.features?.dateist_lang) ?? text(user.lang)
  }
  next.token = answer.sync_token
  return next
}

/** The tasks left out: those of an archived project, which Todoist hides, and those given to someone else in a shared one, which are theirs to do. */
const readingOf = (a: Account): Reading => ({
  tasks: [...a.items.values()]
    .filter(raw => a.projects.has(raw.project_id) && (!raw.responsible_uid || !a.me || raw.responsible_uid === a.me))
    .map(toTask)
    .filter((t): t is Task => t !== null),
  projects: toProjects([...a.projects.values()]),
  sections: toSections([...a.sections.values()]),
  labels: toLabels([...a.labels.values()]),
})

export type Deps = {
  fetcher?: typeof fetch
  /** Called after each change Todoist took. */
  onWrite?: () => void
}

export type Todoist = ReturnType<typeof createTodoist>

export function createTodoist({ fetcher = fetch, onWrite = () => {} }: Deps = {}) {
  /** One request: its status (0 when nothing answered) and its parsed answer (true for an empty one), or null without a token. */
  async function request(path: string, method: 'GET' | 'POST' | 'DELETE', body?: unknown): Promise<{ status: number; answer: any } | null> {
    const t = await token()
    if (!t) return null
    try {
      const r = await fetcher(`${API}${path}`, {
        method,
        headers: { Authorization: `Bearer ${t}`, ...(body === undefined || body instanceof URLSearchParams ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined || body instanceof URLSearchParams ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      const got = r.ok ? await r.text() : ''
      return { status: r.status, answer: !r.ok ? null : got ? JSON.parse(got) : true }
    } catch {
      return { status: 0, answer: null }
    }
  }
  const call = async (path: string, method: 'GET' | 'POST' | 'DELETE' = 'GET', body?: unknown): Promise<any> => (await request(path, method, body))?.answer ?? null

  let account = noAccount()
  let fullAt = 0

  /** One sync from where the last one ended. How it went. */
  async function sync(): Promise<'ok' | Failure> {
    const from = Date.now() - fullAt > FULL_MS ? '*' : account.token
    const r = await request('/sync', 'POST', new URLSearchParams({ sync_token: from, resource_types: JSON.stringify([...PARTS, 'user']) }))
    if (!r) return 'no_token'
    if (typeof r.answer?.sync_token !== 'string') {
      // A sync token Todoist no longer takes would be refused forever: the next reading starts over.
      if (r.status >= 400 && r.status < 500 && r.status !== 429) account = { ...account, token: '*' }
      return r.status === 401 || r.status === 403 ? 'refused' : 'unreachable'
    }
    account = synced(account, r.answer)
    if (from === '*' || r.answer.full_sync) fullAt = Date.now()
    // A whole account may come from a copy that lags: what changed since is asked for at once, as Todoist's documentation says.
    if (from === '*') await sync()
    return 'ok'
  }

  /** Runs a change; once Todoist took it, `onWrite` is told. */
  const write = async <T>(change: () => Promise<T | null | false>): Promise<T | null> => {
    const r = await change()
    if (r === null || r === false) return null
    onWrite()
    return r
  }
  const at = (id: string) => `/tasks/${encodeURIComponent(id)}`

  /**
   * Sets the task's day, and its hour when `time` is given (empty for none),
   * keeping the rest of its due date: the sync API's item_update with the
   * task's own due, as Todoist's MCP server reschedules. The REST update
   * would replace the due string and lose a routine's recurrence. A date
   * fixed to a timezone (ending in `Z`) stays one: the day and hour asked
   * for are local, as the panel shows them.
   */
  async function moveDue(id: string, date: string, time?: string): Promise<boolean> {
    const got = await call(at(id))
    if (!got) return false
    const due = (got as { due?: Record<string, unknown> | null }).due ?? {}
    const old = typeof due.date === 'string' ? due.date : ''
    const uuid = crypto.randomUUID()
    const isFixed = old.endsWith('Z')
    const hour = time ?? (isFixed ? localStamp(Date.parse(old)).slice(11, 16) : old.slice(11, 16))
    const moved = isFixed && hour ? new Date(`${date}T${hour}:00`).toISOString().replace(/\.\d+Z$/, 'Z') : date + (time === undefined && !isFixed ? old.slice(10) : suffixOf(hour))
    const command = { type: 'item_update', uuid, args: { id, due: { ...due, date: moved } } }
    const r = await call('/sync', 'POST', { commands: [command] })
    return r?.sync_status?.[uuid] === 'ok'
  }

  return {
    /** Every active task, dated or not, with the projects, sections and labels of the account. */
    async read(): Promise<Reading | Failure> {
      const status = await sync()
      return status === 'ok' ? readingOf(account) : status
    },

    /** Checks the task off (a routine moves to its next date). Whether Todoist took it. */
    closeTask: async (id: string) => (await write(() => call(`${at(id)}/close`, 'POST'))) !== null,

    /** Takes a check back: the task is active again. */
    reopenTask: async (id: string) => (await write(() => call(`${at(id)}/reopen`, 'POST'))) !== null,

    /** Creates a task from one line, which Todoist reads itself (`Water the plants tomorrow 18:00 #Garden @outside p1`). The task, or null. */
    quickAdd: (text: string) => write(async () => toTask(await call('/tasks/quick', 'POST', { text }))),

    /** Creates a task with each field given. The task, or null. */
    addTask: (task: NewTask) =>
      write(async () => {
        const created = toTask(
          await call('/tasks', 'POST', {
            content: task.content,
            ...(task.description ? { description: task.description } : {}),
            // A section says its project; without either the task goes to the Inbox.
            ...(task.sectionId ? { section_id: task.sectionId } : task.projectId ? { project_id: task.projectId } : {}),
            labels: task.labels,
            priority: task.priority,
            ...(task.due && (task.due.date || task.due.recurrence) ? dueFields(task.due, account.lang) : {}),
          }),
        )
        // A repeat's words set its next date: the day asked for comes after. Without an hour picked, the one the words gave stays.
        if (created && task.due?.recurrence) {
          const due = { ...task.due, date: startOf(created, task.due) }
          if (!isAt(created, due)) await moveDue(created.id, due.date, due.time || undefined)
        }
        return created
      }),

    /**
     * Changes a task: its fields, its due date, then where it is filed. `was`
     * is the task as it stood. A routine whose repeat stays keeps it when
     * only its day or hour moves, and an hour left empty then removes the
     * one it had; under new words an empty hour keeps the one they give.
     * Whether Todoist took every part.
     */
    async updateTask(id: string, change: Change, was: Task | null): Promise<boolean> {
      // A part Todoist took is told even when a later one fails.
      let isChanged = false
      const run = async () => {
        const fields: Record<string, unknown> = {}
        if (change.content !== undefined) fields.content = change.content
        if (change.description !== undefined) fields.description = change.description
        if (change.labels !== undefined) fields.labels = change.labels
        if (change.priority !== undefined) fields.priority = change.priority
        const due = change.due
        const keepsRepeat = !!due && !!due.recurrence && due.recurrence === was?.recurrence
        if (due !== undefined && !keepsRepeat) Object.assign(fields, dueFields(due, account.lang))
        let now = was
        if (Object.keys(fields).length) {
          now = toTask(await call(at(id), 'POST', fields))
          if (!now) return false
          isChanged = true
        }
        const dropsHour = keepsRepeat && !due.time && !!now?.due && now.due.length > 10
        const day = due?.recurrence ? startOf(now, due) : ''
        if (due && day && (dropsHour || !isAt(now, { ...due, date: day }))) {
          if (!(await moveDue(id, day, keepsRepeat ? due.time : due.time || undefined))) return false
          isChanged = true
        }
        if (change.place) {
          const { projectId, sectionId } = change.place
          if (!(await call(`${at(id)}/move`, 'POST', sectionId ? { section_id: sectionId } : { project_id: projectId }))) return false
          isChanged = true
        }
        return true
      }
      const ok = await run()
      if (isChanged) onWrite()
      return ok
    },

    /** Deletes the task for good: Todoist keeps no bin. */
    deleteTask: async (id: string) => (await write(() => call(at(id), 'DELETE'))) !== null,
  }
}
