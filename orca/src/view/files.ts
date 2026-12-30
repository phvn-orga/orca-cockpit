// A file's line, and a list of them, as source control draws them. HTML text only.

import type { FileChange } from '../api'
import { esc } from '../format'
import { icon } from '../icons'
import { fold, tip } from '../ui'
import type { IsOpen } from '../ui'

/** The letter and color of each change, as VS Code marks them. */
export const LETTER: Record<FileChange, [letter: string, color: string]> = {
  added: ['A', 'var(--good)'], modified: ['M', 'var(--warn)'], deleted: ['D', 'var(--bad)'], renamed: ['R', ''], untracked: ['U', 'var(--good)'], written: ['', ''],
}
/** The files a list shows before "N more". */
const MANY = 10

/** A file's line: its name, then its folder. `press` is the attributes of its button, empty when it opens nothing. */
export function fileRow(path: string, press: string, hint: string, label: string, color = '', end = '', cls = '') {
  // A path ending with `/` is a folder.
  const isFolder = path.endsWith('/')
  const cut = isFolder ? path.slice(0, -1) : path
  const slash = Math.max(cut.lastIndexOf('/'), cut.lastIndexOf('\\'))
  const inner = `${icon(isFolder ? 'folder' : 'file-text', 13)}<span class="fn"${color ? ` style="color:${color}"` : ''}>${esc(path.slice(slash + 1))}</span><span class="el mu">${esc(path.slice(0, Math.max(slash, 0)))}</span>${end}`
  return press ? `<button class="fl${cls}" ${press} aria-label="${esc(label)}" ${tip(hint)}>${inner}</button>` : `<div class="fl${cls}" ${tip(hint)}>${inner}</div>`
}

/** The first rows, the others behind "N more", and how many are not named. */
export function listed(rows: string[], key: string, isOpen: IsOpen, unnamed = 0) {
  const rest = rows.length > MANY + 2 ? rows.slice(MANY) : []
  const more = rest.length ? fold(isOpen(key), key, isOpen(key) ? 'Show fewer' : `${rest.length} more`, `<div>${rest.join('')}</div>`, 'fl mu') : ''
  return (rest.length ? rows.slice(0, MANY) : rows).join('') + more + (unnamed > 0 ? `<div class="fl mu">${unnamed} more not listed</div>` : '')
}
