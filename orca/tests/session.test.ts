import { assert, test } from 'orca/testing'

import type { SessionState, SessionTopic } from '../src/api'
import { EMPTY_TODO } from '../src/model'
import type { Attention, Live, Place, SessionView } from '../src/model'
import { keepAnswer, noReplies, openAnswer, setDraft, startAnswers } from '../src/replies'
import { activityOf, contextRows, modelOf, sessionTab, topicKey } from '../src/view/session'
import type { SessionUi } from '../src/view/session'
import { autoModel, choiceOf, compaction, details, log, place, posted, pr, pull, pulls, scene, topic, view } from './sample'

const now = Date.now()
const { live, todo } = scene('busy', now)
const ui = (over: Partial<SessionUi> = {}, folds: Record<string, boolean> = {}): SessionUi => ({ ...noReplies(), isOpen: (key, byDefault = false) => folds[key] ?? byDefault, asked: {}, cpu: [], pull: null, readOf: () => ({ details: null, status: 'reading' }), logOf: () => ({ log: null, isReading: true }), ...over })
const draw = (session: SessionView | null, u = ui(), over: Partial<Live> = {}) => sessionTab({ ...live, session, ...over }, todo, u, now)
const withState = (over: Partial<SessionState>, more: Partial<SessionView> = {}) => view(now, { state: posted(now, over), ...more })
/** The tab with one topic, unfolded. */
const drawTopic = (over: Parameters<typeof topic>[2], state: Parameters<typeof topic>[1] = 'waiting', u: Partial<SessionUi> = {}, more: Partial<SessionView> = {}) =>
  draw(withState({ topics: [topic('One', state, over)] }, more), ui(u, { [topicKey('s1', 'One')]: true, 'topics-done': true }), { attention: [] })

test('says what the session does: a question first, then its own turn, then Orca’s word', () => {
  const question = { at: 5, header: '', text: '' }
  assert.equal(activityOf(withState({ question } as Partial<SessionState>)).state, 'waiting')
  assert.deepEqual(activityOf(withState({}, { agentState: 'blocked', stateStartedAt: 7 })), { state: 'blocked', doing: '', since: 7 })
  assert.equal(activityOf(view(now)).doing, 'Bash')
  // An MCP tool goes by its own name: its server's would fill the row.
  assert.equal(activityOf(withState({ turn: { isRunning: true, startedAt: now, tool: 'mcp__claude_ai_Docs__read' } })).doing, 'read')
  assert.equal(activityOf(withState({ turn: { isRunning: true, startedAt: now, tool: null } })).doing, 'Thinking')
  assert.equal(activityOf(view(now, { state: null })).state, 'working')
  assert.equal(activityOf(view(now, { isEnded: true })).state, 'ended')
})

test('each session names its project, then its workspace, and the one shown says what it runs', () => {
  const named = (project: string | null, workspace: string) => {
    const other = choiceOf(now, { sessionId: 's2', project, workspace })
    const html = sessionTab({ ...live, attention: [], sessions: [choiceOf(now), other] }, EMPTY_TODO, ui({ isOpen: key => key === 'picker' }), now)
    return [...html.matchAll(/<small class="el">(<span class="pj">.*?)<\/small>.*?<em class="el">(.*?)<\/em>/g)].map(m => [m[1]!.replace(/<[^>]*>/g, ''), m[2]])
  }
  const shown = ['storefront · pay-in-three-parts', 'Bash']
  assert.deepEqual(named('docs-site', 'main'), [shown, ['docs-site · main', 'Working']])
  assert.deepEqual(named('notes', 'notes'), [shown, ['notes', 'Working']])
  assert.deepEqual(named(null, 'All the shop'), [shown, ['All the shop', 'Working']])
})

test('a session that waits names what still runs in the background, all of it in the tooltip', () => {
  const idle = { turn: { isRunning: false, startedAt: null, tool: null } }
  const background = ['Local web server', 'Watch <logs>']
  const other = choiceOf(now, { sessionId: 's2', agentState: 'done', background: ['Preview'] })
  const html = sessionTab({ ...live, attention: [], session: withState(idle, { agentState: 'done', background }), sessions: [choiceOf(now), other] }, EMPTY_TODO, ui({ isOpen: key => key === 'picker' }), now)
  assert.deepEqual([...html.matchAll(/<small class="bg" data-tip="(.*?)">.*?<span class="el">(.*?)<\/span>/g)].map(m => [m[1], m[2]]), [
    ['Still run in the background: Local web server, Watch &#60;logs&#62;', 'Local web server, Watch &#60;logs&#62;'],
    ['Still runs in the background: Preview', 'Preview'],
  ])
  assert.ok(html.includes('>Idle</em>'))
  // Its next turn runs, or it is over: the tasks are not what it does.
  for (const over of [{}, { isEnded: true }]) assert.ok(!draw(withState({}, { agentState: 'done', background, ...over }), ui(), { sessions: [] }).includes('class="bg"'))
})

