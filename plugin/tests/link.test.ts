// The session's side of the worker's API, against a stand-in worker.

import { expect, test } from 'claude-code/testing'

import { TOKEN_HEADER, VERSION_HEADER } from '../hooks/api'
import { ADDRESS, BASE, MODS, NOW, PICKER, START, says, world } from './world'

const topic = (label: string) => ({ label, state: 'active', history: [], next: ['go on'], model: 'sonnet', effort: 'low', updatedAt: 1 })
const seen = (requests: { method: string; url: string }[]) => requests.map(r => `${r.method} ${r.url.replace(BASE, '')}`)

test('outside Orca nothing is read, sent or timed', { plugins: MODS }, async ($, on) => {
  const w = world(on, { workspace: undefined })
  await $.session.start(START)
  await says($, 'topics', [topic('Outside')])
  await $.turn.start({ text: 'hello', turnId: 't' })
  await $.turn.complete({ answer: '', durationMs: 5, isAborted: false, turnId: 't', reason: 'answer' })
  await w.clock.advance(3_600_000)
  await $.session.end({ reason: 'other', sessionId: 's1', resume: {} } as never)
  expect(w.requests).toEqual([])
  expect(w.calls).toEqual([])
})

test('in Orca the whole state is posted under the token, and one poll is held', async ($, on) => {
  const w = world(on, { title: { name: 'Fix the parser', nameSource: 'auto' } })
  await $.session.start(START)
  const state = await w.state()
  expect(seen(w.requests)).toEqual(['GET /s1/actions', 'POST /s1'])
  expect(w.requests[1]?.headers[TOKEN_HEADER]).toBe('secret')
  expect(w.requests[1]?.headers[VERSION_HEADER]).toBe(String(ADDRESS.version))
  // The other mods are absent: their parts are, without an error.
  expect(state).toEqual({
    workspace: 'ws1',
    at: NOW,
    title: 'Fix the parser',
    model: 'claude-opus-5-6',
    effort: null,
    turn: { isRunning: false, startedAt: null, tool: null },
    workMs: 0,
    question: null,
    autoModel: null,
    cache: null,
    topics: [],
    approvals: [],
    compactions: [],
    background: [],
    idleAt: null,
    context: { percent: null, tokens: null, window: 200_000, categories: [] },
    usage: { tokens: { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 }, usd: null },
    quotas: null,
    places: [],
    temporary: { files: [], folders: [] },
    coach: { blocking: [], readAt: null, pausedUntil: null, isFree: false, block: 'timed', except: '' },
    reads: null,
    refusal: null,
    focus: 'unknown',
    focusedAt: null,
  })
})

test('changes close together make one post, and the same state is not posted twice', { plugins: MODS }, async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await w.state()
  const before = w.posts().length
  await says($, 'topics', [topic('First')])
  await says($, 'topics', [topic('First'), topic('Second')])
  expect((await w.state()).topics.map(t => t.label)).toEqual(['First', 'Second'])
  expect(w.posts().length).toBe(before + 1)
  await says($, 'topics', [topic('First'), topic('Second')])
  await w.state()
  expect(w.posts().length).toBe(before + 1)
})

test('without a worker nothing is sent, and it is found at a later change', { plugins: MODS }, async ($, on) => {
  const w = world(on, { address: null })
  await $.session.start(START)
  await w.state()
  await w.clock.advance(3_600_000)
  expect(w.requests).toEqual([])
  w.now.address = ADDRESS
  await says($, 'topics', [topic('Later')])
  expect((await w.state()).topics.map(t => t.label)).toEqual(['Later'])
})

test('what listens at the address gets nothing before it proves that it knows the token', { plugins: MODS }, async ($, on) => {
  const w = world(on, { isWorker: false })
  await $.session.start(START)
  await w.state()
  await $.session.end({ reason: 'other', sessionId: 's1', resume: {} } as never)
  expect(w.requests).toEqual([])
  // Asked with nothing that tells of the token or of the session, by a nonce of its own each time.
  expect(w.hellos.length).toBe(2)
  expect(new Set(w.hellos.map(h => h.url)).size).toBe(2)
  for (const h of w.hellos) expect([Object.keys(h.headers), h.state]).toEqual([[], undefined])

  w.now.isWorker = true
  await $.session.start(START)
  await w.state()
  expect(seen(w.requests)).toEqual(['GET /s1/actions', 'POST /s1'])
})

test('no request follows a redirect', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await w.state()
  await $.session.end({ reason: 'other', sessionId: 's1', resume: {} } as never)
  expect([...w.hellos, ...w.requests].map(r => r.redirect)).toEqual(['manual', 'manual', 'manual', 'manual'])
})

