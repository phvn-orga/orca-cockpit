// Invented data for the harness and the tests of the views: a payment feature in
// a web shop, two other sessions, a machine with a disk almost full.

import type { PlaceFile, SessionAutoModel, SessionCompaction, SessionDecision, SessionState, SessionTopic } from '../src/api'
import { EMPTY_LIVE, EMPTY_TODO } from '../src/model'
import type { Attention, Live, Machine, Place, PlaceJob, PlacePr, PullDetails, PullLog, Series, SessionChoice, SessionPull, SessionView, Task, Todo, Work } from '../src/model'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

const decision = (at: number, over: Partial<SessionDecision> = {}): SessionDecision => ({
  at,
  size: 'large',
  wanted: 'opus',
  kept: 'opus',
  heldReason: null,
  effort: 'high',
  modelReason: 'The change spans the payment flow and its tests.',
  effortReason: 'Several files depend on each other.',
  source: 'auto',
  ...over,
})

export const autoModel = (now: number, over: Partial<SessionAutoModel> = {}): SessionAutoModel => ({
  pin: null,
  isPicking: false,
  pick: { model: 'opus', effort: 'high', reason: 'The change spans the payment flow and its tests, and a wrong amount would reach customers.', size: 'large', effortReason: 'Several files depend on each other, so the plan needs checking before writing.' },
  applied: { model: 'opus', effort: 'high', source: 'auto' },
  held: null,
  history: [
    decision(now - 90 * MIN, { modelReason: 'The refund rules were still to be decided.' }),
    decision(now - 44 * MIN, { size: 'small', wanted: 'haiku', heldReason: '346k tokens in context, over the 40k a switch allows', effort: 'medium', modelReason: 'The next step only renames a label.' }),
    decision(now - 11 * MIN),
  ],
  agents: [
    { id: 'a1', description: 'Review the refund path', subagentType: 'general-purpose', model: 'claude-opus-5-6', effort: 'high', source: 'classifier', reason: 'A second reading of money handling calls for the strongest model.', at: now - 160_000, endedAt: null, tokens: 61_000 },
    { id: 'a2', description: 'Run the payment tests', subagentType: 'general-purpose', model: 'claude-haiku-5-5', effort: 'low', source: 'classifier', reason: 'Running a known command and reading its result is light work.', at: now - 48_000, endedAt: null, tokens: 12_000 },
    { id: 'a3', description: 'Find every price display', subagentType: 'Explore', model: null, effort: null, source: 'classifier', reason: '', at: now - 2_000, endedAt: null, tokens: null },
    { id: 'a4', description: 'Read the old schedule', subagentType: 'Explore', model: 'claude-haiku-5-5', effort: 'low', source: 'classifier', reason: 'Reading.', at: now - 10 * MIN, endedAt: now - 9 * MIN, tokens: 9_000 },
  ],
  spent: { calls: 12, failures: 0, usd: 0.02 },
  ...over,
})

export const topic = (label: string, state: SessionTopic['state'], over: Partial<SessionTopic> = {}): SessionTopic => ({ label, state, history: [], next: [], asks: [], model: 'haiku', effort: 'low', waitingOn: null, wait: null, updatedAt: 0, ...over })

const topics = (now: number): SessionTopic[] => [
  topic('Price rounding in the cart', 'done', { history: ['Fixed the rounding', 'Merged #125'] }),
  topic('Instalment schedule', 'active', { model: 'opus', effort: 'high', next: ['Round the last instalment so the total matches', 'Cover the refund of a partial payment', 'Open the pull request'], history: ['Added the schedule to the order', 'Wrote the tests of the split'] }),
  topic('Wording of the payment step', 'awaiting', {
    asks: [
      { step: 'Choose between the two labels', question: '“Pay in 3 parts” or “3 payments, the first today”?' },
      { step: 'Say whether the fees line stays', question: 'It is empty for most orders. Keep it or hide it?' },
      { step: 'Name the button', question: '“Confirm” or “Pay now”?' },
      { step: 'Set the smallest amount', question: 'From which total do we offer it: 50 or 100?' },
    ],
    answers: [{ step: 'Choose between the two labels', question: '“Pay in 3 parts” or “3 payments, the first today”?', text: 'Pay in 3 parts', at: now - 2 * MIN, readAt: null }],
    next: ['Apply the wording in the three languages'],
    history: ['Drafted two labels'],
    updatedAt: now - 6 * MIN,
  }),
  topic('Address form crash', 'waiting', { model: 'sonnet', answers: [], asks: [{ step: 'Say what an empty postcode does', question: 'Block the order, or let it through with a warning?' }], next: ['Merge once the checks pass'], history: ['Reproduced the crash', 'Fixed the empty postcode'], waitingOn: 'the checks of #131', wait: { kind: 'ci', repo: 'shop/storefront', pr: 131 } }),
  topic('Refund wording in the emails', 'waiting', { next: ['Merge once it is approved'], history: ['Opened the pull request'], waitingOn: 'a review of #125', wait: { kind: 'review', repo: 'shop/emails', pr: 125 } }),
  topic('Price audit of the catalogue', 'waiting', { model: 'sonnet', effort: 'medium', next: ['Fix what they report'], history: ['Started the subagents'], waitingOn: 'the three subagents to finish', wait: { kind: 'agents' } }),
  topic('Nightly load test', 'waiting', { next: ['Read the report'], history: ['Started the run'], waitingOn: 'the load test running in the cloud', wait: { kind: 'run', url: 'https://example.com/runs/7' } }),
  topic('Currency in the exports', 'waiting', { model: 'sonnet', next: ['Change the export columns'], waitingOn: 'the other session to finish the export schema', wait: { kind: 'other' } }),
]

