// The local HTTP API the Claude Code sessions talk to (the contract is
// ./api.ts): it listens on 127.0.0.1 on a free port, checks its random token
// on every request but the hello that proves it holds it, and writes where it
// listens to a file only the user can read. It keeps nothing of what it
// receives: states and ends go to the worker, which hands it the actions to
// deliver.

import { randomBytes, timingSafeEqual } from 'node:crypto'
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname } from 'node:path'

import { API_HOST, API_VERSION, POLL_MS, STATUS, TOKEN_HEADER, VERSION_HEADER, addressFrom, isSessionState, proofOf, routeOf } from './api'
import type { Action, ActionsReply, Address, HelloReply, SessionState } from './api'

/** The most a posted state may weigh. */
const BODY_MAX = 2 * 1024 * 1024
/** Actions kept for a session that does not poll. */
const QUEUE_MAX = 20
/** How long a session may take from one poll's answer to its next poll (ms). */
const BETWEEN_POLLS_MS = 5000

export type ApiOptions = {
  /** Where the address file goes. */
  file: string
  onState: (sessionId: string, state: SessionState) => void
  onEnd: (sessionId: string) => void
  /** How long a poll is held; the contract's by default. */
  pollMs?: number
}

export type ApiServer = {
  address: Address
  /** Queues an action for a session: its open poll answers at once, else its next one does. */
  enqueue(sessionId: string, action: Action): void
  /** Whether the session polls: one that crashed no longer does. */
  isListening(sessionId: string): boolean
  /** Answers the open polls, stops listening and removes the address file. */
  close(): Promise<void>
}

const isToken = (given: unknown, token: string) => {
  if (typeof given !== 'string') return false
  const a = Buffer.from(given)
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

const readBody = (req: IncomingMessage) =>
  new Promise<string | null>(done => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size <= BODY_MAX) chunks.push(c)
    })
    req.on('end', () => done(size > BODY_MAX ? null : Buffer.concat(chunks).toString('utf8')))
    req.on('error', () => done(null))
  })

export async function startApi(options: ApiOptions): Promise<ApiServer> {
  const token = randomBytes(32).toString('hex')
  const pollMs = options.pollMs ?? POLL_MS
  const queues = new Map<string, Action[]>()
  const polls = new Map<string, { res: ServerResponse; timer: ReturnType<typeof setTimeout> }>()
  /** When each session's last poll was answered. */
  const answeredAt = new Map<string, number>()

  const answer = (res: ServerResponse, status: number, body?: unknown) => {
    if (res.writableEnded) return
    res.writeHead(status, body === undefined ? {} : { 'content-type': 'application/json' })
    res.end(body === undefined ? undefined : JSON.stringify(body))
  }
  /** Answers a session's open poll, if it has one, with what is queued for it. */
  const flush = (sessionId: string) => {
    const poll = polls.get(sessionId)
    if (!poll) return
    polls.delete(sessionId)
    clearTimeout(poll.timer)
    const reply: ActionsReply = { actions: queues.get(sessionId) ?? [] }
    queues.delete(sessionId)
    answeredAt.set(sessionId, Date.now())
    answer(poll.res, STATUS.ok, reply)
  }

  const server = createServer((req, res) => {
    void (async () => {
      const route = routeOf(req.method ?? '', req.url ?? '')
      if (route?.name === 'hello') {
        const reply: HelloReply = { proof: await proofOf(token, route.nonce) }
        return answer(res, STATUS.ok, reply)
      }
      if (!isToken(req.headers[TOKEN_HEADER], token)) return answer(res, STATUS.unauthorized)
      if (req.headers[VERSION_HEADER] !== String(API_VERSION)) return answer(res, STATUS.version)
      if (!route) return answer(res, STATUS.unknown)
      if (route.name === 'state') {
        const text = await readBody(req)
        let state: unknown = null
        try {
          state = text === null ? null : JSON.parse(text)
        } catch {}
        if (!isSessionState(state)) return answer(res, STATUS.invalid)
        options.onState(route.sessionId, state)
        return answer(res, STATUS.done)
      }
      if (route.name === 'end') {
        queues.delete(route.sessionId)
        flush(route.sessionId)
        answeredAt.delete(route.sessionId)
        options.onEnd(route.sessionId)
        return answer(res, STATUS.done)
      }
      // One poll per session: a newer one takes the place of the last.
      flush(route.sessionId)
      const timer = setTimeout(() => flush(route.sessionId), pollMs)
      polls.set(route.sessionId, { res, timer })
      res.on('close', () => {
        if (polls.get(route.sessionId)?.res !== res) return
        clearTimeout(timer)
        polls.delete(route.sessionId)
        answeredAt.delete(route.sessionId)
      })
      if (queues.get(route.sessionId)?.length) flush(route.sessionId)
    })().catch(() => answer(res, STATUS.invalid))
  })

  await new Promise<void>((done, fail) => {
    server.once('error', fail)
    server.listen(0, API_HOST, done)
  })
  const address: Address = { version: API_VERSION, port: (server.address() as AddressInfo).port, token }

  // Written beside, then moved: a session never reads half a file. The mode
  // is set again since writeFile only applies it to a file it creates.
  await mkdir(dirname(options.file), { recursive: true })
  const draft = `${options.file}.${process.pid}.tmp`
  await writeFile(draft, JSON.stringify(address), { mode: 0o600 })
  await chmod(draft, 0o600)
  await rename(draft, options.file)

  return {
    address,
    enqueue(sessionId, action) {
      queues.set(sessionId, [...(queues.get(sessionId) ?? []), action].slice(-QUEUE_MAX))
      flush(sessionId)
    },
    isListening: sessionId => polls.has(sessionId) || Date.now() - (answeredAt.get(sessionId) ?? 0) < BETWEEN_POLLS_MS,
    async close() {
      for (const id of [...polls.keys()]) flush(id)
      // Another worker may have started since and written its own address: that one stays.
      const text = await readFile(options.file, 'utf8').catch(() => '')
      if (addressFrom(text)?.token === token) await rm(options.file, { force: true }).catch(() => {})
      await new Promise<void>(done => {
        server.close(() => done())
        server.closeIdleConnections()
        // The polls just answered get a moment to leave before their sockets close.
        setTimeout(() => server.closeAllConnections(), 200).unref()
      })
    },
  }
}