test('a worker of another version is left alone', async ($, on) => {
  const w = world(on, { address: { ...ADDRESS, version: ADDRESS.version + 1 } })
  await $.session.start(START)
  await w.state()
  expect(w.requests).toEqual([])
})

test('a worker that refuses a post is looked for again at the next change', { plugins: MODS }, async ($, on) => {
  const w = world(on, { status: 401 })
  await $.session.start(START)
  await w.state()
  w.now.status = 204
  w.now.address = { ...ADDRESS, port: 5 }
  await says($, 'topics', [topic('Again')])
  await w.state()
  expect(w.requests.at(-1)?.url).toBe('http://127.0.0.1:5/v1/sessions/s1')
})

test('the end of the session is told', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await w.state()
  await $.session.end({ reason: 'other', sessionId: 's1', resume: {} } as never)
  const sent = w.requests.length
  expect(seen(w.requests).at(-1)).toBe('DELETE /s1')
  await w.state()
  expect(w.requests.length).toBe(sent)
})

// The kit cannot raise `session.load`, whose id only the engine answers: a
// start on another conversation enters it the same way.
test('another conversation ends the one left and starts over', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await $.turn.start({ text: 'hello', turnId: 't' })
  expect((await w.state()).turn?.isRunning).toBe(true)
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: {} } as never)
  w.now.session = 's2'
  await $.session.start(START)
  expect((await w.state()).turn?.isRunning).toBe(false)
  expect(seen(w.requests).slice(-3)).toEqual(['DELETE /s1', 'GET /s2/actions', 'POST /s2'])
})

test("the panel's actions run through their mods, and what they changed goes back", { plugins: MODS }, async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await says($, 'auto-model', PICKER)
  await w.ask({ type: 'pin', model: 'sonnet' }, { type: 'keepWarm', isOn: true, limit: null }, { type: 'coachSet', key: 'block', value: 'p1' }, { type: 'later' })
  const state = await w.state()
  expect(state.autoModel?.pin).toBe('sonnet')
  expect(state.cache).toEqual({ isKeptWarm: true, limitMs: 1_800_000, stopsAt: null, expiresAt: 5, ttl: '1h' })
  // The coach counts again what the new rule blocks.
  expect(state.coach).toEqual({
    blocking: [{ id: 't1', title: 'Water the plants', since: '08:00', rule: 'timed' }],
    readAt: 5,
    pausedUntil: null,
    isFree: false,
    block: 'p1',
    except: '',
  })
  expect(state.refusal).toBeNull()
  // The poll is held again.
  expect(seen(w.requests).filter(r => r.startsWith('GET')).length).toBe(2)
})

test('a refused action says why, until the next one', { plugins: MODS }, async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await says($, 'auto-model', PICKER)
  const refusals: Record<string, string | undefined> = {}
  for (const action of [
    { type: 'pin', model: 'fable' },
    { type: 'keepWarm', isOn: true, limit: 'soon' },
    { type: 'closePlace', path: '/elsewhere' },
    { type: 'reply', topic: 'Another', text: 'yes' },
    { type: 'coachSet', key: 'block', value: 'nonsense' },
    // Paused already: the pause that stands is not the one asked for.
    { type: 'coachPause', length: '30m' },
    { type: 'coachPause', length: 'later' },
  ] as const) {
    await w.ask(action)
    const { refusal } = await w.state()
    if (refusal) refusals[refusal.action] = refusal.reason
  }
  expect(refusals).toEqual({
    pin: 'Fable is excluded',
    keepWarm: '"soon" is not a limit',
    closePlace: 'The session no longer follows this place',
    reply: 'No open topic has this name',
    coachSet: 'no line reads',
    coachPause: '"later" is not a pause',
  })
  await w.ask({ type: 'reply', topic: 'Fix the parser', text: 'yes' })
  expect((await w.state()).refusal).toBeNull()
})

test('a refused reply names its topic, at once or when the turn it waited for ends', { plugins: MODS }, async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await w.ask({ type: 'reply', topic: 'Another', text: 'yes' })
  expect((await w.state()).refusal).toMatchObject({ action: 'reply', topic: 'Another', reason: 'No open topic has this name' })
  await w.ask({ type: 'reply', topic: 'Fix the parser', text: 'yes' })
  expect((await w.state()).refusal).toBeNull()
  await says($, 'refused', { at: NOW + 5, topic: 'Fix the parser', text: 'yes', reason: 'A task is due' })
  expect((await w.state()).refusal).toEqual({ at: NOW + 5, action: 'reply', topic: 'Fix the parser', text: 'yes', reason: 'A task is due' })
  // Forgotten by the mod, it was told all the same.
  await says($, 'refused', null)
  expect((await w.state()).refusal?.topic).toBe('Fix the parser')
})

