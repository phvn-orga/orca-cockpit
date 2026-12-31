// The contract of the local HTTP API between the Orca worker, which serves
// it, and each Claude Code session running in an Orca workspace, its clients.
//
// This file exists twice, byte for byte: orca/src/api.ts, which the Orca
// plugin loads, and plugin/hooks/api.ts, which the Claude Code plugin loads. Neither side can import outside its own folder, and neither
// has a build step. Change both together: the CI compares them and fails when
// they differ. It imports nothing, so that it loads on both sides.
//
// The worker listens on 127.0.0.1, on a free port, and writes where to an
// address file only the user can read (mode 0600). A session reads that file,
// posts its whole state whenever it changes, and holds one long poll open for
// the actions the panel asks of it, which it runs through its own code before
// posting its new state. Outside Orca no session reads the file.
//
//   POST   /v1/sessions/{id}          body: SessionState      -> 204
//   GET    /v1/sessions/{id}/actions  long poll               -> 200 ActionsReply
//   DELETE /v1/sessions/{id}          the session ended       -> 204
//   GET    /v1/hello?nonce={hex}      no token                -> 200 HelloReply
//
// The address file outlives a worker that was killed, and another program may
// then hold its port. So a session first asks /v1/hello with a random nonce,
// and sends its token and its state only to what answers `proofOf` both.
//
// Every other request carries TOKEN_HEADER, the address file's token, and
// VERSION_HEADER, the sender's API_VERSION. The worker answers 401 to a wrong
// token and 426 to another version, and a session leaves alone an address
// file of another version: an unknown version is refused, never guessed at.

/**
 * Raised by any change an older reader would misread: a field renamed,
 * removed or given another meaning, a route changed. Adding an optional field
 * or an action an older session answers with nothing does not raise it.
 */
export const API_VERSION = 1

/** The only address the worker binds. */
export const API_HOST = '127.0.0.1'

export const TOKEN_HEADER = 'x-orca-cockpit-token'
export const VERSION_HEADER = 'x-orca-cockpit-api'

export const STATUS = { ok: 200, done: 204, invalid: 400, unauthorized: 401, unknown: 404, version: 426 } as const

/** How long the worker holds an actions poll open before answering with none (ms); the session's request times out later. */
export const POLL_MS = 25_000
export const POLL_TIMEOUT_MS = 35_000

/** What the worker writes once it listens, and removes when it stops. */
export type Address = { version: number; port: number; token: string }

/** Where the address file is, under the home folder. XDG_CACHE_HOME is not followed: Orca does not hand it to its plugins, so the two sides would look in different places. */
export const addressPath = (home: string): string => `${home}/.cache/orca-cockpit/api.json`

/** The address a file's text holds, or null when it is not one this version speaks to. */
export const addressFrom = (text: string): Address | null => {
  try {
    const a = JSON.parse(text)
    if (a?.version !== API_VERSION || !Number.isInteger(a.port) || a.port < 1 || a.port > 65535) return null
    if (typeof a.token !== 'string' || a.token === '') return null
    return { version: a.version, port: a.port, token: a.token }
  } catch {
    return null
  }
}

export const baseUrl = (a: Address): string => `http://${API_HOST}:${a.port}`
export const sessionPath = (sessionId: string): string => `/v1/sessions/${encodeURIComponent(sessionId)}`
/** `nonce` in hexadecimal, 32 to 128 digits, new at each request. */
export const helloPath = (nonce: string): string => `/v1/hello?nonce=${nonce}`
export const actionsPath = (sessionId: string): string => `${sessionPath(sessionId)}/actions`

export const headersFor = (a: Address): Record<string, string> => ({
  [TOKEN_HEADER]: a.token,
  [VERSION_HEADER]: String(API_VERSION),
  'content-type': 'application/json',
})

export type Route = { name: 'state' | 'actions' | 'end'; sessionId: string } | { name: 'hello'; nonce: string }

export type HelloReply = { proof: string }

