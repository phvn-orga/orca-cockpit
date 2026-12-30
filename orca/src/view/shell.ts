// The panel's frame: Needs you, the tabs, the tab shown, the quotas pinned under
// it. HTML text only.

import { capital, esc } from '../format'
import type { Live } from '../model'
import { count, dot, tip } from '../ui'
import type { TabId } from '../ui'
import { needsPerson } from './session'

export const FRAME =
  '<div class="panel" id="panel"><div class="scroll" id="scroll"><div id="need"></div><div id="tabs"></div><section class="sec" id="tab" role="tabpanel"><div class="in" id="body"></div></section></div><div class="ft" id="foot"></div></div>'

const TABS: [id: TabId, name: string][] = [['session', 'Session'], ['tasks', 'Tasks'], ['machine', 'Machine'], ['reads', 'Reads']]
export const isTab = (v: unknown): v is TabId => TABS.some(([id]) => id === v)

/** The tab next to `tab` in the direction of an arrow key, around the ends. */
export const nextTab = (tab: TabId, by: 1 | -1): TabId => TABS[(TABS.findIndex(([id]) => id === tab) + by + TABS.length) % TABS.length]![0]

/** What a tab carries beside its name, and what it means in words; null for nothing. */
export type Mark = { html: string; says: string } | null

/** Whether something waits for the person in a session, in any workspace. */
export const sessionMark = (live: Live): Mark =>
  !live.sessions.length ? null : live.attention.length || live.sessions.some(s => needsPerson(s.agentState)) ? { html: dot('var(--warni)'), says: 'an agent needs you' } : { html: dot('var(--good)'), says: 'no agent needs you' }

/** A number on a tab; nothing for null. */
export const badge = (n: number | null, what: string): Mark => (n === null ? null : { html: count(n), says: `${n} ${what}` })

export const tabBar = (shown: TabId, marks: Record<TabId, Mark>) =>
  `<div class="ptabs" role="tablist" aria-label="Views">${TABS.map(([id, name]) => {
    const mark = marks[id]
    const words = mark ? ` aria-label="${esc(`${name}, ${mark.says}`)}" ${tip(capital(mark.says))}` : ''
    return `<button role="tab" id="tab-${id}" data-a="tab" data-v="${id}" data-f="tab-${id}" aria-selected="${shown === id}" aria-controls="tab" tabindex="${shown === id ? 0 : -1}"${words}>${name}${mark?.html ?? ''}</button>`
  }).join('')}</div>`
