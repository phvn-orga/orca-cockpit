// Where a task can be sent: an agent open in the workspace, a new one there,
// or a new workspace of a project. HTML text only, so the tests cover it.

import { esc, spent } from '../format'
import { icon } from '../icons'
import type { IconName } from '../icons'
import type { AgentState, SendTargets } from '../model'
import { dot } from '../ui'

const STATE: Record<AgentState, [color: string, label: string]> = {
  working: ['var(--good)', 'Working'],
  blocked: ['var(--warn)', 'Needs you'],
  waiting: ['var(--warn)', 'Needs you'],
  done: ['var(--mut)', 'Idle'],
}

const option = (attributes: string, ic: IconName, name: string, extra = '', mark = '') =>
  `<button class="op" ${attributes}>${mark}${icon(ic, 14)}<span class="el">${esc(name)}${extra}</span></button>`

/** `targets` is null until the worker answered; `type` is the agent a new workspace starts with, null outside that step. */
export const sendMenu = (targets: SendTargets | null, type: string | null, now: number) => {
  if (!targets) return '<div class="empty" style="padding:6px 8px">Reading the open agents.</div>'
  const { agents, types, projects } = targets
  if (type !== null)
    return (
      `<button class="op" data-a="workspace" data-v="">${icon('chevron-left', 14)}<span>New workspace</span></button><hr><h5>Agent</h5>` +
      types.map(t => `<button class="op" data-a="workspace" data-v="${esc(t.id)}" aria-current="${t.id === type}">${icon('bot', 14)}<span>${esc(t.name)}</span>${t.id === type ? icon('check', 14, 2.2) : ''}</button>`).join('') +
      `<hr><h5>Create in</h5><div class="ac" style="max-height:240px">${projects.map(p => option(`data-a="send-workspace" data-v="${esc(p.id)}"`, 'folder', p.name)).join('')}</div>`
    )
  const open = agents.map(a => {
    const [color, label] = STATE[a.state]
    return option(`data-a="send-agent" data-v="${esc(a.terminalId)}"`, 'bot', a.title, `<small>${label} · ${spent(now - a.stateStartedAt)}</small>`, dot(color))
  })
  const parts = [
    open.length ? `<h5>Send to</h5>${open.join('')}` : '',
    types.length ? `<h5>New agent</h5>${types.map(t => option(`data-a="send-new" data-v="${esc(t.id)}"`, 'bot', t.name)).join('')}` : '',
    types.length && projects.length ? `<button class="op" data-a="workspace" data-v="${esc(types[0]!.id)}">${icon('git-branch', 14)}<span>New workspace</span>${icon('chevron-right', 14)}</button>` : '',
  ].filter(Boolean)
  return parts.join('<hr>') || '<div class="empty" style="padding:6px 8px">No agent to send it to.</div>'
}
