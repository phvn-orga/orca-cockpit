// Opening a file the panel names: which file of the session's state it is, the
// Orca workspace it opens in, and the text copy shown of one Orca cannot open.

import { createHash } from 'node:crypto'
import { access, constants, mkdir, open, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'

import type { SessionState } from './api'

/** A file as the panel names it: by its place in the state, null for one the state has by its whole path (temporary, or written before a compaction). */
export type FileRef = { place: string | null; path: string; isStaged: boolean }

export type FoundFile = {
  path: string
  isTemporary: boolean
  /** In a git worktree, with changes git tells: what Orca draws a diff of. */
  hasDiff: boolean
  isStaged: boolean
  isDeleted: boolean
}

/** The file of `state` that `ref` names, or null: the panel never sends a path of its own. */
export function fileOf(state: SessionState, { place, path, isStaged }: FileRef): FoundFile | null {
  if (place === null) {
    const isTemporary = state.temporary?.files.includes(path) ?? false
    const isKnown = isTemporary || state.compactions?.some(c => c.files.includes(path))
    return isKnown ? { path, isTemporary, hasDiff: false, isStaged: false, isDeleted: false } : null
  }
  const file = state.places.find(p => p.path === place)?.files?.find(f => f.path === path && f.isStaged === isStaged)
  // A folder git does not look into has nothing to open.
  if (!file || file.path.endsWith('/')) return null
  return {
    path: `${place.replace(/[/\\]+$/, '')}/${file.path}`,
    isTemporary: false,
    hasDiff: file.change !== 'written' && file.change !== 'untracked',
    isStaged: file.isStaged,
    isDeleted: file.change === 'deleted',
  }
}

export type Workspace = { id: string; kind?: string; path: string; hostId?: string | null }

/** Windows paths, told by their drive, compare without case and with either slash. */
const spelled = (path: string) => {
  const slashed = path.replace(/\\/g, '/').replace(/\/+$/, '')
  return /^[a-z]:/i.test(slashed) ? slashed.toLowerCase() : slashed
}

/**
 * The workspace a file opens in: the session's own folder when it holds it,
 * else the deepest of its host that does, as git tracks a nested worktree's
 * files there alone; null for none.
 */
export function workspaceOf(path: string, workspaces: readonly Workspace[], own: string): string | null {
  const file = spelled(path)
  const holds = (w: Workspace) => !!w.path && file.startsWith(`${spelled(w.path)}/`)
  const mine = workspaces.find(w => w.id === own)
  const isHeld = !!mine && holds(mine)
  if (isHeld && mine.kind === 'folder') return own
  // Orca names no host for some folders of this machine.
  const host = (w: Workspace | undefined) => w?.hostId ?? 'local'
  const holding = workspaces.filter(w => host(w) === host(mine) && holds(w) && (!isHeld || w === mine || w.kind === 'worktree'))
  return holding.sort((a, b) => spelled(b.path).length - spelled(a.path).length)[0]?.id ?? null
}

/** Whether a file is there to read: Orca's browser opens a tab on a missing one without failing. */
export const isReadable = (path: string): Promise<boolean> => access(path, constants.R_OK).then(() => true, () => false)

/** Whether Orca's browser shows a file as it is on every system. It downloads many others, or goes by what the system says of them. */
export const isShown = (path: string): boolean => /\.(html?|md|txt|json|xml|css|js|pdf|png|jpe?g|gif|webp|svg)$/i.test(path)

/** The most of a file shown as text. */
export const TEXT_MAX = 2 * 1024 * 1024

/**
 * A `.txt` copy of a file, in `dir`, and its address: Orca's browser downloads
 * many kinds of file rather than show them. `reason` in words when the file is
 * not one to show.
 */
export async function textCopy(path: string, dir: string): Promise<{ url: string } | { reason: string }> {
  let text: Buffer
  try {
    const source = await open(path)
    try {
      const { size } = await source.stat()
      if (size > TEXT_MAX) return { reason: 'Too large to show here' }
      text = await source.readFile()
    } finally {
      await source.close()
    }
  } catch {
    return { reason: 'This file cannot be read' }
  }
  if (text.includes(0)) return { reason: 'Not a text file' }
  const folder = join(dir, createHash('sha256').update(path).digest('hex').slice(0, 12))
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const copy = join(folder, `${basename(path)}.txt`)
  // The mark at the start has the browser read the copy as UTF-8.
  await writeFile(copy, Buffer.concat([Buffer.from('\ufeff'), text]), { mode: 0o600 })
  return { url: pathToFileURL(copy).href }
}