export const compaction = (at: number, over: Partial<SessionCompaction> = {}): SessionCompaction => ({ at, by: 'agent', mod: null, tokensBefore: 412_000, tokensAfter: 61_000, modelBefore: 'claude-opus-5-6', modelAfter: 'claude-opus-5-6', asked: null, note: '', next: null, files: [], ...over })
const compactions = (now: number): SessionCompaction[] => [
  compaction(now - 26 * HOUR, { by: 'unknown', tokensBefore: 298_000, tokensAfter: null, modelAfter: null }),
  compaction(now - 5 * HOUR, { by: 'person', tokensBefore: 356_000, tokensAfter: 58_000, note: 'Keep the refund rules.' }),
  compaction(now - 95 * MIN, {
    modelAfter: 'claude-haiku-5-5',
    asked: { model: 'haiku', reason: 'what is left is thirty renames' },
    note: 'Decided with the person: three parts, the first one today, no fee line when the fee is zero.\nThe last part takes the rounding, so the total always matches the order (splitAmount in src/payment/split.ts).\nRefund of a partial payment: refund the parts already paid, cancel the others. Not written yet.\nTests: 14 pass in tests/payment, the refund cases are still missing.\nBranch pay-in-three-parts, pull request #128 open as a draft.\nReferences: issue #118 for the wording, docs/payments.md for the limits of the provider (3 to 4 parts, 2,000 at most).',
    next: 'Rename Instalment to Part in the thirty files the search listed, then run the payment tests.',
    files: ['/work/storefront/src/payment/split.ts', '/work/storefront/tests/payment/split.test.ts'],
  }),
]

export const posted = (now: number, over: Partial<SessionState> = {}): SessionState => ({
  workspace: 'w1',
  at: now,
  title: 'Pay in three parts',
  model: 'claude-opus-5-6',
  effort: 'high',
  turn: { isRunning: true, startedAt: now - 72_000, tool: 'Bash' },
  workMs: 51 * MIN,
  question: null,
  autoModel: autoModel(now),
  cache: { isKeptWarm: true, limitMs: 4 * HOUR, stopsAt: now + 238 * MIN, expiresAt: now + 41 * MIN + 18_000, ttl: '1h' },
  topics: topics(now),
  context: {
    percent: 38.2,
    tokens: 382_000,
    window: 1_000_000,
    categories: [
      { id: 'system_tools', name: 'System tools', tokens: 58_000, kind: 'used' },
      { id: 'mcp_tools', name: 'MCP tools', tokens: 41_000, kind: 'used' },
      { id: 'memory_files', name: 'Memory files', tokens: 21_000, kind: 'used' },
      { id: 'skills', name: 'Skills', tokens: 18_000, kind: 'used' },
      { id: 'messages', name: 'Messages', tokens: 244_000, kind: 'used' },
      { id: 'free_space', name: 'Free space', tokens: 618_000, kind: 'free' },
    ],
  },
  compactions: compactions(now),
  usage: { tokens: { input: 212_000, output: 96_000, cacheWrite: 1_100_000, cacheRead: 18_400_000 }, usd: 21.4 },
  quotas: null,
  places: [],
  temporary: { files: ['/tmp/scratch/split-check.py', '/tmp/scratch/orders.csv'], folders: ['/tmp/build-preview'] },
  coach: { blocking: [{ id: '1', title: 'Water the plants', since: '00:05', rule: 'timed' }], readAt: now - MIN, pausedUntil: null, isFree: false, block: 'timed', except: '@info' },
  reads: null,
  refusal: null,
  focus: 'unknown',
  focusedAt: null,
  ...over,
})

