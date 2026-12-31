// Sends a prompt to an agent: one open in the focused workspace, a new one
// there, or one in a new workspace of a project. Then what is sent the most, a
// task: where each one went is kept in the plugin's storage until it is done.

import type { PluginRequestInput, PluginRequestOutput } from 'orca'
import type { OrcaWorkerApi } from 'orca/worker'

import './protocol'
import type { SessionState } from './api'
import type { AgentState, SendTargets, SentTask } from './model'
import type { SendTo } from './protocol'
import type { runCli } from './run'
import { agentStateOf } from './sessions'
import type { Session } from './sessions'
import { createStored } from './stored'

/** The storage key of the tasks sent. */
const KEY = 'sent'
/** The longest name given to a workspace: Orca makes its folder and its branch from it. */
const NAME_MAX = 50
/** When the panel is answered at the latest (ms): it gives up on a request after 30 s, and a workspace's setup can take minutes. */
const ANSWER_MS = 25_000

export const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The agent reads the task itself: it names it by its link and says what to read first. */
export const promptFor = (id: string, content: string) =>
  `Work on the Todoist task "${oneLine(content)}" (https://app.todoist.com/app/task/${encodeURIComponent(id)}). Read its description and its comments first.`

/** A workspace's name from a task's title: its links as their words, cut at a word. A slash would nest its branch. */
export const nameFor = (content: string): string => {
  const text = oneLine(content.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, '').replace(/[/\\*_`]+/g, ' '))
  return text.length <= NAME_MAX ? text : text.slice(0, NAME_MAX + 1).replace(/\s+\S*$/, '').slice(0, NAME_MAX)
}

/** A text of several lines goes to a terminal as one paste: typed as it is, an agent would take each line for a prompt. A control character could end the paste. */
export const pasted = (text: string) => {
  const plain = text.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '')
  return plain.includes('\n') ? `\x1b[200~${plain}\x1b[201~` : plain
}

/** Whether a prompt can be typed into an agent: one that asks something would take it as its answer. */
export const takesPrompt = (state: AgentState) => state === 'working' || state === 'done'

/** The agents `orca agent installed --json` lists, the person's default one first. */
export const typesFrom = (stdout: string): SendTargets['types'] => {
  try {
    const agents: any[] = JSON.parse(stdout).result.agents
    return agents
      .filter(a => typeof a?.id === 'string')
      .sort((a, b) => Number(!!b.default) - Number(!!a.default))
      .map(a => ({ id: a.id, name: typeof a.name === 'string' ? a.name : a.id }))
  } catch {
    return []
  }
}

/** Whether a host, as Orca names it, is this machine. A row that names none is. */
export const isLocalHost = (hostId: string | null | undefined) => (hostId ?? 'local') === 'local'

const isSent = (v: any): v is SentTask => typeof v?.taskId === 'string' && typeof v.workspaceId === 'string' && typeof v.title === 'string' && typeof v.at === 'number'

export type SenderOptions = {
  host: OrcaWorkerApi['host']
  run: typeof runCli
  cli: () => string
  /** What a session says of itself, which Orca may not know: its title, that it asks something, and its state whole. */
  about: (sessionId: string) => { title: string | null; isAsking: boolean; said?: SessionState | undefined }
  /** Whether a workspace is on this machine. */
  isHere: (workspaceId: string) => boolean
  notice: (text: string) => void
  answerMs?: number
}

export type Message = {
  prompt: string
  /** What a workspace made for it is named after. */
  title: string
  /** Its agent must run on this machine. */
  isLocal?: boolean
}

/** Where a prompt went. `title` is the agent's, or the new workspace's name. */
export type Landing = { title: string; workspaceId: string; terminalId: string | null; sessionId: string | null }

export type Sender = {
  targets(): Promise<SendTargets>
  /** Sends a prompt, and answers before the panel gives up; `what` names it in the notice of a refusal that comes later. */
  send(to: SendTo, message: Message, what: string, onSent: (landing: Landing) => void, onRefused?: (isLate: boolean) => void): Promise<{ ok: boolean; reason: string | null }>
}

const AWAY = 'It would run on another machine than the one shown here'

export function createSender({ host, run, cli, about, isHere, notice, answerMs = ANSWER_MS }: SenderOptions): Sender {
  const aboutOf = (sessionId: string | null | undefined): ReturnType<SenderOptions['about']> => (sessionId ? about(sessionId) : { title: null, isAsking: false })
  const types = async () => typesFrom((await run(cli(), ['agent', 'installed', '--json'])).stdout)
  const focused = async () => (await host.call('workspace.readContext'))?.workspaceId

  /** Does the sending; what it throws is why it could not. */
  const deliver = async (to: SendTo, { prompt, title: named, isLocal }: Message): Promise<Landing> => {
    if (to.kind === 'newWorkspace') {
      const project = (await host.call('project.list')).projects.find(p => p.id === to.projectId)
      if (!project) throw new Error('Orca no longer has this project')
      if (isLocal && !isLocalHost(project.hostId)) throw new Error(AWAY)
      const name = nameFor(named)
      const made = await host.call('workspace.create', { projectId: project.id, ...(project.hostId ? { hostId: project.hostId } : {}), ...(name ? { name } : {}), agent: to.type, prompt })
      return { title: name || project.name, workspaceId: made.workspaceId, terminalId: made.terminalId ?? null, sessionId: null }
    }
    const workspaceId = await focused()
    if (!workspaceId) throw new Error('No workspace is open')
    if (isLocal && !isHere(workspaceId)) throw new Error(AWAY)
    if (to.kind === 'newAgent') {
      const { terminalId } = await host.call('agent.launch', { workspaceId, agent: to.type, prompt })
      const name = (await types()).find(t => t.id === to.type)?.name ?? to.type
      return { title: `New ${name} agent`, workspaceId, terminalId, sessionId: null }
    }
    // Read now: the agent may have started asking since the menu listed it.
    const agent = (await host.call('agents.list')).agents.find(a => a.terminalId === to.terminalId)
    if (!agent) throw new Error('This agent is gone')
    const { title, isAsking } = aboutOf(agent.sessionId)
    if (!takesPrompt(agent.state) || isAsking) throw new Error('This agent asks something: answer it first')
    const { accepted } = await host.call('terminal.sendText', { terminalId: to.terminalId, text: pasted(prompt), enter: true })
    if (!accepted) throw new Error('The terminal did not take the prompt')
    return { title: title ?? agent.title ?? 'Agent', workspaceId, terminalId: to.terminalId, sessionId: agent.sessionId ?? null }
  }

  return {
    async targets() {
      const [workspaceId, agents, projects, installed] = await Promise.all([
        focused().catch(() => undefined),
        host.call('agents.list').then(r => r.agents, () => []),
        host.call('project.list').then(r => r.projects, () => []),
        types(),
      ])
      return {
        agents: agents.flatMap(a => (a.terminalId ? [{ terminalId: a.terminalId, title: aboutOf(a.sessionId).title ?? a.title ?? 'Agent', agent: a.agent ?? '', ...agentStateOf(a, aboutOf(a.sessionId).said) }] : [])),
        types: installed,
        projects: projects.filter(p => p.kind === 'git' && !p.hidden).map(({ id, name, hostId }) => ({ id, name, isHere: isLocalHost(hostId) })),
        isHere: !!workspaceId && isHere(workspaceId),
      }
    },

    async send(to, message, what, onSent, onRefused) {
      const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
      let isAnswered = false
      const done = deliver(to, message).then(
        landing => {
          onSent(landing)
          return { ok: true, reason: null }
        },
        e => {
          onRefused?.(isAnswered)
          if (isAnswered) notice(`${what} was not sent: ${reasonOf(e)}`)
          return { ok: false, reason: reasonOf(e) }
        },
      )
      let timer: ReturnType<typeof setTimeout> | undefined
      const late = new Promise<{ ok: boolean; reason: null }>(answer => (timer = setTimeout(() => answer({ ok: true, reason: null }), answerMs)))
      const answer = await Promise.race([done, late])
      clearTimeout(timer)
      isAnswered = true
      return answer
    },
  }
}

export type SendOptions = {
  sender: Sender
  storage: OrcaWorkerApi['storage']
  /** Called when where a task went changed. */
  onChange: () => void
}

export type Send = {
  send(input: PluginRequestInput<'task.send'>): Promise<PluginRequestOutput<'task.send'>>
  view(): SentTask[]
  /** Names the session of each agent a task went to, once Orca lists it. */
  resolve(sessions: readonly Session[]): void
  /** Forgets the tasks that are no longer active. */
  keep(active: ReadonlySet<string>): void
  forget(taskId: string): void
}

export function createSend({ sender, storage, onChange }: SendOptions): Send {
  const { view, change, add } = createStored(storage, KEY, isSent, s => s.taskId, onChange)

  return {
    send: ({ id, content, to }) => {
      const at = Date.now()
      return sender.send(to, { prompt: promptFor(id, content), title: content }, 'The task', landing => add({ taskId: id, at, ...landing }))
    },

    view,

    resolve(sessions) {
      const next = view().map(s => {
        const sessionId = s.sessionId || !s.terminalId ? s.sessionId : (sessions.find(x => x.terminalId === s.terminalId)?.sessionId ?? null)
        return sessionId === s.sessionId ? s : { ...s, sessionId }
      })
      if (next.some((s, i) => s !== view()[i])) change(next)
    },

    keep(active) {
      if (view().some(s => !active.has(s.taskId))) change(view().filter(s => active.has(s.taskId)))
    },

    forget(taskId) {
      if (view().some(s => s.taskId === taskId)) change(view().filter(s => s.taskId !== taskId))
    },
  }
}
