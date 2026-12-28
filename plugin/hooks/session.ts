// What the engine says of the session: read when a state is built where `$`
// answers it, kept here from the events where it only tells of changes.

import { update } from 'claude-code'
import type { SessionState as EngineState, EngineInterface, SessionUsage as Figures, TurnCompleteInput, TurnStartInput } from 'claude-code'

import type { OrcaCockpitTotals } from '../types'
import type { ContextCategory, SessionState, TerminalFocus } from './api'

type $ = EngineInterface

const TOTALS = { plugin: 'orca-cockpit', key: 'totals' } as const
const FOCUS = { plugin: 'engine', key: 'focus' } as const
const TTL_MS = { '5m': 300_000, '1h': 3_600_000 }
/** What a question quotes of a command at most. */
const QUOTED = 200

/** The two waits a call's dialog may be. */
type Dialog = 'permission prompt' | 'input needed'

type Heard = Pick<SessionState, 'effort' | 'turn' | 'question' | 'focus' | 'focusedAt'> & {
  /** When the main thread's last turn ended (ms). */
  idleAt: number | null
  /** A turn, a command or a subagent runs, as the engine says it: a background command alone does not count. */
  isBusy: boolean
  /** What the session waits on, as the engine says it; null while it does not wait. */
  waitingFor: NonNullable<EngineState['waitingFor']> | null
  /** The last dialog that opened for a call, until the session stops waiting, and the wait the engine calls it by. */
  dialog: { waitingFor: Dialog; text: string } | null
  categories: ContextCategory[]
  /** When each subagent ended (ms), by id: `$.agent.list()` does not say. */
  ended: Map<string, number>
}

const nothing = (): Heard => ({ idleAt: null, isBusy: false, effort: null, turn: null, question: null, focus: 'unknown', focusedAt: null, waitingFor: null, dialog: null, categories: [], ended: new Map() })

let heard = nothing()

/** The session entered another conversation, or the plugin was just loaded: what was heard starts over, but for the terminal's focus. */
export async function enterSession($: $): Promise<void> {
  heard = { ...nothing(), focus: heard.focus, focusedAt: heard.focusedAt }
  const [now, info, focus, totals, turns] = await Promise.all([
    $.clock.now(),
    $.session.info(),
    $.state.get(FOCUS),
    $.state.get(TOTALS),
    $.session.turns(),
  ])
  // Loaded during a turn, the mod did not hear it start: `turn` stays unknown until it ends.
  heard.isBusy = info.state?.status === 'busy'
  if (!heard.isBusy) heard.turn = { isRunning: false, startedAt: null, tool: null }
  // Found focused, it is dated from now; found without the focus, nothing says when it had it.
  if (heard.focus === 'unknown') {
    heard.focus = terminalFocus(focus.value)
    if (heard.focus === 'focused') heard.focusedAt = now
  }
  if (totals.value === undefined) {
    const tokens = turns === 0 ? { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 } : null
    await update($, TOTALS, held => held ?? { workMs: 0, tokens }, { lasts: 'transcript' })
  }
}

export async function turnStarted($: $, e: TurnStartInput): Promise<void> {
  if (e.agentId === undefined) {
    heard.turn = { isRunning: true, startedAt: await $.clock.now(), tool: null }
    heard.idleAt = null
  }
  // A finished subagent was sent another message.
  else heard.ended.delete(e.agentId)
}

export async function turnEnded($: $, e: TurnCompleteInput): Promise<void> {
  const now = await $.clock.now()
  if (e.agentId === undefined) {
    heard.turn = { isRunning: false, startedAt: null, tool: null }
    heard.idleAt = now
  } else heard.ended.set(e.agentId, now)
  await update(
    $,
    TOTALS,
    held => {
      const { workMs, tokens } = held ?? { workMs: 0, tokens: null }
      return {
        workMs: workMs + (e.agentId === undefined ? e.durationMs : 0),
        tokens: tokens && {
          input: tokens.input + (e.usage?.input_tokens ?? 0),
          output: tokens.output + (e.usage?.output_tokens ?? 0),
          cacheWrite: tokens.cacheWrite + (e.usage?.cache_creation_input_tokens ?? 0),
          cacheRead: tokens.cacheRead + (e.usage?.cache_read_input_tokens ?? 0),
        },
      }
    },
    { lasts: 'transcript' },
  )
}

