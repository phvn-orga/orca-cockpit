// Opening a file the panel names: which file of the session's state it is, the
// Orca workspace it opens in, and the copy shown of one Orca cannot open: a
// Markdown file's in the session's workspace, for Orca's editor, any other's as text.

import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { access, constants, mkdir, open, readFile, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, join, posix, win32 } from 'node:path'
import { pathToFileURL } from 'node:url'

import type { SessionState } from './api'
import { wholePath } from './paths'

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
    path: wholePath(place, file.path),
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

/** Whether `folder` holds the file at `path`. */
export const isIn = (path: string, folder: string): boolean => spelled(path).startsWith(`${spelled(folder)}/`)

/**
 * The workspace a file opens in: the session's own folder when it holds it,
 * else the deepest of its host that does, as git tracks a nested worktree's
 * files there alone; null for none.
 */
export function workspaceOf(path: string, workspaces: readonly Workspace[], own: string): string | null {
  const holds = (w: Workspace) => !!w.path && isIn(path, w.path)
  const mine = workspaces.find(w => w.id === own)
  const isHeld = !!mine && holds(mine)
  if (isHeld && mine.kind === 'folder') return own
  // Orca names no host for some folders of this machine.
  const host = (w: Workspace | undefined) => w?.hostId ?? 'local'
  const holding = workspaces.filter(w => host(w) === host(mine) && holds(w) && (!isHeld || w === mine || w.kind === 'worktree'))
  return holding.sort((a, b) => spelled(b.path).length - spelled(a.path).length)[0]?.id ?? null
}

const reals = new Map<string, string>()
/** A path without its symbolic links, as it is when there is nothing there: Orca and a session may name one folder each its own way. */
export function realOf(path: string): string {
  const known = reals.get(path)
  if (known) return known
  try {
    const real = realpathSync.native(path)
    reals.set(path, real)
    return real
  } catch {
    return path
  }
}

/** Whether a file is there to read: Orca's browser opens a tab on a missing one without failing. */
export const isReadable = (path: string): Promise<boolean> => access(path, constants.R_OK).then(() => true, () => false)

/** Whether Orca's browser shows a file as it is on every system. It downloads many others, or goes by what the system says of them. */
export const isShown = (path: string): boolean => /\.(html?|md|txt|json|xml|css|js|pdf|png|jpe?g|gif|webp|svg)$/i.test(path)

/**
 * Where the copy of a file goes in a workspace: under the original's whole
 * path, which tells the agent that gets a note on the copy, and the approvals
 * mod, what it is a copy of. A drive loses its colon: `C:\a.md` is `C/a.md`.
 */
export const copyPath = (path: string, folder: string): string => {
  const whole = path.startsWith('/') ? posix.normalize(path) : win32.normalize(path).replace(/^([a-z]):/i, '$1').replaceAll('\\', '/')
  return join(folder, '.drafts', 'copy-of', ...whole.split('/').filter(Boolean))
}

const hashOf = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')
const contentOf = (path: string) => readFile(path).catch(() => null)
/** Writes a file that is not there yet, for the person alone; false when it is. */
const writeNew = (path: string, data: string) =>
  writeFile(path, data, { flag: 'wx', mode: 0o600 }).then(() => true, e => {
    if (e.code === 'EEXIST') return false
    throw e
  })

/** Moves a file beside itself, under the first name free: `a.edited.md`, `a.edited-2.md`. */
async function setAside(path: string) {
  const [, stem, extension] = /^(.*)(\.[^.]+)$/s.exec(path)!
  for (let n = 1; ; n++) {
    const aside = `${stem}.edited${n > 1 ? `-${n}` : ''}${extension}`
    if (await writeNew(aside, '')) return rename(path, aside)
  }
}

/**
 * Copies a Markdown file into the workspace at `folder`, whose files alone
 * Orca's editor opens, and gives the copy's path. The copy follows the
 * original; one the person changed stays as it is while the original does,
 * then is set aside. `records` holds what was last copied to each. Two calls
 * for one copy follow each other.
 */
export function copyInto(path: string, folder: string, records: string): Promise<string> {
  const copy = copyPath(path, folder)
  const made = (making.get(copy) ?? Promise.resolve()).catch(() => {}).then(() => makeCopy(path, copy, folder, records))
  making.set(copy, made)
  const forget = () => void (making.get(copy) === made && making.delete(copy))
  made.then(forget, forget)
  return made
}
const making = new Map<string, Promise<unknown>>()

async function makeCopy(path: string, copy: string, folder: string, records: string): Promise<string> {
  const original = await readFile(path)
  const drafts = join(folder, '.drafts')
  // Not recursive: a workspace that is gone is not made again.
  const isNew = await mkdir(drafts).then(() => true, e => {
    if (e.code === 'EEXIST') return false
    throw e
  })
  const copies = join(drafts, 'copy-of')
  await mkdir(copies, { recursive: true, mode: 0o700 })
  // Out of git. A `.drafts` that was there may be the project's own: only the copies are ignored then.
  await Promise.all([copies, ...(isNew ? [drafts] : [])].map(dir => writeNew(join(dir, '.gitignore'), '*\n')))
  const record = join(records, hashOf(copy).slice(0, 24))
  const [current, last] = await Promise.all([contentOf(copy), contentOf(record)])
  const isChanged = current !== null && !current.equals(original) && hashOf(current) !== last?.toString()
  if (isChanged && hashOf(original) === last?.toString()) return copy
  if (isChanged) await setAside(copy)
  if (!current?.equals(original)) {
    // The original may be private: so is its copy.
    await mkdir(dirname(copy), { recursive: true, mode: 0o700 })
    await writeFile(copy, original, { mode: 0o600 })
  }
  await mkdir(records, { recursive: true, mode: 0o700 })
  await writeFile(record, hashOf(original), { mode: 0o600 })
  return copy
}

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
  return { url: await textPage(path, basename(path), text, dir) }
}

/** Writes a text for Orca's browser, in `dir`, and gives its address. `key` tells it from others of the same name. */
export async function textPage(key: string, name: string, text: Buffer | string, dir: string): Promise<string> {
  const folder = join(dir, hashOf(key).slice(0, 12))
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const page = join(folder, `${name}.txt`)
  // The mark at the start has the browser read it as UTF-8.
  await writeFile(page, Buffer.concat([Buffer.from('\ufeff'), Buffer.from(text)]), { mode: 0o600 })
  return pathToFileURL(page).href
}
