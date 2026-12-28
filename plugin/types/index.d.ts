// What the companion keeps in its own state. Only it reads and writes it: the
// panel gets everything through `SessionState` (hooks/api.ts).

/** What the conversation's finished turns came to, kept with its transcript. */
export type OrcaCockpitTotals = {
  /** Claude's working time over the main thread's turns (ms). */
  workMs: number
  /** The tokens of every loop's requests; null when turns ran before the companion counted them. */
  tokens: { input: number; output: number; cacheWrite: number; cacheRead: number } | null
}

/** A background task of the main thread that still runs, as far as the companion heard. */
export type OrcaCockpitTask = {
  id: string
  /** What the call said it does, else its command. */
  name: string
  /** When it stops by itself (ms); null when it does not say. */
  endsAt: number | null
}

declare module 'claude-code' {
  interface PluginState {
    'orca-cockpit': {
      totals: OrcaCockpitTotals
      tasks: OrcaCockpitTask[]
    }
  }
}
