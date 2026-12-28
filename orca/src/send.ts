// Sends a task to an agent: one open in the focused workspace, a new one
// there, or one in a new workspace of a project. Where each task went is kept
// in the plugin's storage until the task is done.

import type { PluginRequestInput, PluginRequestOutput } from 'orca'
import type { OrcaWorkerApi } from 'orca/worker'

import './protocol'
import type { SessionState } from './api'
import type { AgentState, SendTargets, SentTask } from './model'
import type { runCli } from './run'
import { agentStateOf } from './sessions'
import type { Session } from './sessions'

/** The storage key of the tasks sent. */
const KEY = 'sent'
/** The longest name given to a workspace: Orca makes its folder and its branch from it. */
const NAME_MAX = 50
/** When the panel is answered at the latest (ms): it gives up on a request after 30 s, and a workspace's setup can take minutes. */
const ANSWER_MS = 25_000

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The agent reads the task itself: it names it by its link and says what to read first. */
export const promptFor = (id: string, content: string) =>
  `Work on the Todoist task "${oneLine(content)}" (https://app.todoist.com/app/task/${encodeURIComponent(id)}). Read its description and its comments first.`

/** A workspace's name from a task's title: its links as their words, cut at a word. A slash would nest its branch. */
export const nameFor = (content: string): string => {
  const text = oneLine(content.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, '').replace(/[/\\*_`]+/g, ' '))
  return text.length <= NAME_MAX ? text : text.slice(0, NAME_MAX + 1).replace(/\s+\S*$/, '').slice(0, NAME_MAX)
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

const isSent = (v: any): v is SentTask => typeof v?.taskId === 'string' && typeof v.workspaceId === 'string' && typeof v.title === 'string' && typeof v.at === 'number'

export type SendOptions = {
  orca: Pick<OrcaWorkerApi, 'host' | 'storage'>
  run: typeof runCli
  cli: () => string
  /** What a session says of itself, which Orca may not know: its title, that it asks something, and its state whole. */
  about: (sessionId: string) => { title: string | null; isAsking: boolean; said?: SessionState | undefined }
  /** Called when where a task went changed. */
  onChange: () => void
  notice: (text: string) => void
  answerMs?: number
}

export type Send = {
  targets(): Promise<SendTargets>
  send(input: PluginRequestInput<'task.send'>): Promise<PluginRequestOutput<'task.send'>>
  view(): SentTask[]
  /** Names the session of each agent a task went to, once Orca lists it. */
  resolve(sessions: readonly Session[]): void
  /** Forgets the tasks that are no longer active. */
  keep(active: ReadonlySet<string>): void
  forget(taskId: string): void
}

export function createSend(o: SendOptions): Send {
  const { host, storage } = o.orca
  let sent: SentTask[] = []
  const change = (next: SentTask[]) => {
    sent = next
    void storage.set(KEY, sent).catch(() => {})
    o.onChange()
  }
  const add = (task: SentTask) => change([...sent.filter(s => s.taskId !== task.taskId), task])

  void storage
    .get(KEY)
    .then(kept => {
      if (!Array.isArray(kept)) return
      // A task sent while the storage was read is newer than what it holds.
      sent = [...(kept as unknown[]).filter(isSent).filter(k => !sent.some(s => s.taskId === k.taskId)), ...sent]
      o.onChange()
    })
    .catch(() => {})

  const aboutOf = (sessionId: string | null | undefined): ReturnType<SendOptions['about']> => (sessionId ? o.about(sessionId) : { title: null, isAsking: false })
  const types = async () => typesFrom((await o.run(o.cli(), ['agent', 'installed', '--json'])).stdout)

  /** Does the sending; what it throws is why it could not. */
  const deliver = async ({ id, content, to }: PluginRequestInput<'task.send'>): Promise<void> => {
    const prompt = promptFor(id, content)
    const at = Date.now()
    if (to.kind === 'newWorkspace') {
      const project = (await host.call('project.list')).projects.find(p => p.id === to.projectId)
      if (!project) throw new Error('Orca no longer has this project')
      const name = nameFor(content)
      const made = await host.call('workspace.create', { projectId: project.id, ...(project.hostId ? { hostId: project.hostId } : {}), ...(name ? { name } : {}), agent: to.type, prompt })
      return add({ taskId: id, at, title: name || project.name, workspaceId: made.workspaceId, terminalId: made.terminalId ?? null, sessionId: null })
    }
    const workspaceId = (await host.call('workspace.readContext'))?.workspaceId
    if (!workspaceId) throw new Error('No workspace is open')
    if (to.kind === 'newAgent') {
      const { terminalId } = await host.call('agent.launch', { workspaceId, agent: to.type, prompt })
      const name = (await types()).find(t => t.id === to.type)?.name ?? to.type
      return add({ taskId: id, at, title: `New ${name} agent`, workspaceId, terminalId, sessionId: null })
    }
    // Read now: the agent may have started asking since the menu listed it.
    const agent = (await host.call('agents.list')).agents.find(a => a.terminalId === to.terminalId)
    if (!agent) throw new Error('This agent is gone')
    const { title, isAsking } = aboutOf(agent.sessionId)
    if (!takesPrompt(agent.state) || isAsking) throw new Error('This agent asks something: answer it first')
    const { accepted } = await host.call('terminal.sendText', { terminalId: to.terminalId, text: prompt, enter: true })
    if (!accepted) throw new Error('The terminal did not take the prompt')
    add({ taskId: id, at, title: title ?? agent.title ?? 'Agent', workspaceId, terminalId: to.terminalId, sessionId: agent.sessionId ?? null })
  }

  return {
    async targets() {
      const [agents, projects, installed] = await Promise.all([
        host.call('agents.list').then(r => r.agents, () => []),
        host.call('project.list').then(r => r.projects, () => []),
        types(),
      ])
      return {
        agents: agents.flatMap(a => (a.terminalId ? [{ terminalId: a.terminalId, title: aboutOf(a.sessionId).title ?? a.title ?? 'Agent', agent: a.agent ?? '', ...agentStateOf(a, aboutOf(a.sessionId).said) }] : [])),
        types: installed,
        projects: projects.filter(p => p.kind === 'git' && !p.hidden).map(({ id, name }) => ({ id, name })),
      }
    },

    async send(input) {
      const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
      let isAnswered = false
      const done = deliver(input).then(
        () => ({ ok: true, reason: null }),
        e => {
          if (isAnswered) o.notice(`The task was not sent: ${reasonOf(e)}`)
          return { ok: false, reason: reasonOf(e) }
        },
      )
      let timer: ReturnType<typeof setTimeout> | undefined
      const late = new Promise<{ ok: boolean; reason: null }>(answer => (timer = setTimeout(() => answer({ ok: true, reason: null }), o.answerMs ?? ANSWER_MS)))
      const answer = await Promise.race([done, late])
      clearTimeout(timer)
      isAnswered = true
      return answer
    },

    view: () => sent,

    resolve(sessions) {
      const next = sent.map(s => {
        const sessionId = s.sessionId || !s.terminalId ? s.sessionId : (sessions.find(x => x.terminalId === s.terminalId)?.sessionId ?? null)
        return sessionId === s.sessionId ? s : { ...s, sessionId }
      })
      if (next.some((s, i) => s !== sent[i])) change(next)
    },

    keep(active) {
      if (sent.some(s => !active.has(s.taskId))) change(sent.filter(s => active.has(s.taskId)))
    },

    forget(taskId) {
      if (sent.some(s => s.taskId === taskId)) change(sent.filter(s => s.taskId !== taskId))
    },
  }
}
