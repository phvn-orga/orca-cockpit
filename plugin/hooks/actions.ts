// What the panel asks, run through the mod each action belongs to.

import type { EngineInterface } from 'claude-code'

import type { Action } from './api'

type $ = EngineInterface

/** Whose answer each action is, to name when there is none. */
const OWNER: Record<Action['type'], string> = {
  pin: 'auto-model',
  auto: 'auto-model',
  askAgain: 'auto-model',
  keepWarm: 'cache-keeper',
  closePlace: 'session-trail',
  reply: 'topics',
  approval: 'approvals',
  coachRefresh: 'coach',
  coachSet: 'coach',
  coachPause: 'coach',
}

/** Runs an action. Null once done, else why it was refused, in words. Never throws. */
export async function run($: $, action: Action): Promise<string | null> {
  try {
    return await runBy($, action)
  } catch (error) {
    // A mod that did not load leaves its noun or its command out.
    return `The ${OWNER[action.type]} mod did not answer: ${error instanceof Error ? error.message : String(error)}`
  }
}

async function runBy($: $, action: Action): Promise<string | null> {
  switch (action.type) {
    // A command answers in words, whatever came of it: what it left in the
    // mod's state says whether it was refused. It waits for the turn to end.
    case 'pin':
    case 'auto': {
      const pin = action.type === 'pin' ? action.model : null
      const { text } = await $.command.run({ command: 'auto-model', args: pin ?? 'auto' })
      const picker = (await $.state.get({ plugin: 'auto-model', key: 'picker' })).value
      return picker?.value.pin === pin ? null : (text ?? 'The model did not change')
    }
    case 'coachPause': {
      const before = await pausedUntil($)
      const { text } = await $.command.run({ command: 'coach', args: action.length === null ? 'resume' : `pause ${action.length}` })
      const after = await pausedUntil($)
      const isDone = action.length === null ? after === null : after !== null && after !== before
      return isDone ? null : (text ?? 'The pause did not change')
    }
    case 'askAgain':
      return (await $.autoModel.askAgain()) ? null : 'The classifier is already choosing, or has no prompt to read yet'
    case 'keepWarm': {
      const r = await $.cacheKeeper.set({ isOn: action.isOn, ...(action.limit === null ? {} : { limit: action.limit }) })
      return r.ok ? null : r.error
    }
    case 'closePlace':
      return (await $.sessionTrail.close({ path: action.path })) ? null : 'The session no longer follows this place'
    case 'reply':
      return (await $.topics.reply('answers' in action ? { topic: action.topic, answers: action.answers } : { topic: action.topic, text: action.text })) ? null : 'No open topic has this name'
    case 'approval': {
      const { id, answer, text, updatedAt } = action
      return (await $.approvals.answer({ id, answer, updatedAt, ...(text === null ? {} : { text }) })) ? null : 'The request changed or was answered meanwhile'
    }
    case 'coachRefresh':
      return (await $.coach.refresh()) ? null : 'The task source did not answer'
    case 'coachSet': {
      const r = await $.config.set({ key: `coach.${action.key}`, value: action.value })
      if (r.deny !== undefined) return r.deny
      // The coach counts what blocks at the next prompt otherwise.
      await $.coach.refresh()
      return null
    }
  }
}

async function pausedUntil($: $): Promise<number | null> {
  return (await $.state.get({ plugin: 'coach', key: 'gate' })).value?.value.pausedUntil ?? null
}
