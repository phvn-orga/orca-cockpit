// The session's side of the worker's API (api.ts): the whole state posted
// when a part of it changes, and one long poll held open for what the panel
// asks. Nothing is sent until the worker wrote its address file and proved
// that it is the one listening there; a worker that stops answering is looked
// for again at the session's next change, never on a timer.

import type { EngineInterface, Timer } from 'claude-code'

import { run } from './actions'
import { POLL_TIMEOUT_MS, actionsFrom, actionsPath, addressFrom, addressPath, baseUrl, headersFor, helloPath, proofOf, sessionPath } from './api'
import type { Action, Address, SessionRefusal, TopicAnswer } from './api'
import { homeOf } from './session'
import { gather } from './state'

type $ = EngineInterface

/** How long a change waits for the ones that follow it before the state is posted (ms). */
export const DEBOUNCE_MS = 400
/** The same for what changes at every step of a subagent. */
export const SLOW_MS = 2_000
const REQUEST_TIMEOUT_MS = 5_000
/** The most a session's end waits for each of the two requests it may take to tell the worker: the end's hooks share one short bound. */
const END_TIMEOUT_MS = 500
/** With less than this for each, the worker is not told: it sees the agent leave Orca's list. */
const END_MIN_MS = 50
/** The worker holds a poll open: one answered empty sooner than this is not the worker's, and the polling stops. */
const MIN_POLL_MS = 1_000

/** The conversation the worker hears of, null outside Orca and between two. */
let session: { id: string; workspace: string } | null = null
let addressFile = ''
/** Where the worker listens, null until it proved to be there and after a request failed. */
let address: Address | null = null
/** The state last posted to `address`, its clock left out: the same is not posted twice. */
let posted: string | null = null
let poll: AbortController | null = null
let refusal: SessionRefusal | null = null
let waiting: { timer: Timer; ms: number } | null = null
let isPosting = false
let isPostingAgain = false
/** The worker took the last state: the panel shows this session. */
let isShown = false

export const isShownInPanel = (): boolean => isShown

/** Starts telling the worker of the conversation the session is in now. */
export async function open($: $, workspace: string): Promise<void> {
  addressFile = addressPath(await homeOf($))
  disconnect()
  refusal = null
  session = { id: await $.session.id(), workspace }
  // One the topics mod gave back as it entered the conversation, before this was heard.
  const refused = (await $.state.get({ plugin: 'topics', key: 'refusedReply' })).value
  if (refused) refusal ??= refusalOf(refused)
  changed($, 0)
}

/** Posts the state after `ms`, or sooner when a post is already due. Does nothing outside Orca. */
export function changed($: $, ms = DEBOUNCE_MS): void {
  if (session === null || (waiting !== null && waiting.ms <= ms)) return
  waiting?.timer.cancel()
  waiting = {
    ms,
    timer: $.clock.after(ms, () => {
      waiting = null
      void post($)
    }),
  }
}

/** The conversation is over, or the plugin turned off: the worker is told, within half of `remainingMs`. */
export async function close($: $, remainingMs: number): Promise<void> {
  if (session === null) return
  const { id } = session
  const known = address
  session = null
  waiting?.timer.cancel()
  waiting = null
  disconnect()
  const timeoutMs = Math.min(END_TIMEOUT_MS, Math.floor(remainingMs / 4))
  if (timeoutMs < END_MIN_MS) return
  try {
    // A session whose posts failed may have been known to the worker before it moved.
    const a = known ?? (await findWorker($, timeoutMs))
    if (a) await $.http.fetch(`${baseUrl(a)}${sessionPath(id)}`, { method: 'DELETE', headers: headersFor(a), timeoutMs, redirect: 'manual' })
  } catch {}
}

function disconnect(): void {
  address = null
  posted = null
  poll?.abort()
  poll = null
}

