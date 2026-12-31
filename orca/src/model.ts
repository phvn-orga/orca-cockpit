// The data the worker gathers and the panel draws: the contract between the
// worker's sources, the worker and the panel's views. Types and empty values
// only; what turns a raw reading into them lives with its source.

import type { SessionApproval, SessionRefusal, QuotaWindow, ReadReport, SessionPlace, SessionState, TerminalFocus } from './api'
import type { Domain } from './assess'

/** One ICMP probe over the last 30 s: median round trip (absent when nothing answered) and loss, percent. */
export type Probe = { rtt_ms?: number; loss: number }

/** One snapshot of the machine. A field the machine cannot give is absent. */
export type Machine = {
  cpu: { usage?: number; cores?: number[]; temp_c?: number; load?: number[] }
  memory: { total_mib?: number; available_mib?: number; swap_total_mib?: number; swap_used_mib?: number }
  gpus: {
    id: string
    name?: string
    usage?: number
    temp_c?: number
    vram_used_mib?: number
    vram_total_mib?: number
    gtt_used_mib?: number
    gtt_total_mib?: number
  }[]
  disks: { name: string; temp_c?: number; read_kib_s?: number; write_kib_s?: number }[]
  filesystems: { mount: string; total_mib: number; available_mib: number }[]
  network: {
    interfaces: {
      name: string
      kind: 'wifi' | 'ethernet'
      link: string
      rx_kib_s?: number
      tx_kib_s?: number
      wifi?: { signal_dbm?: number; rx_mbit_s?: number; tx_mbit_s?: number }
    }[]
    probes?: { gateway?: Probe; internet?: Probe }
  }
  pressure?: { cpu?: { some?: number; full?: number }; memory?: { some?: number; full?: number }; io?: { some?: number; full?: number } }
}

/** Programs that share a name, as one row: what they use together. */
export type ProcessRow = {
  name: string
  /** `agent`: the process tree of an agent's terminal, `name` its title then. */
  kind: 'agent' | 'app'
  sessionId: string | null
  /** The agent's terminal, as Orca's `agents.list` names it; absent for an app. */
  terminalId?: string
  /** Percent of all cores. */
  cpu: number
  memoryMib: number
  count: number
  /** What it is made of, the largest first, several processes that share a name as one part; empty when it is a single process. `isRest` for the one that holds what is left out. */
  parts: { name: string; cpu: number; memoryMib: number; count: number; isRest?: true }[]
}

/** What the person points at in the Machine tab: a domain, one of its measures by name, a program by its key (`programOf`), or one of its parts by name. */
export type Subject = { domain: Domain; measure?: string } | { program: string; part?: string }

/** The last question asked about a subject, kept until its agent is closed. `blocked`: the agent needs the person. */
export type Inquiry = { subject: Subject; question: string; state: 'working' | 'blocked' | 'answered' }

/** Recent readings for the charts, one per machine reading, oldest first: when (ms), percents, round trip (ms, null when nothing answered), disk reads and writes together (KiB/s). */
export type Series = { at: number[]; cpu: number[]; ram: number[]; gpu: number[]; ping: (number | null)[]; disk: number[] }

/** A recent reading of a quota window: time (ms) and percent. */
export type Sample = { at: number; percent: number }

/** A Todoist task reduced to what the panel uses. `due` is its date as the local clock reads it, `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM:SS`. */
export type Task = {
  id: string
  content: string
  /** The API's priority: 4 is the app's p1. */
  priority: number
  labels: string[]
  due: string | null
  isRecurring: boolean
  description: string
  /** How a routine repeats, in Todoist's words (`every day at 8:00`); null for a one-off. */
  recurrence: string | null
  projectId: string | null
  sectionId: string | null
  /** The task it is a sub-task of. */
  parentId: string | null
  /** Its place among its siblings. */
  order: number
}

/** A Todoist project. A sub-project's name carries its parents' (`Garden / Greenhouse`). */
export type Project = { id: string; name: string; color: string; isInbox: boolean }
export type Section = { id: string; projectId: string; name: string }
export type Label = { name: string; color: string }

/** How the last reading of Todoist went; `reading` until the first one is over, `no_token` without a token file, `refused` when Todoist rejects the token. */
export type TodoStatus = 'ok' | 'reading' | 'no_token' | 'refused' | 'unreachable'

/** What the worker reads of Todoist: every active task, dated or not, and where they are filed. */
export type Todo = {
  /** The tasks last read stay when it is not `ok`. */
  status: TodoStatus
  tasks: Task[] | null
  /** When the Todoist reading was taken (ms). */
  tasksAt: number | null
  projects: Project[]
  sections: Section[]
  labels: Label[]
  /** Tasks left out of `tasks`: the worker sends the panel the first of a very long list only. */
  moreTasks: number
}

/** A due date as the panel edits it: a day (`YYYY-MM-DD`), an hour (`HH:MM`) and how it repeats, each empty when absent. */
export type Due = { date: string; time: string; recurrence: string }