const job = (name: string, state: PlaceJob['state'], startedAt: number | null = null, ms: number | null = null): PlaceJob => ({ name, state, startedAt, finishedAt: startedAt !== null && ms !== null ? startedAt + ms : null })

export const place = (name: string, over: Partial<Place> = {}): Place => ({
  path: `/work/${name}`,
  name,
  branch: 'pay-in-three-parts',
  remote: `git@github.com:shop/${name}.git`,
  isCurrent: false,
  isWritten: true,
  staged: 0,
  modified: 0,
  untracked: 0,
  forge: 'github',
  repo: `shop/${name}`,
  pr: null,
  checks: null,
  status: 'ok',
  ...over,
})

export const pr = (over: Partial<PlacePr> = {}): PlacePr => ({ number: 131, title: 'Pay in three parts', state: 'open', isDraft: false, base: 'main', url: `https://github.com/shop/storefront/pull/${over.number ?? 131}`, head: 'a41f9c2', openedAt: null, updatedAt: null, closedAt: null, ...over })

export const pull = (name: string, over: Partial<SessionPull> = {}): SessionPull => ({ key: `shop/${name}@${over.branch ?? 'pay-in-three-parts'}`, name, repo: `shop/${name}`, forge: 'github', branch: 'pay-in-three-parts', pr: pr(), checks: null, status: 'ok', hasWorkspace: true, ...over })

const CHANGE_OF = { '+': 'added', '-': 'deleted', '>': 'renamed', '?': 'untracked' } as const
/** A file of a place, a mark before its path saying what became of it. */
const file = (marked: string, isStaged: boolean): PlaceFile => {
  const change = CHANGE_OF[marked[0] as keyof typeof CHANGE_OF]
  return { path: change ? marked.slice(1) : marked, change: change ?? 'modified', isStaged }
}

const places = (now: number): Place[] => {
  const start = now - 190_000
  return [
    place('storefront', {
      isCurrent: true,
      staged: 3,
      modified: 5,
      untracked: 1,
      files: [
        ...['+src/cart/schedule.ts', '+src/cart/schedule.test.ts', '>src/orders/instalments.ts'].map(f => file(f, true)),
        ...['src/cart/schedule.ts', 'src/checkout/PaymentStep.tsx', 'src/checkout/payment-step.css', 'src/orders/refund.ts', '-src/orders/legacy-split.ts', '?src/cart/rounding.ts'].map(f => file(f, false)),
      ],
      pr: pr(),
      checks: {
        state: 'running',
        startedAt: start,
        finishedAt: null,
        url: 'https://github.com/shop/storefront/actions/runs/1',
        jobs: [job('Lint', 'passed', start, 22_000), job('Unit tests', 'passed', start, 91_000), job('End-to-end', 'running', start), job('Windows build', 'pending')],
        moreJobs: 0,
      },
    }),
    place('price-library', { modified: 1, pr: pr({ number: 47, isDraft: true, url: 'https://github.com/shop/price-library/pull/47' }), checks: { state: 'passed', startedAt: start, finishedAt: start + 40_000, url: 'https://github.com/shop/price-library/actions/runs/2', jobs: [job('Unit tests', 'passed', start, 40_000)], moreJobs: 0 } }),
    place('emails', { status: 'signed_out', branches: ['pay-in-three-parts'] }),
    place('warehouse', {
      remote: 'https://dev.azure.com/shop/Logistics/_git/warehouse',
      forge: 'azure',
      repo: 'shop/logistics/warehouse',
      pr: pr({ number: 58, url: 'https://dev.azure.com/shop/Logistics/_git/warehouse/pullrequest/58' }),
      checks: { state: 'passed', startedAt: start, finishedAt: start + 103_000, url: 'https://dev.azure.com/shop/Logistics/_build/results?buildId=1881', jobs: [job('Warehouse-PR validation', 'passed', start, 103_000)], moreJobs: 0 },
    }),
    place('stock', { branches: ['pay-in-three-parts'], remote: 'git@ssh.dev.azure.com:v3/shop/Logistics/stock', forge: 'azure', repo: 'shop/logistics/stock', status: 'signed_out' }),
    place('catalogue', { branches: ['pay-in-three-parts'], remote: 'git@gitlab.com:shop/catalogue.git', forge: null, repo: null, status: 'elsewhere' }),
    place('notes', { branch: null, remote: null, forge: null, repo: null, status: null, files: [{ path: 'payment-wording.md', change: 'written', isStaged: false }] }),
    // Only read: it holds nothing of the session.
    place('docs-site', { isWritten: false, untracked: 2 }),
  ]
}