const waiting = (sessionId: string, ...kinds: Attention['kind'][]): Attention[] => kinds.map((kind, i) => ({ id: `${kind}:${sessionId}:${i}`, kind, sessionId, title: '', detail: '', at: null, topic: null, url: null, pull: null }))
/** Each row of the picker, the session shown first: its title, its state, what waits there. */
const rows = (over: Partial<Live>, v = view(now)) => {
  const text = (html: string, start: RegExp) => (html.split(start)[1] ?? '').replace(/<[^>]*>/g, '')
  const picker = draw(v, ui({ isOpen: key => key === 'picker' }), over).split('data-f="detail"')[0]!
  return picker.split('class="ag"').slice(1).map(row => row.split('</button>')[0]!).map(row => [text(row, /<b class="el">/).split(/storefront/)[0], text(row.split('</em>')[0]!, /<em class="el">/), text(row, /<span class="wl">/)])
}

test('each session of the picker says what waits there, by kind, as many as Needs you has', () => {
  const sessions = [choiceOf(now), choiceOf(now, { sessionId: 's2', title: 'Two', agentState: 'blocked' })]
  const attention = [...waiting('s2', 'question', 'approval', 'approval', 'checks', 'topic'), ...waiting('s1', 'topic', 'topic')]
  assert.deepEqual(rows({ sessions, attention }), [
    ['Pay in three parts', 'Bash', '2 topics awaiting you'],
    ['Two', 'Needs you', '1 question · 2 approvals · 1 failed check · 1 topic awaiting you'],
  ])
  assert.deepEqual(rows({ sessions, attention: [] }).map(r => r[2]), ['', ''])
})

test('an idle session where something waits needs the person, and the idle ones come last', () => {
  const session = (sessionId: string, agentState: 'working' | 'blocked' | 'done') => choiceOf(now, { sessionId, title: sessionId, agentState })
  const sessions = [session('idle', 'done'), session('works', 'working'), session('works, waits', 'working'), session('idle, waits', 'done'), session('blocked', 'blocked')]
  const attention = [...waiting('works, waits', 'approval'), ...waiting('idle, waits', 'topic'), ...waiting('blocked', 'question')]
  assert.deepEqual(rows({ sessions, attention }).slice(1).map(r => [r[0], r[1]]), [
    ['idle, waits', 'Needs you'],
    ['blocked', 'Needs you'],
    ['works, waits', 'Working'],
    ['works', 'Working'],
    ['idle', 'Idle'],
  ])
  assert.equal(rows({ sessions, attention: waiting('works', 'question') })[1]![1], 'Needs you', 'Orca has not said yet that the agent stopped')
  const failed = { ...waiting('idle', 'checks')[0]!, sharedWith: ['works'] }
  assert.deepEqual(rows({ sessions, attention: [failed] }).filter(r => r[2]).map(r => r[0]), ['idle', 'works'], 'one branch, two sessions')
  const idle = withState({ turn: { isRunning: false, startedAt: null, tool: null } }, { agentState: 'done' })
  assert.equal(rows({ sessions, attention: waiting('s1', 'topic') }, idle)[0]![1], 'Needs you')
  assert.equal(rows({ sessions, attention: [] }, idle)[0]![1], 'Idle')
})

test('names the full model when auto-model applied its family, and the family it applied else', () => {
  assert.equal(modelOf(view(now)).model, 'claude-opus-5-6')
  const held = autoModel(now, { applied: { model: 'haiku', effort: 'low', source: 'auto' } })
  assert.deepEqual(modelOf(withState({ autoModel: held })), { model: 'haiku', effort: 'low' })
  assert.deepEqual(modelOf(withState({ autoModel: null, effort: 'medium' })), { model: 'claude-opus-5-6', effort: 'medium' })
})

test('sorts what fills the context, without the free space', () => {
  const { categories } = posted(now).context!
  const rows = contextRows(categories, 1_000_000, null)
  assert.deepEqual([rows.length, rows[0]?.name, rows[0]?.share], [5, 'Messages', 24.4])
})

test('gives the messages what the measured total leaves to them, never less than nothing', () => {
  const { categories } = posted(now).context!
  const others = categories.filter(c => c.kind === 'used' && c.id !== 'messages')
  const estimated = others.reduce((sum, c) => sum + c.tokens, 0)
  const messages = (rows: ReturnType<typeof contextRows>) => rows.find(r => r.name === 'Messages')?.tokens
  const rows = contextRows(categories, 1_000_000, 500_000)
  assert.equal(messages(rows), 500_000 - estimated)
  assert.equal(rows.reduce((sum, r) => sum + r.tokens, 0), 500_000)
  // The breakdown read as the session started had no message yet.
  assert.equal(messages(contextRows(others, 1_000_000, 500_000)), 500_000 - estimated)
  assert.equal(messages(contextRows(categories, 1_000_000, estimated - 1)), 0)
  assert.deepEqual(contextRows([], 1_000_000, 500_000), [])
  const unnamed = categories.map(({ id: _, ...c }) => c)
  assert.deepEqual(contextRows(unnamed, 1_000_000, 500_000).filter(r => r.name === 'Messages').map(r => r.tokens), [500_000 - estimated])
})

