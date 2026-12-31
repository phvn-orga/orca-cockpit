// The panel <-> worker contract, declared once: the panel and the worker both read it.
import type { Action } from './api'
import type { Change, ForgeStatus, Live, NewTask, PullDetails, PullLog, SendTargets, Subject, Task, Todo } from './model'

export {}

type Ok = { ok: boolean }

/** Where to send a task or a question: an open agent, a new one in the focused workspace, or a new workspace of a project with an agent started in it. */
export type SendTo = { kind: 'agent'; terminalId: string } | { kind: 'newAgent'; type: string } | { kind: 'newWorkspace'; type: string; projectId: string }

/** A check of a session's pull request. */
export type PullJob = { sessionId: string; key: string; job: string }

declare module 'orca' {
  interface PluginRequests {
    /** Everything the panel draws but Todoist, as the worker last read it. */
    state: { output: Live }
    todoist: { output: Todo }
    /** Reads Todoist again: the panel asks when the person opens the tasks. */
    'todoist.sync': { output: Ok }
    /** One task with its whole description; null when it is gone. */
    'task.get': { input: { id: string }; output: Task | null }
    /** Checks a task off (a routine moves to its next date). Whether Todoist took it. */
    'task.close': { input: { id: string }; output: Ok }
    'task.reopen': { input: { id: string }; output: Ok }
    /** Creates a task: from one line Todoist reads itself, or with each field given. The task, or null when refused. */
    'task.add': { input: { text: string } | { task: NewTask }; output: { ok: boolean; task: Task | null } }
    'task.update': { input: { id: string; change: Change }; output: Ok }
    /** Deletes a task: at once with `isNow`, else once the undo delay (`UNDO_MS`) is over. */
    'task.delete': { input: { id: string; isNow?: boolean }; output: Ok }
    /** Takes a delete back within its delay. False when it is too late. */
    'task.undelete': { input: { id: string }; output: Ok }
    /** What the send menu offers now. */
    'task.targets': { output: SendTargets }
    /** Sends a task to an agent and keeps where it went. `reason` in words when it could not. */
    'task.send': { input: { id: string; content: string; to: SendTo }; output: { ok: boolean; reason: string | null } }
    /** Asks an agent about what the Machine tab shows: the worker adds its figures. `reason` in words when it could not. */
    'machine.ask': { input: { subject: Subject; question: string; to: SendTo }; output: { ok: boolean; reason: string | null } }
    /** Brings the agent asked about a subject to the front. */
    'machine.showAgent': { input: { subject: Subject }; output: { ok: boolean; reason?: string } }
    /** Opens a URL in a browser tab of the focused workspace. `reason` in words when it was refused. */
    open: { input: { url: string }; output: { ok: boolean; reason?: string } }
    /** Opens a link of a waiting request, by its place in the request's list: a file in Orca's editor (a copy of a Markdown one outside the workspace), a page in its browser. */
    openLink: { input: { sessionId: string; id: number; index: number }; output: { ok: boolean; reason?: string } }
    /**
     * Opens a file of a session's state: `place` its place's path, null for a temporary one.
     * A change opens its diff in the workspace that holds it, a file with none opens there,
     * and one no workspace holds, or a temporary one, shows as text, or as a copy in Orca's editor for Markdown.
     */
    openFile: { input: { sessionId: string; place: string | null; path: string; isStaged: boolean }; output: { ok: boolean; reason?: string } }
    /** What a pull request of a session holds, by its key; null when it could not be read, `status` saying why. */
    'pull.read': { input: { sessionId: string; key: string }; output: { details: PullDetails | null; status: ForgeStatus } }
    /** The end of the step that failed in a check, by the job's `id`; null when the forge gives no log. */
    'pull.log': { input: PullJob; output: { log: PullLog | null } }
    /** Opens the whole log of a check as text. */
    'pull.openLog': { input: PullJob; output: { ok: boolean; reason?: string } }
    /** Shows the workspace of a pull request with Orca's Source Control open: its commits, its files and their diffs. */
    'pull.review': { input: { sessionId: string; key: string }; output: { ok: boolean; reason?: string } }
    /** Opens a file of the repository in the pull request's workspace, at a line. */
    'pull.openFile': { input: { sessionId: string; key: string; path: string; line: number | null }; output: { ok: boolean; reason?: string } }
    /** Reads the focused workspace's agents again: the panel asks when Orca says a workspace or an agent changed. */
    'session.sync': { output: Ok }
    /** Shows this session, and brings its terminal to the front with `isFocused`. */
    'session.pick': { input: { sessionId: string; isFocused?: boolean }; output: Ok }
    /** Queues an action for a session, which runs it at its next poll. False when the session does not listen. */
    'session.action': { input: { sessionId: string; action: Action }; output: Ok }
  }
  interface PluginPanelEvents {
    /** Posted to every open panel whenever a reading changes. */
    state: Live
    /** Posted when the Todoist reading changes. */
    todoist: Todo
    /** Something the person should know that no request of theirs answers. */
    notice: { text: string }
    /** A question about the machine that could not leave, after the panel was told that it had: the person gets it back. */
    unsent: { subject: Subject; question: string }
  }
}