/** The main thread's tool, from its permission check until the next request to the model. */
export function toolStarted(tool: string): void {
  if (heard.turn?.isRunning) heard.turn = { ...heard.turn, tool }
}

/** The main thread asks its model again, at `effort`: its tools have ended. */
export function stepStarted(effort: string | number | undefined): void {
  heard.effort = effort === undefined ? null : String(effort)
  if (heard.turn?.isRunning) heard.turn = { ...heard.turn, tool: null }
}

/**
 * A dialog opened for a call, the main thread's or a subagent's. Heard as the
 * dialog is drawn, not at the call's permission check: that call may still
 * queue behind another's dialog, or be settled by auto mode with none.
 */
export async function dialogOpened($: $, waitingFor: Dialog, tool: string, input: unknown): Promise<void> {
  heard.dialog = { waitingFor, text: questionOf(tool, input) }
  await ask($)
}

export async function stateChanged($: $, e: EngineState): Promise<void> {
  heard.isBusy = e.status === 'busy'
  // A command counts as busy too: only the idle session says that no turn runs.
  if (e.status === 'idle' && !heard.turn?.isRunning) heard.turn = { isRunning: false, startedAt: null, tool: null }
  heard.waitingFor = e.status === 'waiting' ? (e.waitingFor ?? null) : null
  if (e.status !== 'waiting') heard.dialog = null
  await ask($)
}

/** The question asked now, dated from when it was first asked. One whose dialog no surface draws goes by the engine's words. */
async function ask($: $): Promise<void> {
  const now = await $.clock.now()
  const { waitingFor, dialog, question } = heard
  // A dialog the person opened, such as /config, asks nothing.
  if (waitingFor === null || waitingFor === 'dialog open') heard.question = null
  else {
    const text = dialog !== null && dialog.waitingFor === waitingFor ? dialog.text : waitingFor
    if (text !== question?.text) heard.question = { text, at: now }
  }
}

/** The terminal gained or lost the focus. */
export async function focusChanged($: $, value: unknown): Promise<void> {
  Object.assign(heard, focusAfter(heard, value, await $.clock.now()))
}

/**
 * Gaining the focus is dated; losing it keeps the date, or takes this one when
 * there is none: the terminal had it until now without having said so.
 */
export function focusAfter(held: Pick<Heard, 'focus' | 'focusedAt'>, value: unknown, now: number): Pick<Heard, 'focus' | 'focusedAt'> {
  const focus = terminalFocus(value)
  const isDated = focus !== held.focus && (focus === 'focused' || (focus === 'blurred' && held.focusedAt === null))
  return { focus, focusedAt: isDated ? now : held.focusedAt }
}

const terminalFocus = (value: unknown): TerminalFocus => (value === 'focused' || value === 'blurred' ? value : 'unknown')

/** Breaks the context down as /context does, from local estimates. */
export async function readCategories($: $): Promise<void> {
  const rows = (await $.session.usage({ breakdown: 'summary' })).context.breakdown?.categories
  if (rows) heard.categories = rows.map(({ id, name, tokens, kind }) => ({ ...(id === undefined ? {} : { id }), name, tokens, kind }))
}

/**
 * context-guard published its compactions, `last` the latest: what filled the
 * context before one no longer does. Once its size after is known, there is a
 * new breakdown to read, which would else wait for the turn to end.
 */
export async function compactionsChanged($: $, last: { tokensAfter: number | null } | undefined): Promise<void> {
  if (last?.tokensAfter === null) heard.categories = []
  else if (last) await readCategories($)
}

