// The other mods' values, as the panel's contract names them.

import { expect, test } from 'claude-code/testing'

import { COMPACTIONS_MAX, autoModelFrom, coachFrom, compactionsFrom, topicsFrom } from '../hooks/mods'
import { PICKER } from './world'

const decision = {
  at: 10,
  size: 'small' as const,
  wanted: 'sonnet' as const,
  kept: 'opus' as const,
  heldReason: '84k tokens in context, over the 40k a switch allows',
  effort: 'medium' as const,
  modelReason: 'a small fix',
  effortReason: 'Opus needs little for it',
  source: 'auto' as const,
  tokens: 84_000,
}
const agent = { id: 'a1', description: 'Scan the repository', subagentType: 'Explore', model: 'claude-haiku-5-5', effort: 'low', source: 'classifier' as const, reason: 'a search', at: 20 }
const listed = (given: object) => ({ id: 'a1', description: 'Scan the repository', type: 'Explore', status: 'running', startTime: 20, tokenCount: 0, ...given }) as never

test("a topic's absent parts are filled", () => {
  const topic = { label: 'Fix the parser', state: 'active' as const, history: ['read it'], next: ['write it'], model: 'sonnet' as const, effort: 'low' as const, updatedAt: 1 }
  expect(topicsFrom([topic])).toEqual([{ ...topic, asks: [], waitingOn: null, wait: null }])
  const replies = [{ text: 'go on', at: 2, readAt: null }]
  expect(topicsFrom([{ ...topic, replies }])[0]?.replies).toEqual(replies)
  // Empty, it still says that the mod takes answers.
  expect(topicsFrom([{ ...topic, answers: [] } as never])[0]?.answers).toEqual([])
  expect(topicsFrom(undefined)).toEqual([])
})

test('the model held is the one of the last decision, while what runs is held', () => {
  const applied = { model: 'claude-opus-5-6', effort: 'medium', source: 'auto' as const, isHeld: true }
  const picker = { ...PICKER, applied, history: [decision] }
  const { tokens: _, ...sent } = decision
  const state = autoModelFrom(picker, [], new Map())
  expect(state.held).toEqual({ wanted: 'sonnet', reason: decision.heldReason, tokens: 84_000, limit: 40_000 })
  expect(state.history).toEqual([sent])
  expect(state.applied).toEqual({ model: 'claude-opus-5-6', effort: 'medium', source: 'auto' })
  expect(autoModelFrom({ ...picker, applied: { ...applied, isHeld: false } }, [], new Map()).held).toBeNull()
})

test('a subagent runs until it ends, and keeps when', () => {
  const agents = (rows: never[], ended = new Map<string, number>()) => autoModelFrom({ ...PICKER, agents: [agent] }, rows, ended).agents
  expect(agents([listed({ tokenCount: 900 })])).toEqual([{ ...agent, endedAt: null, tokens: 900 }])
  expect(agents([listed({ status: 'completed' })], new Map([['a1', 70]]))).toEqual([{ ...agent, endedAt: 70, tokens: null }])
  // Not heard to end: its last request, or its start once the engine dropped it.
  expect(agents([listed({ status: 'completed', lastRequest: { at: 50, model: 'm' } })])[0]?.endedAt).toBe(50)
  expect(agents([])[0]?.endedAt).toBe(20)
})

test('a running subagent auto-model did not see start is listed, with no reason', () => {
  const [first, second] = autoModelFrom({ ...PICKER, agents: [agent] }, [listed({ id: 'a0', startTime: 5, model: 'claude-opus-5-6' }), listed({ id: 'a2', status: 'completed' })], new Map()).agents
  expect(first).toEqual({ ...agent, id: 'a0', at: 5, model: 'claude-opus-5-6', effort: null, source: 'parent', reason: '', endedAt: null, tokens: null })
  expect(second?.id).toBe('a1')
})

test('the coach is there when its settings are, its gate read or not', () => {
  const rows = [{ key: 'coach.block', value: 'p1' }, { key: 'coach.except', value: '' }] as never
  expect(coachFrom(undefined, rows)).toEqual({ blocking: [], readAt: null, pausedUntil: null, isFree: false, block: 'p1', except: '' })
  expect(coachFrom({ blocking: [], readAt: 1, pausedUntil: null, isFree: false }, [])).toBeNull()
})

test('the oldest compactions stay out when their notes weigh too much, never the latest', () => {
  const noted = (at: number, length: number) => ({ at, session: 's1', cwd: '/w', by: 'agent' as const, tokensBefore: null, tokensAfter: null, modelBefore: null, modelAfter: null, asked: null, note: 'x'.repeat(length), next: null, files: [] })
  const kept = (...lengths: number[]) => compactionsFrom(lengths.map((length, at) => noted(at, length))).map(c => c.at)
  expect(kept(50_000, 50_000, 50_000)).toEqual([1, 2])
  expect(kept(10, 10, COMPACTIONS_MAX)).toEqual([2])
  expect(kept(10, 10)).toEqual([0, 1])
  expect(kept()).toEqual([])
})
