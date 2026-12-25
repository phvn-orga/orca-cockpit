// What the companion keeps in its own state. Only it reads and writes it: the
// panel gets everything through `SessionState` (hooks/api.ts).

/** What the conversation's finished turns came to, kept with its transcript. */
export type OrcaCockpitTotals = {
  /** Claude's working time over the main thread's turns (ms). */
  workMs: number
  /** The tokens of every loop's requests; null when turns ran before the companion counted them. */
  tokens: { input: number; output: number; cacheWrite: number; cacheRead: number } | null
}

declare module 'claude-code' {
  interface PluginState {
    'orca-cockpit': {
      totals: OrcaCockpitTotals
    }
  }
}