/** The tab's context, with these compactions, the oldest first. */
const drawContext = (compactions: SessionState['compactions'], folds: Record<string, boolean> = {}, over: Partial<SessionState> = {}, more: Partial<SessionView> = {}) => draw(withState({ compactions, ...over }, more), ui({}, folds))
const at = (hour: number) => new Date(now).setHours(hour, 5, 0, 0)

test('says when the last compaction ran, who asked and from which size, with the context folded', () => {
  const said = (over: Parameters<typeof compaction>[1]) => /<span class="cap">([^<]*)</.exec(drawContext([compaction(at(8), { by: 'person' }), compaction(at(9), over)]))?.[1]
  assert.equal(said({}), 'Compacted 09:05 by the agent, from 412k')
  assert.equal(said({ by: 'person' }), 'Compacted 09:05 by you, from 412k')
  assert.equal(said({ by: 'engine' }), 'Compacted 09:05 by Claude Code, from 412k')
  assert.equal(said({ by: 'mod', mod: 'auto-model' }), 'Compacted 09:05 by auto-model, from 412k')
  assert.equal(said({ by: 'unknown', tokensBefore: null }), 'Compacted 09:05, asker unknown, size unknown')
  // Its size, on the bar.
  assert.ok(drawContext([compaction(at(9))]).includes('<u style="left:41.2%"></u>'))
})

test('lists every compaction, the latest first, and tells an unknown value as such', () => {
  const html = drawContext([compaction(at(8), { by: 'unknown', tokensAfter: null }), compaction(at(9), { by: 'mod', mod: 'auto-model' })], { 's1:context': true })
  const rows = html.match(/<button class="pick cpn".*?<\/button>/g) ?? []
  assert.deepEqual(rows.map(r => r.replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()), ['09:05 auto-model 412k → 61k', '08:05 Unknown 412k → unknown'])
  assert.ok(html.indexOf('Compactions') < html.indexOf('What fills it now'))
})

test('unfolds a compaction to its models, its note, what was left to do and the files of its turn', () => {
  const long = 'Keep <this>. '.repeat(40)
  const key = `s1:compaction:${at(9)}`
  const one = (over: Parameters<typeof compaction>[1], folds = {}, more = {}) => drawContext([compaction(at(9), over)], { 's1:context': true, [key]: true, ...folds }, {}, more)
  const html = one({ modelAfter: 'claude-haiku-5-5', asked: { model: 'haiku', reason: 'thirty renames.' }, note: long, next: 'Rename them', files: ['/work/shop/a.ts'] })
  for (const part of ['<b>Opus 5.6</b><span class="mu">→</span><b>Haiku 5.5</b>', 'Asked for Haiku: thirty renames.</p>', 'Rename them', 'data-a="file" data-v="/work/shop/a.ts"', 'nt cut', 'Show the whole note', 'Keep &#60;this&#62;.']) assert.ok(html.includes(part), part)
  const whole = one({ note: long }, { [`${key}:note`]: true })
  assert.ok(whole.includes('Show less') && !whole.includes('nt cut'))
  const bare = one({ modelAfter: null })
  assert.ok(bare.includes('<b>Opus 5.6</b><span class="mu">→</span><span class="mu">unknown</span>') && bare.includes('No note'))
  for (const part of ['Left to do', 'Files written', 'Asked for']) assert.ok(!bare.includes(part), part)
  assert.ok(one({}).includes('<b>Opus 5.6</b>, unchanged'))
  // Nothing opens the file of an ended session.
  assert.ok(!one({ files: ['/work/shop/a.ts'] }, {}, { isEnded: true }).includes('data-v="/work/shop/a.ts"'))
})

test('keeps the history while the size of the context is unknown, without what filled it before', () => {
  const unsized = { context: { ...posted(now).context, percent: null, tokens: null } }
  const html = drawContext([compaction(at(9), { tokensAfter: null })], { 's1:context': true }, unsized)
  assert.ok(html.includes('Size known at the next response') && html.includes('412k'))
  assert.ok(!html.includes('What fills it now') && !html.includes('Messages'))
})

test('shows no compaction where there is none, or where the session does not tell of them', () => {
  const none = drawContext([], { 's1:context': true })
  assert.equal(drawContext(undefined, { 's1:context': true }), none)
  assert.ok(none.includes('Messages') && !/compact(ed|ion)|What fills it now/i.test(none))
  assert.ok(!drawContext([], {}, { context: { percent: null, tokens: null, window: null, categories: [] } }).includes('<b>Context</b>'))
})

