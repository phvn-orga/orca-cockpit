// The orca-cockpit companion: inside Orca, it streams the session to the
// worker of the panel beside it (link.ts) and, while that worker takes it,
// hides the rows the panel shows in their place. Outside Orca (no
// ORCA_WORKSPACE_ID) it sends nothing and starts no timer: it only puts
// auto-model's row above topics'.
//
// Each hook tells what changed, never in the way of the event it hears. None
// is on a `classic.*` event: in an organization, Claude Code keeps those from
// the mods a person installs.

import type { EngineInterface, Register } from 'claude-code'

import { TASK_TOOLS, rowQueued, taskToolRan } from './background'
import { DEBOUNCE_MS, SLOW_MS, changed, close, isShownInPanel, open, replyRefused } from './link'
import { placesMayHaveChanged } from './places'
import { readReports } from './reads'
import { compactionsChanged, dialogOpened, enterSession, focusChanged, readCategories, stateChanged, stepStarted, toolStarted, turnEnded, turnStarted } from './session'

type $ = EngineInterface

/** The rows the panel shows instead of the terminal's band. */
const ROWS = ['approvals', 'auto-model', 'topics']

/** The Orca workspace the session runs in, null outside Orca; undefined until read. */
let workspace: string | null | undefined
let reportsPrefix = ''