/** A task to create, filed where the panel says. */
export type NewTask = {
  content: string
  description?: string
  /** Null files it in the Inbox. */
  projectId: string | null
  sectionId: string | null
  labels: string[]
  priority: number
  due: Due | null
}

/** What to change of a task: an absent field stays as it is. */
export type Change = {
  content?: string
  description?: string
  labels?: string[]
  priority?: number
  /** Null clears the date. */
  due?: Due | null
  /** Where to file it. */
  place?: { projectId: string; sectionId: string | null }
}

/** How long a deleted task can be brought back: the worker deletes it in Todoist only then. */
export const UNDO_MS = 6000
/** What the worker waits past that: the panel's offer starts once its request was answered, so it ends later. */
export const UNDO_GRACE_MS = 1500

/** An agent open in the focused workspace, which a task or a question can be sent to. */
export type Agent = { terminalId: string; title: string; agent: string; state: AgentState; stateStartedAt: number }

/** What the send menu offers: the workspace's agents, the agent types installed, the Git projects a workspace can be created in. `isHere`: on the machine the panel describes, for the focused workspace and for each project. */
export type SendTargets = { agents: Agent[]; types: { id: string; name: string }[]; projects: { id: string; name: string; isHere: boolean }[]; isHere: boolean }

export const NO_TARGETS: SendTargets = { agents: [], types: [], projects: [], isHere: false }

/** Where a task was sent, kept by the plugin until the task is done. */
export type SentTask = {
  taskId: string
  at: number
  /** What the panel names it by: the agent's title, or the workspace's name. */
  title: string
  workspaceId: string
  terminalId: string | null
  /** The Claude Code session that runs there, once known. */
  sessionId: string | null
}

export type AgentState = 'working' | 'blocked' | 'waiting' | 'done'

export type PlacePr = {
  number: number
  title: string
  state: 'open' | 'merged' | 'closed'
  isDraft: boolean
  base: string
  url: string
  /** The last commit pushed to it. */
  head: string | null
  openedAt: number | null
  /** Null where the forge does not say it: Azure DevOps. */
  updatedAt: number | null
  /** When it was merged or closed. */
  closedAt: number | null
  /** Merged or closed, and its branch has other commits since: work goes on there. */
  hasMoved?: true
}

export type JobState = 'passed' | 'failed' | 'running' | 'pending' | 'skipped'

export type PlaceJob = {
  name: string
  state: JobState
  startedAt: number | null
  finishedAt: number | null
  /** For one that failed: what the forge reads its errors and its log by, and its page. */
  id?: string
  url?: string
}

/** The pipelines that tested a branch's head, as one rollup with their jobs. */
export type PlaceChecks = {
  state: 'passed' | 'failed' | 'running' | 'pending'
  /** The first start and, once every job is over, the last end (ms). */
  startedAt: number | null
  finishedAt: number | null
  /** The failing pipeline's page, else the first one's. */
  url: string | null
  jobs: PlaceJob[]
  /** Jobs left out of `jobs`: the worker sends the panel the first of a long list only. */
  moreJobs: number
}

/** Where a pull request is read. */
export type Forge = 'github' | 'azure'

/** How a reading of the forge went; `reading` until the first one is over, `missing` without its CLI, `signed_out` when that CLI has no account, `elsewhere` for a remote on neither forge, which is not read, `unresolved` when `ssh` did not say the remote's real host. */
export type ForgeStatus = 'ok' | 'elsewhere' | 'unresolved' | 'reading' | 'missing' | 'signed_out' | 'not_found' | 'rate_limited' | 'unreachable'

/** Why the forge of one of its branches gives none. */
export type Unfound = { forge: Forge; status: Exclude<ForgeStatus, 'ok'> } | null

/** A place with what the forge says of its branch. `pr` and `checks` are null when it has none, which is only known once `status` is `ok`; `status` is null without a remote. `forge` and `repo` are null until known: the repository is `owner/name` on GitHub, `organization/project/name` on Azure DevOps, in lower case. */
export type Place = SessionPlace & { forge: Forge | null; repo: string | null; pr: PlacePr | null; checks: PlaceChecks | null; status: ForgeStatus | null }

/** A pull request of a session. Its worktree may be gone. */
export type SessionPull = {
  /** `<repo>@<branch>`: one for each branch of a session. */
  key: string
  /** The repository's own name; `repo` is the whole one, as `Place` has it. */
  name: string
  repo: string
  forge: Forge
  branch: string
  pr: PlacePr
  checks: PlaceChecks | null
  status: ForgeStatus
  /** A workspace of Orca holds a worktree on its branch: its changes show there, else on the forge. */
  hasWorkspace: boolean
}

export type PullCommit = { sha: string; title: string; body: string; at: number | null; url: string }

/** `added` and `removed` count lines, null where the forge does not count them. */
export type PullFile = { path: string; change: 'added' | 'modified' | 'deleted' | 'renamed'; added: number | null; removed: number | null; url: string }