test('puts the questions of a topic in one block with one reply', () => {
  const html = drawTopic({ asks: [{ step: 'Pick a label', question: 'This or that?' }, { step: 'Decide the fees', question: '' }], next: ['Then apply it'] }, 'awaiting')
  assert.equal(html.match(/data-a="reply"/g)?.length, 1)
  assert.ok(html.includes('<small>Pick a label</small><b>This or that?</b>'))
  assert.ok(html.includes('<b>Decide the fees</b>'))
})

test('gives each question its own answer, what is not sent and what is, and sends them together', () => {
  const asks = ['Label', 'Fees', 'Button', 'Amount'].map(step => ({ step, question: `${step}?` }))
  const over = { asks, answers: [{ ...asks[0]!, text: 'In <3 parts', at: now, readAt: null }], updatedAt: now - 1 }
  const r = noReplies()
  setDraft(r, 's1:One', 'Button', 'Pay now')
  keepAnswer(r, 's1:One', 'Button')
  startAnswers(r, 's1:One', topic('One', 'awaiting', over), now)
  setDraft(r, 's1:One', 'Fees', 'Hide it')
  keepAnswer(r, 's1:One', 'Fees')
  const html = drawTopic(over, 'awaiting', r)
  const of = (step: string) => html.split('<div class="aq').find(q => q.includes(`<small>${step}</small>`))!
  assert.ok(of('Label').includes('<small>Answered</small>In &#60;3 parts') && !of('Label').includes('data-a="answer"'))
  assert.ok(of('Button').includes('<small>Sending</small>Pay now') && !of('Button').includes('data-a="answer"'))
  assert.ok(of('Fees').includes('<small>Not sent yet</small>Hide it') && of('Fees').includes('aria-label="Edit the answer: Fees?"'))
  assert.ok(of('Amount').includes('aria-label="Answer: Amount?"'))
  assert.ok(html.includes('>Send 1 answer</button>') && html.includes('Reply to the topic') && html.includes('Awaiting you'))
  // The next one waits with those kept; the only one goes at once.
  openAnswer(r, 's1:One', 'Amount')
  assert.ok(drawTopic(over, 'awaiting', r).includes('Keep the answer and go to the next question'))
  const one = { ...noReplies(), answering: { key: 's1:One', step: 'Label' } }
  assert.ok(drawTopic({ asks: asks.slice(0, 1), answers: [] }, 'awaiting', one).includes('aria-label="Send the answer"'))
})

test('an answer whose question the agent took away before reading it still shows', () => {
  const html = drawTopic({ asks: [], answers: [{ step: 'Choose', question: 'Which one?', text: 'The first', at: now, readAt: null }] }, 'active')
  assert.ok(html.includes('Answered</em>') && html.includes('<b>Answered</b>Choose: The first'))
})

test('a reply to the whole topic closes its questions, and an ended session takes no answer', () => {
  const over = { asks: [{ step: 'Choose', question: 'Which one?' }], answers: [] }
  const html = drawTopic({ ...over, replies: [{ text: 'You choose', at: now, readAt: null }] }, 'awaiting')
  assert.ok(html.includes('<b>Answered</b>You choose') && !html.includes('data-a="answer"') && html.includes('data-a="reply"'))
  assert.ok(!/data-a="(answer|reply|sendAnswers)"/.test(drawTopic(over, 'awaiting', {}, { isEnded: true })))
})

test('a topic with a question reads as awaiting the person and unfolds, whatever its state, and still says what it waits on', () => {
  const asks = [{ step: 'Choose', question: 'Which one?' }]
  const drawn = (state: SessionTopic['state'], over: Partial<SessionTopic>) => draw(withState({ topics: [topic('One', state, { waitingOn: 'the checks', ...over })] }), ui(), { attention: [] })
  for (const state of ['active', 'awaiting', 'waiting'] as const) {
    const html = drawn(state, { asks })
    assert.ok(html.includes('<em class="awaiting">Awaiting you</em>') && html.includes('1 awaiting you') && html.includes('Which one?'), state)
    assert.equal(html.includes('<small>Waiting for</small><b>The checks</b>'), state === 'waiting')
  }
  const without = drawn('waiting', {})
  assert.ok(without.includes('<em class="waiting">Waiting</em>') && !without.includes('awaiting you') && !without.includes('<small>Waiting for</small>'))
  // Its reply on screen, one answered stays unfolded.
  assert.ok(drawn('waiting', { asks, replies: [{ text: 'The first', at: now, readAt: null }] }).includes('<b>Answered</b>The first'))
})

test('a topic stays unfolded while a reply is typed there, though the agent takes its question away', () => {
  const drawn = (u: Partial<SessionUi>) => draw(withState({ topics: [topic('One', 'active')] }), ui(u), { attention: [] }).includes('data-reply="s1:One"')
  assert.deepEqual([drawn({ replying: 's1:One' }), drawn({ drafts: { 's1:One': 'The fir' } }), drawn({})], [true, true, false])
})

