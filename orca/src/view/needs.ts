// Needs you, at the top of the panel: what waits for the person, each with the
// action that settles it. HTML text only.

import { esc, plural } from '../format'
import { icon } from '../icons'
import type { IconName } from '../icons'
import { chevron, count, fold } from '../ui'
import type { Need } from '../ui'

/** How many show before "more". */
const SHOWN = 2

const COLOR: Record<Need['tone'], string> = { warn: 'var(--warni)', bad: 'var(--bad)' }

const row = (n: Need) =>
  `<div class="nr" data-f="need-${esc(n.id)}" style="--c:${COLOR[n.tone]}">${icon(n.icon as IconName, 15)}<span><b>${esc(n.title)}</b><small>${esc(n.detail)}</small></span>` +
  `<button class="b" data-a="need" data-v="${esc(n.id)}" data-f="n-${esc(n.id)}" aria-label="${esc(`${n.button}: ${n.title}`)}">${esc(n.button)}</button></div>`

export const needsYou = (needs: readonly Need[], isOpen: boolean) => {
  if (!needs.length) return ''
  const more = needs.slice(SHOWN)
  const rest = more.length ? `<div class="rev">${fold(isOpen, 'needs', `${isOpen ? 'Show less' : `${more.length} more`}${chevron}`, `<div>${more.map(row).join('')}</div>`, 'fin')}</div>` : ''
  return `<section class="need" aria-label="${plural(needs.length, 'thing needs', 'things need')} you"><h2>Needs you${count(needs.length)}</h2>${needs.slice(0, SHOWN).map(row).join('')}${rest}</section>`
}