/** Five pull requests: one whose end-to-end test failed, one whose checks run, one on Azure DevOps, a draft, and one merged whose worktree is gone. */
export const pulls = (now: number): SessionPull[] => {
  const start = now - 6 * HOUR
  const [storefront, library, , warehouse] = places(now)
  return [
    pull('storefront', {
      pr: pr({ number: 128, title: 'Pay in three parts', openedAt: now - 2 * HOUR, updatedAt: now - 6 * MIN }),
      checks: {
        state: 'failed',
        startedAt: start,
        finishedAt: start + 246_000,
        url: 'https://github.com/shop/storefront/actions/runs/3',
        jobs: [
          { ...job('End-to-end', 'failed', start, 232_000), id: '301', url: 'https://github.com/shop/storefront/actions/runs/3/job/301' },
          { ...job('Windows build', 'failed', start, 246_000), id: '302', url: 'https://github.com/shop/storefront/actions/runs/3/job/302' },
          job('Lint', 'passed', start, 22_000),
          job('Unit tests', 'passed', start, 91_000),
        ],
        moreJobs: 0,
      },
    }),
    pull('storefront', { branch: 'address-postcode', pr: pr({ title: 'Accept an address without a postcode', openedAt: now - 38 * MIN, updatedAt: now - 4 * MIN }), checks: storefront!.checks }),
    pull('warehouse', { key: 'shop/logistics/warehouse@pay-in-three-parts', repo: 'shop/logistics/warehouse', forge: 'azure', pr: { ...warehouse!.pr!, title: 'Ship an order once its first part is paid', openedAt: now - HOUR }, checks: warehouse!.checks }),
    pull('price-library', { pr: { ...library!.pr!, title: 'Split a price into parts', openedAt: now - 26 * HOUR, updatedAt: now - 3 * HOUR }, checks: library!.checks }),
    pull('storefront', { branch: 'cart-rounding', hasWorkspace: false, pr: pr({ number: 125, title: 'Round prices the same way in the cart', state: 'merged', openedAt: now - 50 * HOUR, closedAt: now - 26 * HOUR }), checks: { state: 'passed', startedAt: start, finishedAt: start + 88_000, url: null, jobs: [job('Unit tests', 'passed', start, 88_000)], moreJobs: 0 } }),
  ]
}

export const details = (now: number, over: Partial<PullDetails> = {}): PullDetails => {
  const web = 'https://github.com/shop/storefront/pull/128/files'
  return {
    description: [
      'The customer can split an order in three payments: the first today, the two others a month apart.',
      'When the total does not divide by three, the last part takes the rounding.',
      '## What changes',
      '- A new choice on the payment step, off by default.\n- `splitAmount` replaces the old split of orders, as [the design](https://example.com/design) says.\n- [x] A refund gives back the parts already paid\n- [ ] The invoice lists the three dates',
      '| Total | Parts |\n|---|---|\n| €100.00 | €33.33, €33.33, €33.34 |',
      '```sh\nnpm run e2e -- --grep "three parts"\n```',
    ].join('\n\n'),
    commits: [
      { sha: 'a41f9c2d00', title: 'Refund the parts already paid', body: 'Refunding an order in parts gives back what was paid, then cancels the parts to come.', at: now - 6 * MIN, url: 'https://github.com/shop/storefront/commit/a41f9c2d00' },
      { sha: '7be03d1a11', title: 'Give the rounding to the last part', body: '', at: now - 41 * MIN, url: 'https://github.com/shop/storefront/commit/7be03d1a11' },
      { sha: '3d10b77b22', title: 'Add the schedule of an order', body: '', at: now - 2 * HOUR, url: 'https://github.com/shop/storefront/commit/3d10b77b22' },
    ],
    commitCount: 3,
    files: [
      { path: 'src/cart/schedule.ts', change: 'added', added: 94, removed: 0, url: `${web}#1` },
      { path: 'src/checkout/PaymentStep.tsx', change: 'modified', added: 58, removed: 17, url: `${web}#2` },
      { path: 'src/orders/instalments.ts', change: 'renamed', added: 9, removed: 3, url: `${web}#3` },
      { path: 'src/orders/legacy-split.ts', change: 'deleted', added: 0, removed: 60, url: `${web}#4` },
    ],
    fileCount: 4,
    added: 161,
    removed: 80,
    errors: { 301: [{ message: 'Expected 3 payment parts, received 2', path: 'tests/e2e/payment.spec.ts', line: 48, url: 'https://github.com/shop/storefront/blob/a41f9c2/tests/e2e/payment.spec.ts#L48' }], 302: [] },
    ...over,
  }
}

