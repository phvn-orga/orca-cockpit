// The state a session posts, built whole at each post from its owners: the
// engine (session.ts), the other mods (mods.ts), git (places.ts) and the
// reports (reads.ts).

import type { AgentInfo, EngineInterface } from 'claude-code'

import type { SessionRefusal, SessionState } from './api'
import { runningTasks } from './background'
import { RUNNING, approvalsFrom, autoModelFrom, cacheFrom, coachFrom, compactionsFrom, topicsFrom } from './mods'
import { placesFrom, temporaryFrom } from './places'
import { lastReads } from './reads'
import { endedAgents, engineParts, isBusy } from './session'

type $ = EngineInterface

/** A part whose mod is not there, or whose value does not read, is left out: the others still go. */
const orElse = <T, N>(part: Promise<T>, none: N): Promise<T | N> => part.catch(() => none)

/** `onChange` runs when a part read beside the post, git's, has changed since. */
export async function gather($: $, workspace: string, refusal: SessionRefusal | null, onChange: () => void): Promise<SessionState> {
  const listed = orElse($.agent.list(), [] as AgentInfo[])
  const [at, engine, topics, autoModel, cache, { places, temporary }, coach, approvals, compactions, tasks, agents] = await Promise.all([
    $.clock.now(),
    engineParts($),
    orElse($.state.get({ plugin: 'topics', key: 'register' }).then(r => topicsFrom(r.value)), []),
    orElse(
      Promise.all([$.state.get({ plugin: 'auto-model', key: 'picker' }), listed]).then(([r, agents]) =>
        r.value ? autoModelFrom(r.value.value, agents, endedAgents()) : null,
      ),
      null,
    ),
    orElse($.state.get({ plugin: 'cache-keeper', key: 'keepWarm' }).then(r => (r.value ? cacheFrom(r.value) : null)), null),
    orElse(
      $.state.get({ plugin: 'session-trail', key: 'trail' }).then(r => {
        const entries = r.value?.entries ?? []
        return { places: placesFrom($, entries, onChange), temporary: temporaryFrom(entries) }
      }),
      { places: [], temporary: { files: [], folders: [] } },
    ),
    orElse(Promise.all([$.state.get({ plugin: 'coach', key: 'gate' }), $.config.list()]).then(([r, rows]) => coachFrom(r.value?.value, rows)), null),
    orElse($.state.get({ plugin: 'approvals', key: 'requests' }).then(r => approvalsFrom(r.value)), []),
    orElse($.state.get({ plugin: 'context-guard', key: 'compactions' }).then(r => compactionsFrom(r.value)), []),
    orElse(runningTasks($), []),
    listed,
  ])
  return {
    workspace,
    at,
    ...engine,
    background: isBusy() || agents.some(a => RUNNING.includes(a.status)) ? [] : tasks,
    // What auto-model puts on the requests, the session's own where it puts nothing.
    model: autoModel?.applied?.model ?? engine.model,
    effort: autoModel?.applied?.effort ?? engine.effort,
    autoModel,
    cache,
    topics,
    approvals,
    compactions,
    places,
    temporary,
    coach,
    reads: lastReads(),
    refusal,
  }
}