/**
 * What only a holder of the token can answer to a nonce: its HMAC-SHA-256
 * under the token, in hexadecimal. Built from digests, the only part of
 * `crypto.subtle` a Claude Code mod has.
 */
export const proofOf = async (token: string, nonce: string): Promise<string> => {
  const bytes = (text: string) => new TextEncoder().encode(text)
  const sha256 = async (...parts: Uint8Array[]) => new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(parts.flatMap(p => [...p]))))
  const given = bytes(token)
  const key = new Uint8Array(64)
  key.set(given.length > key.length ? await sha256(given) : given)
  const inner = await sha256(key.map(b => b ^ 0x36), bytes(nonce))
  const signed = await sha256(key.map(b => b ^ 0x5c), inner)
  return [...signed].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** The route a request names, or null. `path` may carry a query string, which is ignored. */
export const routeOf = (method: string, path: string): Route | null => {
  const hello = /^\/v1\/hello\?nonce=([0-9a-f]{32,128})$/.exec(path)
  if (hello) return method.toUpperCase() === 'GET' ? { name: 'hello', nonce: hello[1] as string } : null
  const m = /^\/v1\/sessions\/([^/?#]+)(\/actions)?(?:[?#].*)?$/.exec(path)
  if (!m) return null
  let sessionId: string
  try {
    sessionId = decodeURIComponent(m[1] as string)
  } catch {
    return null
  }
  const verb = method.toUpperCase()
  if (m[2]) return verb === 'GET' ? { name: 'actions', sessionId } : null
  if (verb === 'POST') return { name: 'state', sessionId }
  return verb === 'DELETE' ? { name: 'end', sessionId } : null
}

export const MODELS = ['haiku', 'sonnet', 'opus', 'fable'] as const
export type ModelName = (typeof MODELS)[number]
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type Effort = (typeof EFFORTS)[number]

/** Where the main thread's model comes from: the classifier, the person's pin, or a `#<model>` prefix for one prompt. */
export type ModelSource = 'auto' | 'pin' | 'once'

/** How big the work is, the first thing the classifier judges. */
export type WorkSize = 'small' | 'medium' | 'large'

/**
 * The classifier's last decision for the main thread: the model the work
 * calls for, and the effort for the model that runs. A session older than
 * the typed decision sends neither `size` nor `effortReason`.
 */
export type SessionPick = {
  model: ModelName
  effort: Effort
  /** Why this model; also why this effort when `effortReason` is absent. */
  reason: string
  size?: WorkSize
  /** Why this effort, on the model that runs. */
  effortReason?: string
}

/** The classifier wanted `wanted`, and the tokens in context kept the current model. */
export type SessionHeld = {
  wanted: ModelName
  /** Why, in words for the person: `346k tokens in context, over the 40k a switch allows`. */
  reason: string
  /** The context a switch would write again, and the most a switch allows. */
  tokens: number
  limit: number
}

/** One past decision of the classifier, as the session's history keeps it. */
export type SessionDecision = {
  at: number
  size: WorkSize
  /** The model the classifier wanted, and the family of the one the turn ran on. */
  wanted: ModelName
  kept: ModelName
  /** Why `kept` is not `wanted`; null when they match. */
  heldReason: string | null
  /** The effort, picked for `kept`. */
  effort: Effort
  modelReason: string
  effortReason: string
  /** Who chose `kept`: the classifier, the person's pin, or a `#<model>` prefix. */
  source: ModelSource
}

/** Who chose a subagent's model: the classifier, the workflow script that started it, its definition, the Agent call, its parent (a fork, or nothing set), or its first run (a resumed one). */
export type AgentSource = 'classifier' | 'workflow' | 'definition' | 'call' | 'parent' | 'resumed'

/** A subagent the session started: what it runs on, who chose it and why. */
export type SessionAgent = {
  id: string
  /** The Agent call's short description, and the agent type. */
  description: string
  subagentType: string
  /** What its requests go out with once its first request settled it; null until known. */
  model: string | null
  effort: string | null
  source: AgentSource
  /** Why, in words: the classifier's reason, or what chose in its place. */
  reason: string
  /** When it was started (ms). */
  at: number
  /** When it ended (ms), null while it runs. */
  endedAt: number | null
  /** The tokens in its context at its last reading, null until known. */
  tokens: number | null
}

export type SessionAutoModel = {
  /** The model the person pinned for the session, null while the classifier chooses. Only the model pins, never the effort. */
  pin: ModelName | null
  /** The classifier is choosing now. */
  isPicking: boolean
  /** The classifier's last pick, null before the first. */
  pick: SessionPick | null
  /** What the main thread's requests go out with, null before the first. */
  applied: { model: string; effort: string | null; source: ModelSource } | null
  /** Set while a model is held, null otherwise. */
  held: SessionHeld | null
  /** The last decisions, oldest first, held to a bound by the session. */
  history: SessionDecision[]
  /** The subagents started in the conversation, oldest first. */
  agents: SessionAgent[]
  /** What the classifier cost in the conversation, at list price. */
  spent: { calls: number; failures: number; usd: number }
}

/**
 * What a `waiting` topic waits on, by kind. `ci` and `review` name the pull
 * request, so the panel shows its state; `agents` stands for the session's
 * running subagents; `run` links to a run elsewhere; `approval` names a request
 * of the session's `approvals`; `other` is in words only.
 */
export type TopicWait =
  | { kind: 'ci' | 'review'; repo: string; pr: number }
  | { kind: 'agents' }
  | { kind: 'run'; url: string }
  | { kind: 'approval'; request: number }
  | { kind: 'other' }

/** What the person answers to one question of a topic: the question as they read it, and their text. */
export type TopicAnswer = { step: string; question: string; text: string }

/** A topic of the conversation, as the topics mod publishes it. */
export type SessionTopic = {
  label: string
  /** `awaiting`: on the person; `waiting`: on something outside, in words in `waitingOn` and by kind in `wait`. */
  state: 'active' | 'awaiting' | 'waiting' | 'done'
  /** The steps done, oldest first. */
  history: string[]
  /** The steps that remain for the agent, the next one first. */
  next: string[]
  /** The steps that wait for the person's answer, each with its question; empty when none, whatever the state. */
  asks: { step: string; question: string }[]
  /** The model and effort the remaining work calls for. */
  model: ModelName
  effort: Effort
  waitingOn: string | null
  wait: TopicWait | null
  /** The person's replies the agent has yet to take into account, oldest first; `readAt` is null until it reads one. Absent without any, and from a topics mod that does not tell of them. */
  replies?: { text: string; at: number; readAt: number | null }[]
  /**
   * The person's answers to single questions, kept as the replies are: the
   * question of `asks` with the same `step` is answered. Empty without any;
   * absent when the topics mod, or the session, takes whole replies only.
   */
  answers?: (TopicAnswer & { at: number; readAt: number | null })[]
  updatedAt: number
}

/** Something to read before answering a request: a file, or a page. */
export type ApprovalLink = { kind: 'file'; path: string } | { kind: 'url'; url: string }

/** A request for the person's approval that waits, as the approvals mod publishes it. */
export type SessionApproval = {
  id: number
  action: string
  target: string
  reason: 'decision' | 'voice' | 'exposure' | 'loss' | 'result'
  ifRefused: string
  links: ApprovalLink[]
  /** `correcting`: a correction was sent, and it cannot be approved until the agent updates it. */
  state: 'pending' | 'correcting'
  updatedAt: number
}

/** One row of the context breakdown, as `$.session.usage({ breakdown: 'summary' })` gives it. */
export type ContextCategory = {
  /** `system_prompt`, `system_tools`, `mcp_tools`, `memory_files`, `skills`, `messages`, `free_space` among others; absent when the engine sends none. */
  id?: string
  name: string
  tokens: number
  /** `used` fills the window, `free` is what is left, `buffer` the compaction reserve, `deferred` counts outside the window. */
  kind: 'used' | 'free' | 'buffer' | 'deferred'
}

export type SessionContext = {
  /** Fill, 0 to 100, its tokens and the window they are measured against. */
  percent: number | null
  tokens: number | null
  window: number | null
  /** Empty until the breakdown was read. */
  categories: ContextCategory[]
}

/** One compaction of the conversation, as the context-guard mod recorded it. */
export type SessionCompaction = {
  /** When it ended (ms). */
  at: number
  /** Who asked: the agent, the person with `/compact`, another mod, Claude Code by itself, or nobody heard. */
  by: 'agent' | 'person' | 'mod' | 'engine' | 'unknown'
  /** The mod's name, when `by` is `mod`. */
  mod: string | null
  /** Tokens in context at the last response before it and at the first one after; null when not measured, or not yet. */
  tokensBefore: number | null
  tokensAfter: number | null
  /** The model of those two responses. */
  modelBefore: string | null
  modelAfter: string | null
  /** The model asked for to go on with, and why. */
  asked: { model: ModelName; reason: string } | null
  /** What the summary was told to keep; empty for nothing. */
  note: string
  /** What the agent had left to do at once. */
  next: string | null
  /** The files the turn that asked for it wrote, by their whole paths. */
  files: string[]
}

/** The tokens of every request of the conversation, null when some were made before they were counted, and their cost at list price. */
export type SessionUsage = { tokens: { input: number; output: number; cacheWrite: number; cacheRead: number } | null; usd: number | null }

/** The main thread's prompt cache and keep-warm, as the cache-keeper mod publishes them. */
export type SessionCache = {
  isKeptWarm: boolean
  /** How long keep-warm runs after the person's last message (ms), and when it stops (ms); null without a limit and while off. */
  limitMs: number | null
  stopsAt: number | null
  /** When the cache expires (ms), null when nothing is cached. */
  expiresAt: number | null
  ttl: '5m' | '1h' | null
}

/** One usage window of the Claude account: `five_hour`, `seven_day`, as the engine names it. `resetsAt` in ms. */
export type QuotaWindow = { name: string; percent: number; resetsAt: number | null }

/** What became of a file; `written` is one the session wrote where no git tells. */
export type FileChange = 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked' | 'written'

/** A file of a place, its path relative to it. One both staged and modified since is listed twice. A path ending with `/` is a new folder git does not look into. */
export type PlaceFile = { path: string; change: FileChange; isStaged: boolean }

/** How many files of a place are listed of each kind: staged, modified, untracked, written. */
export const MAX_FILES = 50

/** The branches kept of a place. */
export const MAX_BRANCHES = 10

/** A git worktree, or a folder outside git, the session works in. */
export type SessionPlace = {
  path: string
  /** The repository's name, or the folder's own. */
  name: string
  branch: string | null
  /** The `origin` remote's URL, credentials taken out; null without one. */
  remote: string | null
  /** The session's directory is there now. */
  isCurrent: boolean
  /** The session wrote there, rather than only read. */
  isWritten: boolean
  /** How many files; the three are null together when git never said, which is not the same as no change. */
  staged: number | null
  modified: number | null
  untracked: number | null
  /** The files counted above, staged first, at most `MAX_FILES` of each kind; outside git, those the session wrote. Absent from an older session. */
  files?: PlaceFile[]
  /** The branches the session committed on there, the last one first, at most `MAX_BRANCHES`, whether they are still checked out or not. Absent outside git, and from an older session. */
  branches?: string[]
}

/** What the session wrote in temporary folders outside git, which are no place to show. */
export type SessionTemporary = {
  /** Absolute paths, the last written first. */
  files: string[]
  /** The folders written in with no file known. */
  folders: string[]
}

/** The coach mod: what blocks, and its two settings as written. */
export type SessionCoach = {
  /** `id` is the task source's own; `since` is `HH:MM`, null when it blocks all day; `rule` the line of `block` that matched. */
  blocking: { id: string; title: string; since: string | null; rule: string }[]
  /** When its tasks were last read (ms). */
  readAt: number | null
  pausedUntil: number | null
  /** This conversation is never stopped. */
  isFree: boolean
  block: string
  except: string
}

export type ReadArticle = { id: string; title: string; section: string; isFirst: boolean; isRead: boolean }

/** A weekly reading report of the session's claude.ai account, which the worker cannot read itself. */
export type ReadReport = { week: string; url: string; headline: string; articles: ReadArticle[] }

/** `unknown` where the terminal does not say, has not said yet (it tells of changes only), or there is none. */
export type TerminalFocus = 'focused' | 'blurred' | 'unknown'

/** The panel's last action that was refused, and why, in words for the person. */
export type SessionRefusal = {
  at: number
  action: Action['type']
  reason: string
  /** The topic of a refused `reply`. The refusal can come long after the action: a reply waits for the running turn to end. */
  topic?: string
  /** The text of a refused `reply`, to give back. */
  text?: string
  /** The answers of a refused `reply` that had some, each to give back to its question. */
  answers?: TopicAnswer[]
  /** The request of a refused `approval`. */
  request?: number
}

/**
 * Everything a session tells the worker, whole at each post: the worker keeps
 * the last one and never merges. A part the session cannot give is null.
 */
export type SessionState = {
  /** The Orca workspace the session runs in (ORCA_WORKSPACE_ID). */
  workspace: string
  /** The session's clock when it built this state (ms). */
  at: number
  title: string | null
  model: string | null
  effort: string | null
  /** The main thread's turn: when the running one started, and the tool it runs now (null while it thinks). Null when the session cannot tell. */
  turn: { isRunning: boolean; startedAt: number | null; tool: string | null } | null
  /** The background tasks still running, by name, once Claude has nothing else under way: the session waits for the person. Empty while Claude or a subagent works; absent from an older session. */
  background?: string[]
  /** When the main thread's last turn ended (ms); null while one runs or when the session cannot tell. Absent from an older session. */
  idleAt?: number | null
  /** Claude's working time over the finished turns of the main thread (ms); `turn.startedAt` gives the running one's. */
  workMs: number
  /** The question a dialog of the session asks the person now, in words; null when none is open. */
  question: { text: string; at: number } | null
  autoModel: SessionAutoModel | null
  cache: SessionCache | null
  topics: SessionTopic[]
  /** The requests that wait; absent from an older session. */
  approvals?: SessionApproval[]
  context: SessionContext
  /** Oldest first, those before a resume included; absent from an older session. */
  compactions?: SessionCompaction[]
  usage: SessionUsage | null
  /** The account's windows as the session's last answer gave them; `at` is when (ms). */
  quotas: { at: number; windows: QuotaWindow[] } | null
  /** The one the session is in first, then the last worked in. */
  places: SessionPlace[]
  /** Absent from an older session. */
  temporary?: SessionTemporary
  coach: SessionCoach | null
  /** Null until the reports were read; `at` is when (ms). */
  reads: { at: number; reports: ReadReport[] } | null
  refusal: SessionRefusal | null
  /** Whether the session's terminal has the focus, as the engine says it. */
  focus: TerminalFocus
  /** When the terminal last gained the focus, on the session's clock (ms); null while the session cannot tell. */
  focusedAt: number | null
}

/** What the panel asks of a session. Each is run once, through the mod it belongs to; one that is refused shows in `SessionState.refusal`. */
export type Action =
  /** Pins the main thread's model for the session. */
  | { type: 'pin'; model: ModelName }
  /** Hands the model back to the classifier. */
  | { type: 'auto' }
  /** `limit` as `/cache-keeper` takes it (`30m`, `4h`, `always`); null for the mod's default. */
  | { type: 'keepWarm'; isOn: boolean; limit: string | null }
  /** Has the classifier read the last prompt again. */
  | { type: 'askAgain' }
  /** Stops following a place until the session writes in it again. */
  | { type: 'closePlace'; path: string }
  /** Answers a topic: a prompt that names it, as the topics mod sends it. */
  | { type: 'reply'; topic: string; text: string }
  /** Answers some questions of a topic in one prompt, on a topic that has `answers`. */
  | { type: 'reply'; topic: string; answers: TopicAnswer[] }
  /** Answers a request, as the approvals mod takes it; `updatedAt` is the request's as the person read it. */
  | { type: 'approval'; id: number; answer: 'approve' | 'correct' | 'refuse'; text: string | null; updatedAt: number }
  /** A task changed in the panel: the coach reads its tasks again. */
  | { type: 'coachRefresh' }
  /** Writes one of the coach's settings, as `/config` does. */
  | { type: 'coachSet'; key: 'block' | 'except'; value: string }
  /** `/coach pause <length>`, or `/coach resume` with null. */
  | { type: 'coachPause'; length: string | null }

/** The answer to an actions poll: the actions queued since the last one, oldest first, each delivered once; none when the poll timed out. */
export type ActionsReply = { actions: Action[] }

export const isModel = (v: unknown): v is ModelName => typeof v === 'string' && (MODELS as readonly string[]).includes(v)

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

const isAnswer = (v: unknown): v is TopicAnswer => {
  const a = v as Partial<TopicAnswer> | null
  return typeof a === 'object' && a !== null && isText(a.step) && typeof a.question === 'string' && isText(a.text)
}

/** The action `v` holds, or null: one of another version, or malformed, is dropped rather than run. */
export const actionFrom = (v: unknown): Action | null => {
  if (typeof v !== 'object' || v === null) return null
  const a = v as Record<string, unknown>
  switch (a.type) {
    case 'auto':
    case 'askAgain':
    case 'coachRefresh':
      return { type: a.type }
    case 'pin':
      return isModel(a.model) ? { type: 'pin', model: a.model } : null
    case 'keepWarm':
      return typeof a.isOn === 'boolean' ? { type: 'keepWarm', isOn: a.isOn, limit: isText(a.limit) ? a.limit : null } : null
    case 'closePlace':
      return isText(a.path) ? { type: 'closePlace', path: a.path } : null
    case 'reply':
      if (!isText(a.topic)) return null
      if (a.answers === undefined) return isText(a.text) ? { type: 'reply', topic: a.topic, text: a.text } : null
      if (!Array.isArray(a.answers) || !a.answers.length || !a.answers.every(isAnswer)) return null
      return { type: 'reply', topic: a.topic, answers: a.answers.map(({ step, question, text }) => ({ step, question, text })) }
    case 'approval': {
      if (!Number.isInteger(a.id) || typeof a.updatedAt !== 'number') return null
      if (a.answer !== 'approve' && a.answer !== 'correct' && a.answer !== 'refuse') return null
      if (a.answer === 'correct' && !isText(a.text)) return null
      return { type: 'approval', id: a.id as number, answer: a.answer, text: isText(a.text) ? a.text : null, updatedAt: a.updatedAt }
    }
    case 'coachSet':
      return (a.key === 'block' || a.key === 'except') && typeof a.value === 'string' ? { type: 'coachSet', key: a.key, value: a.value } : null
    case 'coachPause':
      return a.length === null || isText(a.length) ? { type: 'coachPause', length: a.length } : null
    default:
      return null
  }
}

/** The actions a poll's answer holds; the ones this version does not know are left out. */
export const actionsFrom = (text: string): Action[] => {
  try {
    const list = JSON.parse(text)?.actions
    return Array.isArray(list) ? list.map(actionFrom).filter((a): a is Action => a !== null) : []
  } catch {
    return []
  }
}

/** Whether a posted body is a session's state, as far as the worker needs to keep it. */
export const isSessionState = (v: unknown): v is SessionState => {
  const s = v as Partial<SessionState> | null
  return (
    typeof s === 'object' &&
    s !== null &&
    typeof s.workspace === 'string' &&
    typeof s.at === 'number' &&
    Array.isArray(s.topics) &&
    typeof s.context === 'object' &&
    s.context !== null &&
    Array.isArray(s.places)
  )
}