export const log = (over: Partial<PullLog> = {}): PullLog => ({
  step: 'Run npm run e2e',
  lines: ['Running 48 tests using 4 workers', '  46 passed, 1 skipped', '  1) tests/e2e/payment.spec.ts:48 › shows the three parts of the total', '', '    Error: expect(locator).toHaveCount(expected)', '', '    Locator:  getByTestId("payment-part")', '    Expected: 3', '    Received: 2', '', '    > 48 |   await expect(page.getByTestId("payment-part")).toHaveCount(3)', '', '  1 failed', 'Error: Process completed with exit code 1.'],
  total: 1835,
  ...over,
})

export const choiceOf = (now: number, over: Partial<SessionChoice> = {}): SessionChoice => ({ sessionId: 's1', title: 'Pay in three parts', workspace: 'pay-in-three-parts', project: 'storefront', agentState: 'working', background: [], stateStartedAt: now - 72_000, activeAt: now, focus: null, focusedAt: null, ...over })

export const view = (now: number, over: Partial<SessionView> = {}): SessionView => ({
  ...choiceOf(now),
  terminalId: 't1',
  isEnded: false,
  state: posted(now),
  receivedAt: now,
  resources: { cpu: 6.2, memoryMib: 1434, processes: 7 },
  places: places(now),
  pulls: pulls(now),
  unfound: null,
  awaited: { 'shop/emails#125': { pr: pr({ number: 125, url: 'https://github.com/shop/emails/pull/125' }), checks: null, status: 'ok' } },
  isManual: false,
  ...over,
})

const work: Work = {
  title: 'Pay in three parts, everywhere',
  repo: 'shop/roadmap',
  number: 12,
  url: 'https://github.com/shop/roadmap/issues/12',
  state: 'progress',
  children: [
    { title: 'Checkout: pay in three parts', repo: 'shop/storefront', number: 128, url: 'https://github.com/shop/storefront/issues/128', state: 'progress' },
    { title: 'Split a price into parts', repo: 'shop/price-library', number: 31, url: 'https://github.com/shop/price-library/issues/31', state: 'done' },
    { title: 'Guide of the new payment', repo: 'shop/docs-site', number: 90, url: 'https://github.com/shop/docs-site/issues/90', state: 'todo' },
  ],
}

export const machine = (diskUsed: number): Machine => ({
  cpu: { usage: 24, cores: [62, 48, 31, 22, 18, 71, 12, 9, 24, 33, 15, 8, 41, 27, 6, 11, 19, 5, 13, 22], temp_c: 61, load: [4.1, 3.6, 2.9] },
  memory: { total_mib: 64_512, available_mib: 25_300, swap_total_mib: 8192, swap_used_mib: 920 },
  gpus: [{ id: 'g0', name: 'Integrated graphics', usage: 8, temp_c: 52, vram_used_mib: 1229, vram_total_mib: 4096, gtt_used_mib: 2150, gtt_total_mib: 31_744 }],
  disks: [{ name: 'nvme0n1', temp_c: 45, read_kib_s: 1843, write_kib_s: 6349 }],
  filesystems: [
    { mount: '/', total_mib: 968_704, available_mib: Math.round(968_704 * (1 - diskUsed)) },
    { mount: '/data', total_mib: 3_774_874, available_mib: 2_621_440 },
  ],
  network: {
    interfaces: [{ name: 'wlan0', kind: 'wifi', link: 'up', rx_kib_s: 2458, tx_kib_s: 310, wifi: { signal_dbm: -52, rx_mbit_s: 1201, tx_mbit_s: 1201 } }],
    probes: { gateway: { rtt_ms: 3, loss: 0 }, internet: { rtt_ms: 14, loss: 0 } },
  },
  pressure: { cpu: { some: 0.4 }, memory: { some: 0 }, io: { some: 0.2 } },
})

export const series = (now: number): Series => {
  const n = 120
  const wave = (value: number, by: number, turn: number) => Array.from({ length: n }, (_, i) => Math.round((i === n - 1 ? value : value + by * Math.sin(i * 0.2 + turn) * Math.cos(i * 0.07)) * 10) / 10)
  return { at: Array.from({ length: n }, (_, i) => now - (n - 1 - i) * 5000), cpu: wave(24, 9, 0), ram: wave(61, 1.2, 1), gpu: wave(8, 4, 2), ping: wave(14, 5, 3).map((v, i) => (i > 40 && i < 46 ? null : v)), disk: wave(8192, 3000, 4) }
}