test('always shows the words of a waiting topic, and what its kind allows', () => {
  const waiting = (wait: SessionTopic['wait']) => drawTopic({ waitingOn: 'the words', wait })
  const ci = waiting({ kind: 'ci', repo: 'shop/storefront', pr: 131 })
  assert.ok(ci.includes('The words') && ci.includes('2 of 4 passed · End-to-end, 3m 10s'))
  // Without anything read from the forge, the words stay alone.
  const unread = waiting({ kind: 'ci', repo: 'shop/other', pr: 9 })
  assert.ok(unread.includes('The words') && !unread.includes('passed ·'))
  assert.ok(waiting({ kind: 'review', repo: 'shop/emails', pr: 125 }).includes('Pull request #125 · Open'))
  assert.ok(waiting({ kind: 'agents' }).includes('<span class="el">Run the payment tests</span><span class="mu">Haiku · 48s</span>'))
  assert.ok(waiting({ kind: 'run', url: 'https://example.com/r' }).includes('data-url="https://example.com/r"'))
  for (const wait of [{ kind: 'other' } as const, null]) assert.ok(waiting(wait).includes('The words'))
})

test('a topic waits on the GitHub pull request, not on one of Azure DevOps that bears its number', () => {
  const url = 'https://dev.azure.com/acme/shop/_git/web/pullrequest/7'
  const web = place('web', { remote: 'git@ssh.dev.azure.com:v3/acme/shop/web', forge: 'azure', repo: 'acme/shop/web', pr: pr({ number: 7, url }) })
  const awaited = { 'shop/web#7': { pr: pr({ number: 7, state: 'merged' }), checks: null, status: 'ok' as const } }
  assert.ok(drawTopic({ wait: { kind: 'review', repo: 'shop/web', pr: 7 } }, 'waiting', {}, { places: [web], awaited }).includes('Pull request #7 · Merged'))
})

test('shows a reply sent until the topic changes', () => {
  const sent = { 's1:One': [{ text: 'Go on', at: now, isSending: false }] }
  assert.ok(drawTopic({ updatedAt: now - 1 }, 'active', { sent }).includes('Go on'))
  assert.ok(!drawTopic({ updatedAt: now + 1 }, 'active', { sent }).includes('Go on'))
})