/** The address the file holds, once what listens there proved that it knows the token. Nothing of the session is sent before. */
async function findWorker($: $, timeoutMs: number): Promise<Address | null> {
  try {
    const a = addressFrom(String(await $.fs.read(addressFile)))
    if (a === null) return null
    const nonce = crypto.randomUUID().replaceAll('-', '')
    const r = await $.http.fetch(`${baseUrl(a)}${helloPath(nonce)}`, { timeoutMs, redirect: 'manual' })
    return r.ok && JSON.parse(r.text).proof === (await proofOf(a.token, nonce)) ? a : null
  } catch {
    return null
  }
}

/** Tells whether the panel shows this session; the band is drawn again when that changes. */
function setShown($: $, isIt: boolean): void {
  if (isShown === isIt) return
  isShown = isIt
  $.ui.invalidate('ui.render')
}

/** The worker no longer answers. */
function lose($: $): void {
  disconnect()
  setShown($, false)
}

async function connect($: $, id: string): Promise<Address | null> {
  const found = await findWorker($, REQUEST_TIMEOUT_MS)
  // Another conversation was entered meanwhile.
  if (session?.id !== id) return null
  if (found === null) {
    setShown($, false)
    return null
  }
  address = found
  posted = null
  poll = new AbortController()
  void listen($, found, id, poll)
  return found
}

/** One post at a time: a change during one posts again after it. */
async function post($: $): Promise<void> {
  isPostingAgain = true
  if (isPosting) return
  isPosting = true
  try {
    while (isPostingAgain) {
      isPostingAgain = false
      await postOnce($).catch(() => undefined)
    }
  } finally {
    isPosting = false
  }
}

async function postOnce($: $): Promise<void> {
  if (session === null) return
  const { id, workspace } = session
  const a = address ?? (await connect($, id))
  if (a === null) return
  const state = await gather($, workspace, refusal, () => changed($))
  const key = JSON.stringify({ ...state, at: 0 })
  if (key === posted || a !== address) return
  const isTaken = await $.http
    .fetch(`${baseUrl(a)}${sessionPath(id)}`, { method: 'POST', headers: headersFor(a), body: JSON.stringify(state), timeoutMs: REQUEST_TIMEOUT_MS, redirect: 'manual' })
    .then(r => r.ok, () => false)
  if (a !== address) return
  if (!isTaken) return lose($)
  posted = key
  setShown($, true)
}

/** The long poll, one request after another until the worker stops answering or `stopped` aborts. */
async function listen($: $, a: Address, id: string, stopped: AbortController): Promise<void> {
  try {
    while (!stopped.signal.aborted) {
      const from = await $.clock.now()
      const feed = $.http.stream(`${baseUrl(a)}${actionsPath(id)}`, { headers: headersFor(a), timeoutMs: POLL_TIMEOUT_MS, redirect: 'manual' }, { signal: stopped.signal })
      let text = ''
      for await (const piece of feed) text += piece.text ?? ''
      if (!(await feed.result).ok || stopped.signal.aborted) break
      const actions = actionsFrom(text)
      if (actions.length === 0 && (await $.clock.now()) - from < MIN_POLL_MS) break
      // Not awaited: a command runs once the turn ends, and the poll goes on.
      for (const action of actions) void act($, action)
    }
  } catch {}
  // The worker is gone: the session's next change looks for it again.
  if (poll === stopped) lose($)
}

async function act($: $, action: Action): Promise<void> {
  const reason = await run($, action)
  refusal = reason === null ? null : { at: await $.clock.now(), action: action.type, reason, ...(action.type === 'reply' ? { topic: action.topic, ...('answers' in action ? { answers: action.answers } : { text: action.text }) } : {}), ...(action.type === 'approval' ? { request: action.id } : {}) }
  await post($)
}

type RefusedReply = { at: number; topic: string; text: string; answers?: TopicAnswer[]; reason: string }

const refusalOf = ({ at, topic, text, answers, reason }: RefusedReply): SessionRefusal => ({ at, action: 'reply', topic, text, ...(answers ? { answers } : {}), reason })

/** The topics mod says that a reply it had taken was refused once the turn ended. */
export function replyRefused($: $, refused: RefusedReply): void {
  refusal = refusalOf(refused)
  changed($, 0)
}