test('answers to some questions go to the topics mod, and come back each with its question when refused', { plugins: MODS }, async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  const answers = [{ step: 'Choose the cache', question: 'Redis or in memory?', text: 'Redis' }]
  await w.ask({ type: 'reply', topic: 'Fix the parser', answers })
  expect((await w.state()).refusal).toBeNull()
  await w.ask({ type: 'reply', topic: 'Another', answers })
  expect((await w.state()).refusal).toMatchObject({ action: 'reply', topic: 'Another', answers })
  await says($, 'refused', { at: NOW + 5, topic: 'Fix the parser', text: 'Answer to…', answers, reason: 'A task is due' })
  expect((await w.state()).refusal).toMatchObject({ topic: 'Fix the parser', answers, reason: 'A task is due' })
})

test('a reply given back as the conversation is resumed is told, though it was before the session was heard', { plugins: MODS }, async ($, on) => {
  const w = world(on)
  await says($, 'refused', { at: NOW, topic: 'Fix the parser', text: 'yes', reason: 'the session closed' })
  await $.session.start(START)
  expect((await w.state()).refusal).toEqual({ at: NOW, action: 'reply', topic: 'Fix the parser', text: 'yes', reason: 'the session closed' })
})

test('an action whose mod is absent is refused in words', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await w.ask({ type: 'askAgain' })
  expect((await w.state()).refusal?.reason).toMatch(/^The auto-model mod did not answer: /)
})

test('the compactions of the conversation are posted as they change', { plugins: MODS }, async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  expect((await w.state()).compactions).toEqual([])
  const known = { at: 10, by: 'mod', mod: 'auto-model', tokensBefore: 412_000, tokensAfter: null, modelBefore: 'claude-opus-5-6', modelAfter: null, asked: null, note: 'the plan', next: null, files: ['/work/app/a.ts'] }
  const recorded = { ...known, session: 's1', cwd: '/work/app' }
  await says($, 'context-guard', [recorded])
  expect((await w.state()).compactions).toEqual([known])
  const { mod: _, ...typed } = recorded
  await says($, 'context-guard', [{ ...recorded, tokensAfter: 48_000, modelAfter: 'claude-opus-5-6' }, { ...typed, at: 20, by: 'person' }])
  expect((await w.state()).compactions).toEqual([{ ...known, tokensAfter: 48_000, modelAfter: 'claude-opus-5-6' }, { ...known, at: 20, by: 'person', mod: null }])
})

test('the breakdown of the context read before a compaction goes with it, and is read again with its size after', { plugins: MODS }, async ($, on) => {
  const filledBy = (tokens: number) => ({ startedAt: 0, context: { window: 1_000_000, tokens, percent: tokens / 10_000, breakdown: { categories: [{ name: 'Messages', tokens, kind: 'used' }] } }, rateLimits: [] })
  const usage = filledBy(412_000)
  const w = world(on, { usage })
  await $.session.start(START)
  expect((await w.state()).context.categories).toMatchObject([{ tokens: 412_000 }])
  const compaction = { at: 10, session: 's1', cwd: '/work/app', by: 'agent', tokensBefore: 412_000, tokensAfter: null, modelBefore: null, modelAfter: null, asked: null, note: '', next: null, files: [] }
  await says($, 'context-guard', [compaction])
  expect((await w.state()).context.categories).toEqual([])
  // The turn that resumes goes on: only the first response has come.
  Object.assign(usage, filledBy(61_000))
  await says($, 'context-guard', [{ ...compaction, tokensAfter: 61_000 }])
  expect((await w.state()).context.categories).toMatchObject([{ tokens: 61_000 }])
})

test('the requests that wait are posted, and an answer goes to the approvals mod', { plugins: MODS }, async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  const request = { id: 3, action: 'Merge it', target: 'acme/shop#4', reason: 'loss', ifRefused: 'It stays open.', links: [{ kind: 'url', url: 'https://example.com/pr/4' }], state: 'pending', askedAt: 10, updatedAt: 20 }
  await says($, 'approvals', [request, { ...request, id: 4, state: 'approved' }])
  const { askedAt: _, ...posted } = request
  expect((await w.state()).approvals).toEqual([posted])
  await w.ask({ type: 'approval', id: 3, answer: 'approve', text: null, updatedAt: 20 })
  expect((await w.state()).refusal).toBeNull()
  await w.ask({ type: 'approval', id: 3, answer: 'refuse', text: null, updatedAt: 19 })
  expect((await w.state()).refusal).toMatchObject({ action: 'approval', request: 3, reason: 'The request changed or was answered meanwhile' })
})
