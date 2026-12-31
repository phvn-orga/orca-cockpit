// What the other mods publish, as the panel's contract names it. Pure. Their
// types are their own contracts, which the engine lays beside this mod's.

import type { AgentInfo, ConfigRow, PluginState, ShapedValue } from 'claude-code'

import type { SessionAgent, SessionApproval, SessionAutoModel, SessionCache, SessionCoach, SessionCompaction, SessionTopic } from './api'

type Topics = PluginState['topics']['register']
type Requests = PluginState['approvals']['requests']
type Picker = ShapedValue<PluginState['auto-model']['picker']>
type KeepWarm = PluginState['cache-keeper']['keepWarm']
type Compactions = PluginState['context-guard']['compactions']
type Gate = ShapedValue<PluginState['coach']['gate']>

/** The context past which auto-model keeps the running model: its own constant, which it does not publish. */
const SWITCH_CONTEXT_LIMIT = 40_000

export const RUNNING: readonly AgentInfo['status'][] = ['pending', 'running', 'waiting']

export const topicsFrom = (register: Topics | undefined): SessionTopic[] =>
  (register ?? []).map(t => ({
    label: t.label,
    state: t.state,
    history: t.history,
    next: t.next,
    asks: t.asks ?? [],
    model: t.model,
    effort: t.effort,
    waitingOn: t.waitingOn ?? null,
    wait: t.wait ?? null,
    ...(t.replies?.length ? { replies: t.replies } : {}),
    // Its presence says that the mod takes an answer to one question.
    ...(t.answers ? { answers: t.answers } : {}),
    updatedAt: t.updatedAt,
  }))

/** The requests that still wait, oldest first; the answered ones are history. */
export const approvalsFrom = (requests: Requests | undefined): SessionApproval[] =>
  (requests ?? []).flatMap(({ id, action, target, reason, ifRefused, links, state, updatedAt }) =>
    state === 'pending' || state === 'correcting' ? [{ id, action, target, reason, ifRefused, links, state, updatedAt }] : [],
  )

/**
 * The subagents auto-model saw start, then the running ones it did not, which
 * take their parent's model. `ended` holds when each was heard to end: one that
 * no longer runs and was not heard (the plugin was reloaded, the conversation
 * resumed) ended at its last request, or when it started for want of better.
 */
export function agentsFrom(picked: Picker['agents'], listed: readonly AgentInfo[], ended: ReadonlyMap<string, number>): SessionAgent[] {
  const known = new Set(picked.map(a => a.id))
  const others = listed.filter(a => !known.has(a.id) && RUNNING.includes(a.status))
  const agents: Omit<SessionAgent, 'endedAt' | 'tokens'>[] = [
    ...picked,
    ...others.map(a => ({
      id: a.id,
      description: a.description,
      subagentType: a.type,
      model: a.model ?? null,
      effort: a.effort === undefined ? null : String(a.effort),
      source: 'parent' as const,
      reason: '',
      at: a.startTime,
    })),
  ]
  return agents
    .sort((a, b) => a.at - b.at)
    .map(({ id, description, subagentType, model, effort, source, reason, at }) => {
      const now = listed.find(a => a.id === id)
      const isRunning = now !== undefined && RUNNING.includes(now.status)
      return {
        id,
        description,
        subagentType,
        model,
        effort,
        source,
        reason,
        at,
        endedAt: isRunning ? null : (ended.get(id) ?? now?.lastRequest?.at ?? at),
        tokens: now !== undefined && now.tokenCount > 0 ? now.tokenCount : null,
      }
    })
}

export function autoModelFrom(p: Picker, listed: readonly AgentInfo[], ended: ReadonlyMap<string, number>): SessionAutoModel {
  // What runs now says it is held; the last decision says for what, and why.
  const last = p.applied?.isHeld ? p.history.at(-1) : undefined
  return {
    pin: p.pin,
    isPicking: p.isPicking,
    pick: p.pick && { model: p.pick.model, effort: p.pick.effort, reason: p.pick.modelReason, size: p.pick.size, effortReason: p.pick.effortReason },
    applied: p.applied && { model: p.applied.model, effort: p.applied.effort, source: p.applied.source },
    held:
      last === undefined || last.heldReason === null
        ? null
        : { wanted: last.wanted, reason: last.heldReason, tokens: last.tokens ?? 0, limit: SWITCH_CONTEXT_LIMIT },
    history: p.history.map(({ tokens: _, ...decision }) => decision),
    agents: agentsFrom(p.agents, listed, ended),
    spent: p.spent,
  }
}

export const cacheFrom = (k: KeepWarm): SessionCache => ({
  isKeptWarm: k.isOn,
  limitMs: k.limitMs,
  stopsAt: k.stopsAt,
  expiresAt: k.cache?.expiresAt ?? null,
  ttl: k.cache?.ttl ?? null,
})

/** What the compactions of a conversation may weigh together, in characters of JSON: half of what the panel can be posted. */
export const COMPACTIONS_MAX = 120_000

/** The compactions context-guard publishes for the conversation, oldest first as it has them: the latest ones when their notes weigh too much. */
export function compactionsFrom(compactions: Compactions | undefined): SessionCompaction[] {
  const all = (compactions ?? []).map(({ at, by, mod, tokensBefore, tokensAfter, modelBefore, modelAfter, asked, note, next, files }) => ({
    at,
    by,
    mod: mod ?? null,
    tokensBefore,
    tokensAfter,
    modelBefore,
    modelAfter,
    asked,
    note,
    next,
    files,
  }))
  let weight = 0
  const tooOld = all.findLastIndex((c, i) => (weight += JSON.stringify(c).length) > COMPACTIONS_MAX && i < all.length - 1)
  return all.slice(tooOld + 1)
}

/** The coach, from its gate (absent before its first reading) and its rows of `/config`; null without them, the coach not being there. */
export function coachFrom(gate: Gate | undefined, rows: readonly ConfigRow[]): SessionCoach | null {
  const setting = (key: string) => rows.find(r => r.key === `coach.${key}`)?.value
  const [block, except] = [setting('block'), setting('except')]
  if (typeof block !== 'string' || typeof except !== 'string') return null
  return {
    blocking: (gate?.blocking ?? []).map(b => ({ id: b.task.id, title: b.task.title, since: b.since, rule: b.rule })),
    readAt: gate?.readAt ?? null,
    pausedUntil: gate?.pausedUntil ?? null,
    isFree: gate?.isFree ?? false,
    block,
    except,
  }
}
