// Needs you, at the top of the panel: what waits for the person, each with the
// action that settles it. HTML text only.

import type { SessionApproval } from '../api'
import { isOnItsWay, isPage } from '../approvals'
import { esc, plural } from '../format'
import { icon } from '../icons'
import type { IconName } from '../icons'
import { chevron, count, fold, spinner, tip } from '../ui'
import type { Need } from '../ui'

/** How many show before "more", and how many under requests for approval, which all show. */
const SHOWN = 2
const SHOWN_UNDER = 1

const COLOR: Record<Need['tone'], string> = { warn: 'var(--warni)', bad: 'var(--bad)' }

/** The approvals mod's own words. */
const REASON: Record<SessionApproval['reason'], string> = { decision: 'your decision', voice: 'in your name', exposure: 'makes information public', loss: 'cannot be undone', result: 'to see first' }

const SENT = { approve: 'Approval sent', correct: 'Correction sent', refuse: 'Refusal sent' }

/** A link's last two parts: a file's folder and name, a page's end. */
const lastParts = (where: string) => where.replace(/^\w+:\/\//, '').split(/[\\/]/).filter(Boolean).slice(-2).join('/')

/** What a request opens on: what a refusal means, what to read first, the answers. The links open in Orca: what they hold is never shown here. */
function answers(n: Need, { request: r, copies, isWriting, draft, sent, failed, unopened }: NonNullable<Need['approval']>) {
  const id = esc(n.id)
  const press = (answer: string, label: string, look = '') =>
    `<button class="b${look}" data-a="${answer}" data-v="${id}" data-f="${answer}-${id}" aria-label="${esc(`${label}: ${r.action}`)}">${label}</button>`
  const links = r.links.map((l, i) => {
    const where = l.kind === 'file' ? l.path : l.url
    const opens = isPage(l) ? 'Browser' : copies?.includes(i) ? 'Open a copy' : 'Open'
    return `<button class="row" data-a="link" data-v="${id}" data-link="${i}" data-f="link-${i}-${id}" aria-label="${esc(`${opens === 'Browser' ? 'Open' : opens} ${opens === 'Open a copy' ? 'of ' : ''}${where}`)}" ${tip(where)}>${icon(l.kind === 'file' ? 'file-text' : 'link', 14)}<span class="el">${esc(lastParts(where))}</span><span class="v mu">${opens}${icon('external-link', 13)}</span></button>`
  })
  const said = (title: string, text: string | null | undefined) => `<div class="sent">${spinner()}<span><b>${title}</b>${esc(text ?? '')}</span></div>`
  const isSent = isOnItsWay(sent ?? undefined, r.updatedAt)
  const isCorrecting = r.state === 'correcting'
  const status = isSent ? said(SENT[sent!.answer], sent!.text) : isCorrecting ? said('Correction sent, waiting for the update', sent?.text) : ''
  const bad = (title: string, why: string | null) => (why ? `<div class="sent bad" role="alert">${icon('circle-alert', 13, 2.2)}<span><b>${title}</b>${esc(why)}</span></div>` : '')
  const field = `<div class="rpl"><textarea data-correct="${id}" data-f="cr-${id}" rows="1" placeholder="What to change" aria-label="${esc(`What to change: ${r.action}`)}">${esc(draft)}</textarea><button class="ib" data-a="sendCorrection" data-v="${id}" data-f="cs-${id}" aria-label="Send the correction"${draft.trim() ? '' : ' disabled'}>${icon('arrow-right', 15)}</button></div>`
  const buttons = `<div class="rqa">${isCorrecting ? '' : press('approve', 'Approve', ' pri')}${press('correct', isCorrecting ? 'Correct again' : 'Correct')}${press('refuse', 'Refuse', ' q')}</div>`
  return `<p class="mu">If you refuse: ${esc(r.ifRefused)}</p>${links.length ? `<div class="rql">${links.join('')}</div>` : ''}${bad('Not opened', unopened)}${status}${bad('Not sent', failed)}${isSent ? '' : isWriting || draft ? field : buttons}`
}

function request(n: Need, a: NonNullable<Need['approval']>) {
  const { request: r, sent } = a
  const mark = isOnItsWay(sent ?? undefined, r.updatedAt) || r.state === 'correcting' ? spinner() : icon('user', 15)
  const head = `${mark}<span><b>${esc(r.action)}</b><small>${esc(r.target)}</small><small><em>${REASON[r.reason]}</em> · ${esc(n.detail)}</small></span>${chevron}`
  return fold(a.isOpen, `rq-${n.id}`, head, `<div class="det rqd">${answers(n, a)}</div>`, 'tp rq')
}

const row = (n: Need) =>
  n.approval
    ? request(n, n.approval)
    : `<div class="nr" data-f="need-${esc(n.id)}" style="--c:${COLOR[n.tone]}">${icon(n.icon as IconName, 15)}<span><b>${esc(n.title)}</b><small>${esc(n.detail)}</small></span>` +
  `<button class="b" data-a="need" data-v="${esc(n.id)}" data-f="n-${esc(n.id)}" aria-label="${esc(`${n.button}: ${n.title}`)}">${esc(n.button)}</button></div>`

export const needsYou = (needs: readonly Need[], isOpen: boolean) => {
  if (!needs.length) return ''
  const asked = needs.filter(n => n.approval)
  const others = needs.filter(n => !n.approval)
  const shown = asked.length ? SHOWN_UNDER : SHOWN
  const more = others.slice(shown)
  const rest = more.length ? `<div class="rev">${fold(isOpen, 'needs', `${isOpen ? 'Show less' : `${more.length} more`}${chevron}`, `<div>${more.map(row).join('')}</div>`, 'fin')}</div>` : ''
  return `<section class="need" aria-label="${plural(needs.length, 'thing needs', 'things need')} you"><h2>Needs you${count(needs.length)}</h2>${[...asked, ...others.slice(0, shown)].map(row).join('')}${rest}</section>`
}