const attention = (now: number): Attention[] => [
  { id: 'question:s2', kind: 'question', sessionId: 's2', title: 'Which languages should the index cover?', detail: 'search-index', at: now - 4 * MIN, topic: null, url: null, pull: null },
  {
    id: 'approval:s1:1', kind: 'approval', sessionId: 's1', title: 'Send the refund wording to the support channel', detail: 'storefront', at: now - 9 * MIN, topic: null, url: null, pull: null,
    approval: {
      id: 1,
      action: 'Send the refund wording to the support channel',
      target: 'Support channel',
      reason: 'voice',
      ifRefused: 'The team keeps the old wording.',
      links: [{ kind: 'file', path: '/work/storefront/docs/drafts/refund-message.md' }, { kind: 'url', url: 'https://example.com/help/refunds' }],
      state: 'pending',
      updatedAt: now - 9 * MIN,
    },
  },
  {
    id: 'approval:s2:1', kind: 'approval', sessionId: 's2', title: 'Delete the old index', detail: 'search-index', at: now - 3 * MIN, topic: null, url: null, pull: null,
    approval: { id: 1, action: 'Delete the old index', target: 'products_v1', reason: 'loss', ifRefused: 'It keeps its disk space.', links: [], state: 'correcting', updatedAt: now - 3 * MIN },
  },
  { id: 'checks:shop/storefront:pay-in-three-parts', kind: 'checks', sessionId: 's1', title: 'End-to-end and 1 more failed on #128', detail: 'pay-in-three-parts', at: now - 3 * MIN, topic: null, pull: 'shop/storefront@pay-in-three-parts', url: 'https://github.com/shop/storefront/actions/runs/3' },
  { id: 'checks:s2', kind: 'checks', sessionId: 's2', title: 'Lint failed on #66', detail: 'search-index', at: now - 2 * MIN, topic: null, pull: null, url: 'https://github.com/shop/search-index/actions/runs/3' },
  { id: 'topic:s1:wording', kind: 'topic', sessionId: 's1', title: 'Wording of the payment step', detail: '3 answers awaited · storefront', at: now - 6 * MIN, topic: 'Wording of the payment step', url: null, pull: null },
  { id: 'topic:s1:address', kind: 'topic', sessionId: 's1', title: 'Address form crash', detail: '1 answer awaited · storefront', at: now - 5 * MIN, topic: 'Address form crash', url: null, pull: null },
]

const article = (id: string, title: string, section: string, isFirst = false, isRead = false) => ({ id, title, section, isFirst, isRead })

const reports = [
  {
    week: '2026-W52',
    url: 'https://example.com/reads/52',
    headline: 'Why tests turn flaky, and what the compiler does with your loops',
    articles: [
      article('a1', 'A field guide to flaky tests', 'Testing', true),
      article('a2', 'How compilers schedule instructions', 'Systems', true),
      article('a3', 'Reading a flame graph', 'Testing'),
      article('a4', 'A short history of file watchers', 'Systems', false, true),
      article('a5', 'What changed in the CSS specs this month', 'Web platform'),
    ],
  },
  { week: '2026-W51', url: 'https://example.com/reads/51', headline: 'Small databases that outgrow their server', articles: [article('b1', 'When one file is enough of a database', 'Data', true, true), article('b2', 'Indexes you will never use', 'Data')] },
  { week: '2026-W50', url: 'https://example.com/reads/50', headline: 'The cost of a dependency, measured over two years', articles: [article('c1', 'Two years of updates, counted', 'Tooling', true, true)] },
]

const samples = (from: number, to: number, percent: number) => Array.from({ length: 24 }, (_, i) => ({ at: from + ((to - from) * (i + 1)) / 25, percent: Math.round(percent * ((i + 1) / 25) * 10) / 10 }))

const task = (id: string, content: string, over: Partial<Task> = {}): Task => ({ id, content, priority: 1, labels: [], due: null, isRecurring: false, description: '', recurrence: null, projectId: 'inbox', sectionId: null, parentId: null, order: 0, ...over })

