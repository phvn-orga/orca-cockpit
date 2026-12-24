// What the person asked of a session and its state does not show yet. Most of
// it runs as a command, which waits for the turn to end: minutes, at times.
// Pure, so the tests cover it.

import type { Action, SessionState } from './api'
import type { SessionView } from './model'
import { isPaused } from './today'
import { warmOf } from './view/session'

/** `pin` is a model, empty for auto; `warm` how long, or `off`; `pause` is `on` or `off`. */
export type AskedKey = 'pin' | 'warm' | 'pause'
/** `refusedAt` is the refusal the session showed when it was asked: only another one is about this. */
type Ask = { value: string; refusedAt: number | null }
export type Asked = { readonly [K in AskedKey]?: Ask }

const ACTIONS: Record<AskedKey, readonly Action['type'][]> = { pin: ['pin', 'auto'], warm: ['keepWarm'], pause: ['coachPause'] }

/** What the state shows of each, null when it says nothing of it. */
const shown = (key: AskedKey, s: SessionState, now: number): string | null => {
  if (key === 'pin') return s.autoModel && (s.autoModel.pin ?? '')
  if (key === 'warm') return s.cache && warmOf(s.cache)
  return s.coach && (isPaused(s.coach, now) ? 'on' : s.coach.isFree ? null : 'off')
}

export const withAsk = (asked: Asked, key: AskedKey, value: string, state: SessionState | null): Asked => ({ ...asked, [key]: { value, refusedAt: state?.refusal?.at ?? null } })

/** What is still awaited: neither shown by the session, nor refused since, nor lost with its end. */
export const stillAsked = (asked: Asked, { state, isEnded }: Pick<SessionView, 'state' | 'isEnded'>, now: number): Asked => {
  if (isEnded) return {}
  if (!state) return asked
  const isOver = (key: AskedKey, { value, refusedAt }: Ask) =>
    shown(key, state, now) === value || (state.refusal !== null && state.refusal.at !== refusedAt && ACTIONS[key].includes(state.refusal.action))
  return Object.fromEntries(Object.entries(asked).filter(([key, ask]) => !isOver(key as AskedKey, ask)))
}
