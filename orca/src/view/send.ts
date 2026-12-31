// Where a task or a question can be sent: an agent open in the workspace, a new
// one there, or a new workspace of a project. HTML text only, so the tests
// cover it.

import { esc, spent } from '../format'
import { icon } from '../icons'
import type { IconName } from '../icons'
import type { AgentState, SendTargets } from '../model'
import type { SendTo } from '../protocol'
import { dot } from '../ui'

const STATE: Record<AgentState, [color: string, label: string]> = {
  working: ['var(--good)', 'Working'],
  blocked: ['var(--warn)', 'Needs you'],
  waiting: ['var(--warn)', 'Needs you'],
  done: ['var(--mut)', 'Idle'],
}

/** The one a destination names: an agent's title, a type of agent, a project. */
export const nameIn = (targets: SendTargets | null, to: SendTo): string => {
  if (to.kind === 'agent') return targets?.agents.find(a => a.terminalId === to.terminalId)?.title ?? 'the agent'
  if (to.kind === 'newAgent') return targets?.types.find(t => t.id === to.type)?.name ?? to.type
  return targets?.projects.find(p => p.id === to.projectId)?.name ?? 'the project'
}

/** The destination an option of the menu stands for; `type` as `sendMenu` has it. Null for an option that is none. */
export const destinationOf = (action: string, value: string, type: string | null): SendTo | null => {
  if (action === 'send-agent') return { kind: 'agent', terminalId: value }
  if (action === 'send-new') return { kind: 'newAgent', type: value }
  return action === 'send-workspace' && type ? { kind: 'newWorkspace', type, projectId: value } : null
}

type Option = { attributes: string; icon: IconName; name: string; detail?: string; mark?: string; isChosen?: boolean; isOff?: boolean }
const option = (o: Option) =>
  `<button class="op" ${o.attributes}${o.isChosen === undefined ? '' : ` aria-current="${o.isChosen}"`}${o.isOff ? ' disabled' : ''}>${o.mark ?? ''}${icon(o.icon, 14)}<span class="el">${esc(o.name)}${o.detail ? `<small>${o.detail}</small>` : ''}</span>${o.isChosen ? icon('check', 14, 2.2) : ''}</button>`

const AWAY = 'On another machine'

/**
 * `targets` is null until the worker answered; `type` is the agent a new
 * workspace starts with, null outside that step. With `choosing`, what is sent
 * is a question typed before: the menu comes back to it, marks the destination
 * it has, and leaves out of reach the machines the question is not about.
 */
export const sendMenu = (targets: SendTargets | null, type: string | null, now: number, choosing: { to: SendTo | null } | null = null) => {
  if (!targets) return '<div class="empty" style="padding:6px 8px">Reading the open agents.</div>'
  const { agents, types, projects } = targets
  const to = choosing?.to
  const choice = (isChosen: boolean, isHere: boolean) => (choosing ? { isChosen, isOff: !isHere } : {})
  if (type !== null)
    return (
      `<button class="op" data-a="workspace" data-v="">${icon('chevron-left', 14)}<span>New workspace</span></button><hr><h5>Agent</h5>` +
      types.map(t => option({ attributes: `data-a="workspace" data-v="${esc(t.id)}"`, icon: 'bot', name: t.name, isChosen: t.id === type })).join('') +
      `<hr><h5>Create in</h5><div class="ac" style="max-height:240px">${projects
        .map(p => option({ attributes: `data-a="send-workspace" data-v="${esc(p.id)}"`, icon: 'folder', name: p.name, ...(choosing && !p.isHere ? { detail: AWAY } : {}), ...choice(to?.kind === 'newWorkspace' && to.projectId === p.id, p.isHere) }))
        .join('')}</div>`
    )
  const isAway = choosing !== null && !targets.isHere
  const open = agents.map(a => {
    const [color, label] = STATE[a.state]
    const detail = isAway ? AWAY : `${label} · ${spent(now - a.stateStartedAt)}`
    return option({ attributes: `data-a="send-agent" data-v="${esc(a.terminalId)}"`, icon: 'bot', name: a.title, detail, mark: dot(color), ...choice(to?.kind === 'agent' && to.terminalId === a.terminalId, !isAway) })
  })
  const fresh = types.map(t => option({ attributes: `data-a="send-new" data-v="${esc(t.id)}"`, icon: 'bot', name: t.name, ...(isAway ? { detail: AWAY } : {}), ...choice(to?.kind === 'newAgent' && to.type === t.id, !isAway) }))
  const parts = [
    choosing ? `<button class="op" data-a="question">${icon('chevron-left', 14)}<span>Back to the question</span></button>` : '',
    open.length ? `<h5>Send to</h5>${open.join('')}` : '',
    fresh.length ? `<h5>New agent</h5>${fresh.join('')}` : '',
    types.length && projects.length ? `<button class="op" data-a="workspace" data-v="${esc(to?.kind === 'newWorkspace' ? to.type : types[0]!.id)}">${icon('git-branch', 14)}<span>New workspace</span>${icon('chevron-right', 14)}</button>` : '',
  ].filter(Boolean)
  return agents.length || types.length ? parts.join('<hr>') : `${parts.join('<hr>')}<div class="empty" style="padding:6px 8px">No agent to send it to.</div>`
}