const todoist = (now: number): Todo => {
  const day = (by: number) => {
    const d = new Date(now + by * DAY)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  return {
    status: 'ok',
    tasks: [
      task('1', 'Water the plants', { due: `${day(0)}T00:05:00`, isRecurring: true, recurrence: 'every day at 0:05', projectId: 'home' }),
      task('2', 'Send the supplier the signed quote', { due: day(-2), priority: 4, projectId: 'admin', description: 'The signed copy is in the shared folder.' }),
      task('3', 'Return the library books', { due: day(-1), labels: ['errand'], projectId: 'home' }),
      task('4', 'Reply about the workshop date', { due: `${day(0)}T23:50:00`, priority: 3, projectId: 'admin' }),
      task('5', 'Read the release notes', { due: day(0), labels: ['info'] }),
      task('6', 'Book the train for the talk', { due: day(2), priority: 2, projectId: 'projects' }),
      task('7', 'Compare two backup tools', { priority: 2, labels: ['info'], projectId: 'projects' }),
      task('8', 'Sort the photos of the summer', { labels: ['flexible'], projectId: 'home' }),
      task('9', 'Write the talk outline', { priority: 3, description: 'Three parts, ten minutes each.', projectId: 'projects', sectionId: 'talk' }),
    ],
    tasksAt: now - MIN,
    projects: [
      { id: 'inbox', name: 'Inbox', color: '#808080', isInbox: true },
      { id: 'home', name: 'Home', color: '#2f9e8f', isInbox: false },
      { id: 'admin', name: 'Admin', color: '#c9a227', isInbox: false },
      { id: 'projects', name: 'Projects', color: '#4d8ff0', isInbox: false },
    ],
    sections: [
      { id: 'garden', projectId: 'home', name: 'Garden' },
      { id: 'talk', projectId: 'projects', name: 'Talk' },
    ],
    labels: [
      { name: 'flexible', color: '#a77be0' },
      { name: 'info', color: '#4d8ff0' },
      { name: 'errand', color: '#e07b9a' },
    ],
    moreTasks: 0,
  }
}

const busy = (now: number): Live => ({
  machine: machine(0.91),
  series: series(now),
  processes: [
    { name: 'Pay in three parts', kind: 'agent', sessionId: 's1', terminalId: 't1', cpu: 1.2, memoryMib: 434, count: 7, parts: [{ name: 'claude', cpu: 0.7, memoryMib: 312, count: 1 }, { name: 'node', cpu: 0.4, memoryMib: 90, count: 2 }, { name: 'git', cpu: 0.1, memoryMib: 32, count: 4 }] },
    { name: 'Browser', kind: 'app', sessionId: null, cpu: 5.4, memoryMib: 6210, count: 34, parts: [{ name: 'Renderer', cpu: 3.9, memoryMib: 4880, count: 32 }, { name: 'GPU process', cpu: 1.1, memoryMib: 790, count: 1 }, { name: 'Network service', cpu: 0.4, memoryMib: 540, count: 1 }] },
    { name: 'Database containers', kind: 'app', sessionId: null, cpu: 3.1, memoryMib: 2870, count: 9, parts: [{ name: 'postgres', cpu: 2.4, memoryMib: 1910, count: 8 }, { name: 'search engine', cpu: 0.7, memoryMib: 960, count: 1 }] },
    { name: 'Orca', kind: 'app', sessionId: null, cpu: 2.2, memoryMib: 1980, count: 12, parts: [{ name: 'Window', cpu: 1.3, memoryMib: 1120, count: 1 }, { name: 'Terminals', cpu: 0.6, memoryMib: 520, count: 8 }, { name: 'Plugins', cpu: 0.3, memoryMib: 340, count: 3 }] },
    { name: 'Compiler', kind: 'app', sessionId: null, cpu: 1.9, memoryMib: 800, count: 1, parts: [] },
    { name: 'Rebuild the search index', kind: 'agent', sessionId: 's2', terminalId: 't2', cpu: 0.3, memoryMib: 620, count: 2, parts: [{ name: 'claude', cpu: 0.2, memoryMib: 560, count: 1 }, { name: 'node', cpu: 0.1, memoryMib: 60, count: 1 }] },
    { name: 'Reorganise the guides', kind: 'agent', sessionId: 's3', terminalId: 't3', cpu: 0.1, memoryMib: 480, count: 1, parts: [] },
  ],
  quotas: { at: now - 2 * MIN, windows: [{ name: 'five_hour', percent: 42, resetsAt: now + 128 * MIN }, { name: 'seven_day', percent: 53, resetsAt: now + 1.8 * DAY }] },
  quotaHistory: { five_hour: samples(now + 128 * MIN - 5 * HOUR, now, 42), seven_day: samples(now + 1.8 * DAY - 7 * DAY, now, 53) },
  reads: { at: now, reports },
  work,
  attention: attention(now),
  sessions: [
    choiceOf(now),
    choiceOf(now, { sessionId: 's2', title: 'Rebuild the search index', workspace: 'main', project: 'search-index', agentState: 'blocked', stateStartedAt: now - 4 * MIN }),
    choiceOf(now, { sessionId: 's3', title: 'Reorganise the guides', workspace: 'main', project: 'docs-site', agentState: 'done', background: ['Preview of the guides', 'Log watch', 'Search index of the preview', 'Type check'], stateStartedAt: now - 26 * MIN }),
  ],
  session: view(now),
  sent: [{ taskId: '5', at: now - 20 * MIN, title: 'Pay in three parts', workspaceId: 'w1', terminalId: 't1', sessionId: 's1' }],
  inquiries: [
    { subject: { program: 'app:Database containers' }, question: 'Which of these containers can I stop?', state: 'answered' },
    { subject: { domain: 'net' }, question: 'Is the network healthy, and what limits it?', state: 'working' },
    { subject: { program: 'app:Orca' }, question: 'Why does Orca use so much memory, and what can I do about it?', state: 'blocked' },
  ],
})

/** `busy`: everything at once. `quiet`: nothing waits, a model is held, the quotas are old. `ended`: the session is gone. `bare`: a session that posts nothing. `paused`: the coach is. `first`: nothing yet. */
export const scene = (name: string, now = Date.now()): { live: Live; todo: Todo; answers: Record<string, unknown> } => {
  const live = busy(now)
  const answers = {
    'task.targets': {
      agents: live.sessions.map((s, i) => ({ terminalId: `t${i + 1}`, title: s.title, agent: 'claude', state: s.agentState, stateStartedAt: s.stateStartedAt })),
      types: [{ id: 'claude', name: 'Claude' }],
      projects: [{ id: 'p1', name: 'storefront', isHere: true }, { id: 'p2', name: 'docs-site', isHere: false }],
      isHere: true,
    },
    'task.send': { ok: true, reason: null },
    'machine.ask': { ok: true, reason: null },
    'pull.read': ({ key }: { key: string }) => ({ details: key.includes('/warehouse@') ? details(now, { files: details(now).files.map(f => ({ ...f, added: null, removed: null })), added: null, removed: null, errors: {} }) : details(now), status: 'ok' }),
    'pull.log': ({ job }: { job: string }) => ({ log: job === '302' ? log({ step: 'Run npm run build', lines: ['> storefront@4.2.0 build', '> vite build', '', 'src/checkout/PaymentStep.tsx(61,9): error TS2322: Type "string" is not assignable to type "number".', 'Error: Process completed with exit code 2.'], total: 5 }) : log() }),
  }
  const todo = todoist(now)
  if (name === 'first') return { live: { ...EMPTY_LIVE, machine: machine(0.72), series: series(now), processes: live.processes!.filter(p => p.kind === 'app') }, todo: { ...EMPTY_TODO }, answers }
  if (name === 'bare') return { live: { ...live, work: null, sent: [], attention: [], quotas: null, reads: null, session: view(now, { state: null }) }, todo, answers }
  if (name === 'ended') return { live: { ...live, attention: [], session: view(now, { isEnded: true }) }, todo, answers }
  if (name === 'paused') return { live: { ...live, session: view(now, { state: posted(now, { coach: { ...posted(now).coach!, pausedUntil: now + 25 * MIN } }) }) }, todo, answers }
  if (name !== 'quiet') return { live, todo, answers }
  const state = posted(now, {
    turn: { isRunning: false, startedAt: null, tool: null },
    topics: topics(now).filter(t => !t.asks.length),
    autoModel: autoModel(now, { agents: [], pick: { model: 'haiku', effort: 'low', reason: 'Moving pages is mechanical.', size: 'small' }, held: { wanted: 'haiku', reason: '208k tokens in context, over the 40k a switch allows', tokens: 208_000, limit: 40_000 } }),
    cache: { isKeptWarm: false, limitMs: null, stopsAt: null, expiresAt: now + 5 * MIN, ttl: '1h' },
  })
  return {
    live: {
      ...live,
      machine: machine(0.72),
      attention: [],
      work: { ...work, title: 'Index the archived products', number: 64, children: [] },
      quotas: { at: now - 3 * HOUR, windows: [{ name: 'five_hour', percent: 82, resetsAt: now - 40 * MIN }, { name: 'seven_day', percent: 74, resetsAt: now + 4 * DAY }] },
      sessions: live.sessions.map(s => ({ ...s, agentState: 'done' })),
      session: view(now, { agentState: 'done', stateStartedAt: now - 26 * MIN, state }),
    },
    todo,
    answers,
  }
}