test('shows a topic as answered with the text of the reply, whatever the panel remembers, and takes another', () => {
  const replies = [{ text: 'The <first', at: now, readAt: null }]
  const asks = [{ step: 'Choose', question: 'Which one?' }]
  const html = drawTopic({ asks, replies, updatedAt: now + 1 }, 'awaiting')
  assert.ok(html.includes('<em class="answered">Answered</em>') && html.includes('<b>Answered</b>The &#60;first') && html.includes('data-a="reply"'))
  assert.ok(!html.includes('awaiting you') && !html.includes('Awaiting you'))
  assert.ok(drawTopic({ asks }, 'awaiting').includes('1 awaiting you'))
  const sent = { 's1:One': [{ text: 'The <first', at: now, isSending: false, isTold: true as const }] }
  assert.equal(drawTopic({ replies }, 'awaiting', { sent }).match(/The &#60;first/g)?.length, 1)
  assert.ok(!drawTopic({ replies }, 'done').includes('Answered'))
})

test('says a reply was not sent, on a topic closed meanwhile too', () => {
  const failed = (isBack: boolean) => ({ 's1:One': { text: 'Go on', reason: 'No open topic has this name', isBack } })
  const back = drawTopic({}, 'done', { failed: failed(true), drafts: { 's1:One': 'Go on' } })
  assert.ok(back.includes('<b>Not sent</b>No open topic has this name') && back.includes('>Go on</textarea>') && !back.includes('<q>'))
  assert.ok(drawTopic({}, 'active', { failed: failed(false), drafts: { 's1:One': 'Another' } }).includes('<q>Go on</q>'))
  assert.ok(!drawTopic({}, 'done').includes('data-a="reply"'))
})

test('never shows as clean a place git said nothing of', () => {
  const drawn = (n: number | null) => draw(withState({}, { places: [place('web', { isCurrent: true, staged: n, modified: n, untracked: n })] }))
  assert.ok(drawn(null).includes('Changes unknown') && !drawn(0).includes('Changes unknown'))
})

test('dates the picks of another day', () => {
  const [d] = autoModel(now).history
  const drawn = (at: number) => draw(withState({ autoModel: autoModel(now, { history: [{ ...d!, at }] }) }), ui({}, { 's1:model': true }))
  assert.match(drawn(now), /<time>\d\d:\d\d</)
  assert.match(drawn(now - 9 * 86_400_000), /class="days".*<time>\d+ \S+ \d\d:\d\d</)
})

test('shows a choice as awaited, in place of what the session still runs', () => {
  const pinned = { autoModel: autoModel(now, { pin: 'haiku' }) }
  const drawn = (value: string, over: Partial<SessionState> = {}) => draw(withState({ ...pinned, ...over }), ui({ asked: { s1: { pin: { value, refusedAt: null } }, s2: { pin: { value: 'fable', refusedAt: null } } } }, { 's1:model': true }))
  assert.match(drawn('sonnet'), /data-v="sonnet"[^>]*aria-pressed="true".*Sonnet after this turn/)
  assert.match(drawn('', { turn: { isRunning: false, startedAt: null, tool: null } }), /Back to auto in a moment/)
  assert.ok(!drawn('').includes('aria-pressed="true"'))
  assert.ok(!draw(withState(pinned), ui({}, { 's1:model': true })).includes('after this turn'))
})

test('leaves out what is not known', () => {
  const html = draw(withState({ autoModel: null, model: null, effort: null, context: { percent: null, tokens: null, window: null, categories: [] }, usage: null, cache: null, topics: [], temporary: undefined, compactions: undefined }, { resources: null, places: [] }), ui(), { work: null, sent: [] })
  for (const word of ['Context', 'Topics', 'Usage', 'Prompt cache', 'Resources', 'Workspace', 'Subagents', 'NaN', 'undefined', 'null']) assert.ok(!html.includes(word), word)
  assert.ok(draw(view(now, { state: null })).includes('Nothing from this session yet'))
  assert.ok(sessionTab({ ...live, session: null, sessions: [] }, EMPTY_TODO, ui(), now).includes('No session yet'))
})

test('lists the live sessions when none is in front, those that need the person first', () => {
  const sessions = [choiceOf(now, { sessionId: 'idle', agentState: 'done' }), choiceOf(now, { sessionId: 'works' }), choiceOf(now, { sessionId: 'asks', agentState: 'blocked' })]
  const html = sessionTab({ ...live, session: null, sessions, attention: [] }, EMPTY_TODO, ui(), now)
  assert.deepEqual([...html.matchAll(/data-a="session" data-v="([^"]+)"/g)].map(m => m[1]), ['asks', 'works', 'idle'])
  assert.ok(!html.includes('No session yet'))
})

test('lists the other sessions under one that ended, without a menu to open', () => {
  const html = draw(view(now, { isEnded: true }), ui(), { sessions: [choiceOf(now, { sessionId: 's2' })] })
  assert.match(html, /data-a="session" data-v="s2"/)
  assert.ok(!html.includes('aria-haspopup="listbox"'))
})

test('asks nothing of a session that ended', () => {
  const html = draw(view(now, { isEnded: true }), ui({}, { 's1:model': true, 's1:cache': true }))
  assert.ok(!html.includes('data-a="reply"'))
  assert.ok(!/data-a="(pin|warm|again)"(?![^>]*disabled)/.test(html))
})

test('writes what comes from outside as text', () => {
  const evil = '"><img src=x onerror=alert(1)>'
  const html = draw(
    withState({ title: evil, topics: [topic(evil, 'waiting', { waitingOn: evil, next: [evil], history: [evil], asks: [{ step: evil, question: evil }] })], autoModel: autoModel(now, { agents: [{ ...autoModel(now).agents[0]!, description: evil, reason: evil }] }) }, { title: evil, places: [{ ...view(now).places[0]!, name: evil, branch: evil, path: evil }] }),
    ui({ replying: `s1:${evil}`, drafts: { [`s1:${evil}`]: evil } }, { [topicKey('s1', evil)]: true }),
    { work: { ...live.work!, title: evil } },
  )
  assert.ok(!html.includes('<img'))
})

test('shows the folders with work in no pull request, not one only read nor one where nothing is left', () => {
  const branches = ['pay-in-three-parts']
  const names = (over: Partial<Place>) => /data-f="pl-/.test(draw(withState({}, { places: [place('web', { files: [], branches, ...over })] })))
  assert.ok(names({ modified: 1, pr: pr() }))
  assert.ok(!names({ modified: 1, isWritten: false }))
  assert.ok(!names({ pr: pr() }))
  assert.ok(!names({ branches: [] }))
  // Committed, and in no pull request: once the forge said so.
  assert.ok(names({}) && names({ status: null }) && !names({ status: 'reading' }))
  assert.ok(!draw(withState({ temporary: undefined }, { places: [place('web', { pr: pr() })] })).includes('Local changes'))
})

test('unfolds a folder to its files, its checks when no pull request has them, and to leaving it', () => {
  const checks = { state: 'failed' as const, startedAt: 1, finishedAt: 2, url: 'https://example.com/run', jobs: [{ name: 'Lint', state: 'failed' as const, startedAt: 1, finishedAt: 2 }], moreJobs: 0 }
  const drawn = (over: Partial<Place>, isOpen = true) => draw(withState({}, { places: [place('api', { modified: 1, checks, ...over })], pulls: [] }), ui({}, { 'place:/work/api': isOpen }))
  assert.ok(!drawn({}, false).includes('data-a="unfollow"') && drawn({}, false).includes('1 failed'))
  assert.ok(drawn({}).includes('data-a="unfollow"') && drawn({}).includes('Lint') && drawn({}).includes('data-url="https://example.com/run"'))
  assert.ok(!drawn({ pr: pr() }).includes('Lint'))
  // Where the session is stays followed.
  assert.ok(!drawn({ isCurrent: true }).includes('data-a="unfollow"'))
})

test('says why a branch has no pull request, of which forge and which remote', () => {
  const remote = 'git@github-work:shop/web.git'
  const said = (over: Partial<Place>) => draw(withState({}, { places: [place('web', { branches: ['pay-in-three-parts'], remote, ...over })] }))
  for (const [forge, status, text] of [
    ['github', 'ok', 'No pull request'],
    ['github', 'signed_out', 'Signed out, run gh auth login'],
    ['azure', 'signed_out', 'Signed out, run az login'],
    ['github', 'missing', 'GitHub CLI missing, install gh'],
    ['azure', 'missing', 'Azure CLI missing, install az'],
    ['azure', 'unreachable', 'Azure DevOps does not answer'],
    [null, 'elsewhere', `data-tip="${remote}">Not on GitHub or Azure DevOps`],
    [null, 'unresolved', `data-tip="${remote}">SSH host not resolved`],
  ] as const) assert.ok(said({ forge, status }).includes(text), text)
})

test('lists a place’s files under what is staged and what is not, the first ten, and presses name them', () => {
  const file = (path: string, isStaged = false) => ({ path, change: 'modified' as const, isStaged })
  const files = [file('src/a.ts', true), ...Array.from({ length: 14 }, (_, i) => file(`src/f${i}.ts`))]
  const web = place('web', { isCurrent: true, staged: 1, modified: 14, files })
  const drawn = (folds: Record<string, boolean>) => draw(withState({}, { places: [web] }), ui({}, folds))
  assert.ok(!drawn({}).includes('data-a="file"'))
  const open = drawn({ [`place:${web.path}`]: true })
  assert.ok(open.includes('Staged Changes') && open.includes('4 more'))
  assert.equal(open.split('data-a="file"').length - 1, 11)
  assert.match(open, /data-v="src\/a\.ts" data-place="\/work\/web" data-staged/)
  assert.equal(drawn({ [`place:${web.path}`]: true, [`changes-group:${web.path}:more`]: true }).split('data-a="file"').length - 1, 15)
})

test('names a folder git does not look into, and presses nothing there', () => {
  const web = place('web', { isCurrent: true, untracked: 1, files: [{ path: 'trees/inner/', change: 'untracked', isStaged: false }] })
  const html = draw(withState({}, { places: [web] }), ui({}, { [`place:${web.path}`]: true }))
  assert.ok(html.includes('>inner/</span><span class="el mu">trees</span>') && !html.includes('data-a="file"'))
})

test('gathers the temporary files in one line, and presses nothing once the session ended', () => {
  const temporary = { files: ['/tmp/a/split.py'], folders: ['/tmp/build'] }
  const drawn = (isEnded: boolean) => draw(withState({ temporary }, { isEnded, places: [] }), ui({}, { temporary: true }))
  assert.ok(drawn(false).includes('Temporary files') && drawn(false).includes('Other files in /tmp/build'))
  assert.ok(drawn(false).includes('data-v="/tmp/a/split.py"') && !drawn(true).includes('data-a="file"'))
  const markdown = draw(withState({ temporary: { files: ['/tmp/a/notes.md'], folders: [] } }, { places: [], copies: ['/tmp/a/notes.md'] }), ui({}, { temporary: true }))
  const outside = place('notes', { isCurrent: true, path: '/n', files: [{ path: 'plan.md', change: 'written', isStaged: false }, { path: 'todo.md', change: 'written', isStaged: false }] })
  const written = draw(withState({}, { places: [outside], copies: ['/n/plan.md'] }), ui({}, { 'place:/n': true }))
  assert.ok(written.includes('plan.md, written. Open a copy"') && written.includes('todo.md, written. Open"'))
  assert.ok(markdown.includes('/tmp/a/notes.md. Opens a copy') && !drawn(false).includes('Opens a copy'))
})

test('tells a folder outside git by the files the session wrote there', () => {
  const files = ['a.md', 'b.md'].map(path => ({ path, change: 'written' as const, isStaged: false }))
  const notes = place('notes', { branch: null, remote: null, status: null, files })
  const html = draw(withState({}, { places: [place('web', { isCurrent: true }), notes] }), ui({}, { [`place:${notes.path}`]: true }))
  assert.ok(html.includes('2 written') && html.includes('data-v="b.md"') && !html.includes('Staged Changes'))
})

// ---- Its pull requests ----

const KEY = 'shop/storefront@pay-in-three-parts'
const read = (over: Parameters<typeof details>[1] = {}) => ({ readOf: () => ({ details: details(now, over), status: 'ok' as const }), logOf: () => ({ log: log(), isReading: false }) })
const drawPulls = (list: SessionView['pulls'], u: Partial<SessionUi> = {}, folds: Record<string, boolean> = {}, places: Place[] = []) => draw(withState({ topics: [], temporary: undefined }, { pulls: list, places }), ui(u, folds), { attention: [] })

test('lists the topics before the pull requests, the merged ones folded, one that its branch moved on from not', () => {
  const html = draw(withState({}))
  assert.ok(html.indexOf('>Topics<') < html.indexOf('Pull requests') && html.indexOf('Pull requests') < html.indexOf('Local changes'))
  assert.ok(html.includes('storefront #128 · Open') && html.includes('warehouse !58 · Open') && html.includes('2 failed') && html.includes('2 of 4') && !html.includes('#125 · Merged'))
  assert.ok(draw(withState({}), ui({}, { 'pulls-over': true })).includes('storefront #125 · Merged'))
  const merged = (over: Parameters<typeof pr>[0]) => drawPulls([pull('web', { pr: pr({ number: 9, state: 'merged', ...over }) })])
  assert.ok(merged({ hasMoved: true }).includes('#9 · Merged · moved on') && !merged({}).includes('#9'))
  assert.ok(merged({ state: 'closed' }).includes('Merged or closed'))
  // Folded, the band still tells what failed.
  assert.ok(draw(withState({}), ui({}, { 'g-pulls': false })).includes('2 checks failed'))
})

test('says that there is no pull request, or why none can be read', () => {
  assert.ok(drawPulls([]).includes('None yet'))
  const unfound = (status: NonNullable<SessionView['unfound']>['status']) => draw(withState({ topics: [], temporary: undefined }, { pulls: [], places: [], unfound: { forge: 'azure', status } }), ui(), { attention: [] })
  assert.ok(unfound('not_found').includes('<div class="none">Not found with this az account'))
  assert.ok(unfound('reading').includes('<div class="none">Reading'))
  // One read before keeps its values, and says why they are old.
  assert.ok(drawPulls([pull('web', { status: 'unreachable' })]).includes('#131 · Open · GitHub does not answer'))
})

test('previews a pull request: its first words, its counts, and the errors of the check that failed first', () => {
  const [first] = pulls(now)
  const drawn = (u: Partial<SessionUi> = read(), p = first!, folds = {}) => drawPulls([p], u, { [`pull:${KEY}`]: true, ...folds })
  const html = drawn()
  assert.ok(html.includes('The customer can split an order') && html.includes('3 commits') && html.includes('4 files') && html.includes('+161') && html.includes('−80'))
  assert.match(html, /data-a="pullFile" data-v="[^"]+" data-path="tests\/e2e\/payment\.spec\.ts" data-line="48"/)
  // The log shows only where the forge says nothing else of why.
  assert.ok(!html.includes('class="log"') && html.includes('data-a="pullLog"') && html.includes('data-a="review"'))
  const silent = drawn(read({ errors: {} }))
  assert.ok(silent.includes('Process completed with exit code 1.') && !silent.includes('Running 48 tests'))
  assert.ok(drawn({ ...read({ errors: {} }), logOf: () => ({ log: null, isReading: false }) }).includes('GitHub gives no log of this check'))
  // Without a workspace, a file opens on the forge, and there is nothing to review.
  const gone = drawn(read(), { ...first!, hasWorkspace: false })
  assert.ok(!gone.includes('data-a="review"') && !gone.includes('data-a="pullFile"') && gone.includes('payment.spec.ts#L48'))
  assert.ok(drawn({}).includes('>Reading<') && drawn({ readOf: () => ({ details: null, status: 'signed_out' }) }).includes('run gh auth login'))
  assert.ok(drawn(read({ description: '' })).includes('No description'))
})

test('shows a pull request in the place of the session, its checks first when one failed', () => {
  const drawn = (key: string, u: Partial<SessionUi> = read(), folds = {}) => draw(withState({}), ui({ pull: key, ...u }, folds))
  const html = drawn(KEY)
  assert.ok(html.includes('data-f="pull-back"') && !html.includes('>Topics<') && html.includes('Updated 6 min ago') && html.includes('pay-in-three-parts into main'))
  assert.ok(html.indexOf('<b>Checks</b>') < html.indexOf('<b>Description</b>') && html.includes('last 14 of 1,835 lines') && html.includes('data-a="fullLog"'))
  const azure = drawn('shop/logistics/warehouse@pay-in-three-parts', read({ added: null, removed: null }))
  assert.ok(azure.indexOf('<b>Description</b>') < azure.indexOf('<b>Checks</b>') && azure.includes('Open on Azure DevOps') && azure.includes('Opened 1h 00m ago'))
  const merged = drawn('shop/storefront@cart-rounding')
  assert.ok(merged.includes('No workspace is on this branch: its files open on GitHub.') && merged.includes('files#1') && !merged.includes('data-a="review"'))
  // One the session does not have any more leaves its place to the session.
  assert.ok(drawn('shop/gone@x').includes('>Topics<'))
})

test('counts what a long pull request leaves out of its lists', () => {
  const html = draw(withState({}), ui({ pull: KEY, ...read({ fileCount: 140, commitCount: 5 }) }))
  assert.ok(html.includes('136 more not listed') && html.includes('2 older commits not listed'))
})
