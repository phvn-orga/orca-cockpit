// Which terminals are in front in the focused workspace. Orca pushes nothing
// when the person goes from one tab to another, and its plugin API does not
// say which one is in front: only its CLI does, so it is asked again and
// again, for as long as something depends on the answer.

import type { Ran, runCli } from '../run'
import { after } from './github'

/** One reading costs about 50 ms of a processor, nearly all of it to start the CLI. */
export const FRONT_MS = 1_000
/** Orca's window gathers its changes for 64 ms before the CLI can tell them. */
export const SOON_MS = 150
const RETRY_MS = 30_000
const TIMEOUT_MS = 2_000

type Tab = { tabId: string; activeLeafId: string; panes: Panes }
type Panes = { type: 'terminal'; handle: string; leafId: string } | { type: 'pane-split'; first: Panes; second: Panes }
type Groups = { type: 'group'; activeTabId: string | null; tabs: Tab[] } | { type: 'split'; first: Groups; second: Groups }

const handleOf = (panes: Panes, leafId: string): string | null =>
  panes.type === 'terminal' ? (panes.leafId === leafId ? panes.handle : null) : (handleOf(panes.first, leafId) ?? handleOf(panes.second, leafId))

const frontsIn = (node: Groups): string[] => {
  if (node.type === 'split') return [...frontsIn(node.first), ...frontsIn(node.second)]
  const tab = node.tabs.find(t => t.tabId === node.activeTabId)
  const handle = tab && handleOf(tab.panes, tab.activeLeafId)
  return handle ? [handle] : []
}

/**
 * The terminal in front of each group of tabs, by the id `agents.list` gives
 * it, from `orca-ide terminal list --include-visual-layouts --json`.
 * Undefined when Orca did not say. A group with a file or a page in front
 * names its first terminal: Orca does not tell the two apart.
 */
export const frontOf = ({ stdout }: Pick<Ran, 'stdout'>): string[] | undefined => {
  try {
    const { ok, result } = JSON.parse(stdout) as { ok: boolean; result: { visualLayouts?: { root: Groups }[] } }
    return ok ? (result.visualLayouts ?? []).flatMap(l => frontsIn(l.root)) : undefined
  } catch {
    return undefined
  }
}

/** Follows the terminals in front of a workspace: `on` gets each reading. */
export function createFront(run: typeof runCli, cli: () => string, on: (workspaceId: string, front: string[]) => void) {
  let workspace: string | null = null
  /** Changes with each reading, so that an older one still under way is left out. */
  let turn = {}
  let cancel = () => {}
  const begin = () => {
    cancel()
    return (turn = {})
  }

  const read = async (id: string) => {
    const mine = begin()
    const front = frontOf(await run(cli(), ['terminal', 'list', '--worktree', id, '--include-visual-layouts', '--json'], { timeoutMs: TIMEOUT_MS }))
    if (mine !== turn) return
    if (front) on(id, front)
    // `on` may have ended the following, or begun another.
    if (mine === turn && workspace === id) cancel = after(front ? FRONT_MS : RETRY_MS, () => void read(id))
  }

  return {
    /** Null follows nothing. */
    follow(workspaceId: string | null) {
      if (workspaceId === workspace) return
      workspace = workspaceId
      begin()
      if (workspaceId !== null) void read(workspaceId)
    },
    /** Something tells that the person moves: the next reading comes as soon as Orca knows where to. */
    soon() {
      const id = workspace
      if (id === null) return
      begin()
      cancel = after(SOON_MS, () => void read(id))
    },
    /** Reads once, followed or not. */
    read,
    stop() {
      workspace = null
      begin()
    },
  }
}