/** Whether the main thread is at work. A dialog hides it: the engine then says that it waits, whatever runs behind. */
export const isBusy = (): boolean => heard.isBusy || heard.turn?.isRunning !== false

export const endedAgents = (): ReadonlyMap<string, number> => heard.ended

/** The parts of the state the engine gives. */
export async function engineParts($: $) {
  const [now, figures, model, title, totals] = await Promise.all([
    $.clock.now(),
    $.session.usage(),
    $.session.model(),
    readTitle($).catch(() => null),
    $.state.get(TOTALS),
  ])
  const { effort, turn, idleAt, question, focus, focusedAt, categories } = heard
  return {
    title,
    model,
    effort,
    turn,
    idleAt,
    question,
    focus,
    focusedAt,
    workMs: totals.value?.workMs ?? 0,
    context: { percent: figures.context.percent ?? null, tokens: figures.context.tokens ?? null, window: figures.context.window, categories },
    usage: usageFrom(totals.value, figures),
    quotas: quotasFrom(figures, now),
  }
}

const usageFrom = (totals: OrcaCockpitTotals | undefined, figures: Figures): SessionState['usage'] => {
  const tokens = totals?.tokens ?? null
  const usd = figures.cost?.usd ?? null
  return tokens || usd !== null ? { tokens, usd } : null
}

/** The account's windows as last read, and when they were first read so. */
let limits = { text: '', at: 0 }

/**
 * The account's windows, dated by the answer that gave them: the last one also
 * set the prompt cache's expiry. Before the conversation's first, they come
 * from the engine's own check as it starts, dated as they are first read.
 */
function quotasFrom({ rateLimits, promptCache }: Figures, now: number): SessionState['quotas'] {
  if (rateLimits.length === 0) return null
  const text = JSON.stringify(rateLimits)
  if (text !== limits.text) limits = { text, at: now }
  return {
    at: promptCache?.expiresAt === undefined ? limits.at : promptCache.expiresAt - TTL_MS[promptCache.ttl],
    windows: rateLimits.map(w => {
      const resetsAt = Date.parse(w.resetsAt ?? '')
      return { name: w.kind, percent: w.percentUsed, resetsAt: Number.isNaN(resetsAt) ? null : resetsAt }
    }),
  }
}

/** What a permission dialog asks, in words. */
export function questionOf(tool: string, input: unknown): string {
  const { questions, command, file_path, url } = (input ?? {}) as Record<string, unknown>
  if (tool === 'AskUserQuestion' && Array.isArray(questions)) return questions.map(q => String(q?.question ?? '')).join('\n')
  if (tool === 'ExitPlanMode') return 'Approve the plan?'
  const what = [command, file_path, url].find(v => typeof v === 'string') as string | undefined
  if (what === undefined) return `Allow ${tool}?`
  return `Allow ${tool}: ${what.length > QUOTED ? `${what.slice(0, QUOTED)}…` : what}?`
}

/**
 * The conversation's title. No call gives it: it is read where the engine
 * registers its running sessions for `claude agents`, one file by process.
 * Until a title is written, that name is derived from the folder's.
 */
async function readTitle($: $): Promise<string | null> {
  const { CLAUDE_PID } = await $.process.hookEnv()
  const dir = (await $.env.get('CLAUDE_CONFIG_DIR')) || `${await homeOf($)}/.claude`
  const { name, nameSource, sessionId } = JSON.parse(String(await $.fs.read(`${dir}/sessions/${CLAUDE_PID}.json`)))
  return typeof name === 'string' && nameSource !== 'derived' && sessionId === (await $.session.id()) ? name : null
}


/** The home folder, as the worker and the engine find theirs: on Windows the profile's, whatever `HOME` a shell set. */
export async function homeOf($: $): Promise<string> {
  const isWindows = !$.plugin.root.startsWith('/')
  return (isWindows ? await $.env.get('USERPROFILE') : await $.env.get('HOME')) ?? ''
}