export const register: Register = (on, options) => {
  reportsPrefix = typeof options.reports === 'string' ? options.reports : ''

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await enter($)
    return result
  })
  // A /clear or a resume, whose end of the conversation left was heard on the way.
  on('session.load', async ($, e, next) => {
    const result = await next(e)
    if (result.id !== undefined) await enter($)
    return result
  })
  on('session.end', async ($, e, next) => {
    await close($, next.budget.remainingMs)
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (await workspaceOf($)) {
      await turnStarted($, e)
      changed($)
    }
    return next(e)
  })
  on('turn.complete', async ($, e, next) => {
    if (await workspaceOf($)) {
      await turnEnded($, e)
      if (e.agentId === undefined) {
        await placesMayHaveChanged($, 'turn')
        void afterTurn($)
      }
      changed($)
    }
    return next(e)
  })
  // One request of a loop to its model: the tools it asked for before have ended.
  on('turn.step', async function* ($, e, next) {
    if (await workspaceOf($)) {
      if (e.agentId === undefined) stepStarted(e.effort)
      changed($, e.agentId === undefined ? DEBOUNCE_MS : SLOW_MS)
    }
    return yield* next(e)
  })
  on('tool.check', async ($, e, next) => {
    const result = await next(e)
    // A call the engine makes for the main thread's model, not one a mod asks about.
    if ((await workspaceOf($)) && e.agentId === undefined && e.tool_use_id !== undefined && next.origin.plugin === 'engine') {
      toolStarted(e.tool)
      // Always the person's to answer, in a dialog that no render tells of.
      if (e.tool === 'ExitPlanMode' && result.decision === 'ask') await dialogOpened($, 'permission prompt', e.tool, e.input)
      changed($)
    }
    return result
  })
  // The tools that may change what git says of a place.
  on('tool.run', { tool: ['Bash', 'Edit', 'Write', 'NotebookEdit'] }, async ($, e, next) => {
    const result = await next(e)
    if (await workspaceOf($)) {
      await placesMayHaveChanged($, 'tool')
      changed($, e.agentId === undefined ? DEBOUNCE_MS : SLOW_MS)
    }
    return result
  })
  on('tool.run', { tool: [...TASK_TOOLS] }, async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined && (await workspaceOf($))) {
      await taskToolRan($, e.tool, e, result.result)
      changed($)
    }
    return result
  })
  // Named by its door: the engine tells the conversation of a hook on every row that a mod before it passed over.
  on('session.append', { door: 'queue' }, async ($, e, next) => {
    if ((await workspaceOf($)) && (await rowQueued($, e.message.content))) changed($)
    return next(e)
  })
  // The two dialogs a call opens, passed on as they are.
  on('ui.render', { component: 'Ask' }, async ($, e, next) => {
    if (await workspaceOf($)) {
      await dialogOpened($, 'permission prompt', e.props.tool, e.props.input)
      changed($)
    }
    return next(e)
  })
  on('ui.render', { component: 'AskUserQuestion' }, async ($, e, next) => {
    if (await workspaceOf($)) {
      await dialogOpened($, 'input needed', 'AskUserQuestion', e.props)
      changed($)
    }
    return next(e)
  })
  on('session.state', async ($, e, next) => {
    if (await workspaceOf($)) {
      await stateChanged($, e)
      changed($)
    }
    return next(e)
  })
  on('session.measure', async ($, e, next) => {
    changed($)
    return next(e)
  })
  on('state.set', { plugin: 'engine', key: 'focus' }, async ($, e, next) => {
    if (await workspaceOf($)) {
      await focusChanged($, e.value)
      void refreshReports($)
      changed($)
    }
    return next(e)
  })

  on('state.set', { plugin: 'topics', key: 'register' }, async ($, e, next) => {
    changed($)
    return next(e)
  })
  // Absent from a topics mod that does not tell of it. The engine raises it too, for one kept from before a resume.
  on('state.set', { plugin: 'topics', key: 'refusedReply' }, async ($, e, next) => {
    if (e.value && next.origin.plugin === 'topics') replyRefused($, e.value)
    return next(e)
  })
  on('state.set', { plugin: 'approvals', key: 'requests' }, async ($, e, next) => {
    changed($)
    return next(e)
  })
  on('state.set', { plugin: 'auto-model', key: 'picker' }, async ($, e, next) => {
    changed($)
    return next(e)
  })
  on('state.set', { plugin: 'cache-keeper', key: 'keepWarm' }, async ($, e, next) => {
    changed($)
    return next(e)
  })
  on('state.set', { plugin: 'session-trail', key: 'trail' }, async ($, e, next) => {
    changed($)
    return next(e)
  })
  on('state.set', { plugin: 'context-guard', key: 'compactions' }, async ($, e, next) => {
    if (await workspaceOf($)) void compactionsChanged($, e.value?.at(-1)).then(() => changed($), () => changed($))
    return next(e)
  })
  on('state.set', { plugin: 'coach', key: 'gate' }, async ($, e, next) => {
    changed($)
    return next(e)
  })
  // The coach's settings changed in this session. Changed in another or by hand, no event says so: the next post reads them.
  on('config.set', { key: ['coach.block', 'coach.except'] }, async ($, e, next) => {
    changed($)
    return next(e)
  })

  on('ui.render', { component: 'AbovePromptList' }, async ($, e, next) => {
    // The panel is beside the terminal only: Remote Control and a phone keep the rows.
    const isInPanel = e.surface === 'terminal' && isShownInPanel()
    return next({ ...e, props: { ...e.props, rows: isInPanel ? e.props.rows.filter(r => !ROWS.includes(r.plugin)) : modelFirst(e.props.rows) } })
  })
}

async function workspaceOf($: $): Promise<string | null> {
  if (workspace === undefined) workspace = (await $.env.get('ORCA_WORKSPACE_ID').catch(() => undefined)) || null
  return workspace
}

async function enter($: $): Promise<void> {
  const id = await workspaceOf($)
  if (id === null) return
  await enterSession($).catch(() => undefined)
  await open($, id).catch(() => undefined)
  void afterTurn($)
}

/** What takes a while to read, posted once read. */
async function afterTurn($: $): Promise<void> {
  void refreshReports($)
  await readCategories($).then(() => changed($), () => undefined)
}

async function refreshReports($: $): Promise<void> {
  if (await readReports($, reportsPrefix)) changed($)
}

/** The band's rows with auto-model's just above topics': what runs now, then what the work is about. */
export function modelFirst<R extends { plugin: string }>(rows: readonly R[]): R[] {
  const model = rows.find(r => r.plugin === 'auto-model')
  if (model === undefined || !rows.some(r => r.plugin === 'topics')) return [...rows]
  return rows.filter(r => r !== model).flatMap(r => (r.plugin === 'topics' ? [model, r] : [r]))
}
