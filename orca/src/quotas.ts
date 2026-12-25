// The Claude account's usage windows: the newest reading any session posted,
// and each window's recent history, which the plugin's storage keeps.

import type { SessionState } from './api'
import type { Live, Sample } from './model'

/** How long a window's readings are kept. */
export const KEEP_MS = 6 * 3600_000
/** The closest two samples are kept: a session posts its usage at each answer. */
export const STEP_MS = 60_000

export type Quotas = Pick<Live, 'quotas' | 'quotaHistory'>
export const NO_QUOTAS: Quotas = { quotas: null, quotaHistory: {} }

/** `history` with `percent` read at `at` appended, kept to `KEEP_MS`. The last sample moves on, rather than one being added, while it is too close to the one before or the value stays the same. */
export const addSample = (history: readonly Sample[], at: number, percent: number): Sample[] => {
  const kept = history.filter(s => s.at >= at - KEEP_MS)
  const [before, last] = kept.slice(-2)
  if (before && last && (last.at - before.at < STEP_MS || (before.percent === percent && last.percent === percent))) kept.pop()
  return [...kept, { at, percent }]
}

/** `now` with a session's reading, or `now` itself when that reading is not newer. */
export const withQuotas = (now: Quotas, posted: SessionState['quotas']): Quotas => {
  if (!posted || posted.at <= (now.quotas?.at ?? 0)) return now
  const quotaHistory = { ...now.quotaHistory }
  for (const w of posted.windows) quotaHistory[w.name] = addSample(quotaHistory[w.name] ?? [], posted.at, w.percent)
  return { quotas: posted, quotaHistory }
}

/** The history the storage holds, without what is not one. */
export const historyFrom = (stored: unknown): Record<string, Sample[]> => {
  if (typeof stored !== 'object' || stored === null) return {}
  const isSample = (s: any): s is Sample => typeof s?.at === 'number' && typeof s?.percent === 'number'
  return Object.fromEntries(Object.entries(stored).flatMap(([name, list]) => (Array.isArray(list) ? [[name, list.filter(isSample)]] : [])))
}