/** An error the forge reports of a check, with where it is when it says so. */
export type PullError = { message: string; path: string | null; line: number | null; url: string | null }

/** What is read of a pull request once it is opened. */
export type PullDetails = {
  /** Markdown. */
  description: string
  /** The last one first; `commitCount` and `fileCount` count those left out too. */
  commits: PullCommit[]
  commitCount: number
  files: PullFile[]
  fileCount: number
  added: number | null
  removed: number | null
  /** The errors of each failed check, by its `id`. One that only gave its exit code has none. */
  errors: Record<string, PullError[]>
}

/** The end of the step that failed, and how many lines the step printed. */
export type PullLog = { step: string | null; lines: string[]; total: number }

export type WorkItem = { title: string; repo: string; number: number; url: string; state: 'todo' | 'progress' | 'done' }

/** What Orca linked to the focused workspace: an issue, with its sub-issues when it has some (an epic). */
export type Work = WorkItem & { children: WorkItem[] }

/** A pull request a topic waits on, read on its own when no place holds it. The key is `<owner>/<name>#<number>`. */
export type AwaitedPrs = Record<string, { pr: PlacePr | null; checks: PlaceChecks | null; status: ForgeStatus }>

/** A Claude Code session, as the session picker lists it. */
export type SessionChoice = {
  sessionId: string
  title: string
  /** The workspace's name in Orca. */
  workspace: string
  /** The Orca project the workspace belongs to; null for a folder that belongs to none. */
  project: string | null
  /** Orca's word, but `done` for a session it calls working when only background tasks run there. */
  agentState: AgentState
  /** The background tasks that still run in a session that waits for the person. */
  background: string[]
  stateStartedAt: number
  activeAt: number
  focus: TerminalFocus | null
  focusedAt: number | null
}

/** The Claude Code session the panel shows. */
export type SessionView = SessionChoice & {
  terminalId: string | null
  /** Claude Code is gone: its data stays, dimmed, until another session takes its place. */
  isEnded: boolean
  /** What the session last posted, and when it arrived (ms); null when it posts nothing. */
  state: SessionState | null
  receivedAt: number | null
  /** What its process tree uses; null until read. */
  resources: { cpu: number; memoryMib: number; processes: number } | null
  places: Place[]
  /** Its pull requests: the open ones first, then the last merged or closed. */
  pulls: SessionPull[]
  /** Why the forge of one of its branches gives no pull request; null when each was read. */
  unfound: Unfound
  /** The whole paths of its Markdown files that open as a copy: no workspace holds them, or they are temporary. */
  copies?: string[]
  awaited: AwaitedPrs
  /** The person chose it in the picker. */
  isManual: boolean
}

/** Something that waits for the person in any workspace. The tasks that do are the panel's own to add. */
export type Attention = {
  /** Stable while it waits. */
  id: string
  /** `question`: a dialog is open; `approval`: a request waits; `topic`: a topic awaits an answer; `checks`: a pull request's checks failed. */
  kind: 'question' | 'approval' | 'topic' | 'checks'
  /** The request, for an `approval`. */
  approval?: SessionApproval
  /** The places, in the request's links, of the Markdown files outside the session's workspace: they open as a copy. */
  copies?: number[]
  /** The session's refusal of the last answer to it. */
  refusal?: SessionRefusal
  sessionId: string
  /** The other sessions on the same branch, for `checks`: one fix settles them all. */
  sharedWith?: string[]
  title: string
  detail: string
  /** When it began to wait (ms), null when unknown. */
  at: number | null
  /** The topic to answer, for `topic`. */
  topic: string | null
  /** The failing run's page, for `checks`. */
  url: string | null
  /** The pull request whose checks failed, by its key in `SessionView.pulls`; null for a branch without one. */
  pull: string | null
}

/** What the panel draws apart from Todoist, which goes to it on its own when it changes. A part with no reading yet is null. */
export type Live = {
  machine: Machine | null
  series: Series
  processes: ProcessRow[] | null
  quotas: { at: number; windows: QuotaWindow[] } | null
  /** Each window's recent readings, by window name, oldest first. */
  quotaHistory: Record<string, Sample[]>
  reads: { at: number; reports: ReadReport[] } | null
  work: Work | null
  attention: Attention[]
  /** The sessions of every workspace, the focused one's first, the one used last first. */
  sessions: SessionChoice[]
  /** Null when no Claude Code session can be shown. */
  session: SessionView | null
  sent: SentTask[]
  inquiries: Inquiry[]
}

export const EMPTY_TODO: Todo = { status: 'reading', tasks: null, tasksAt: null, projects: [], sections: [], labels: [], moreTasks: 0 }

export const EMPTY_LIVE: Live = {
  machine: null,
  series: { at: [], cpu: [], ram: [], gpu: [], ping: [], disk: [] },
  processes: null,
  quotas: null,
  quotaHistory: {},
  reads: null,
  work: null,
  attention: [],
  sessions: [],
  session: null,
  sent: [],
  inquiries: [],
}
