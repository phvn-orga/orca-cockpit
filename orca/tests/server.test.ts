import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'

import { API_VERSION, STATUS, TOKEN_HEADER, VERSION_HEADER, actionsFrom, actionsPath, addressFrom, baseUrl, headersFor, helloPath, proofOf, sessionPath } from '../src/api'
import type { SessionState } from '../src/api'
import { startApi } from '../src/server'
import { state, until, wait } from './worker-fixtures'

const STATE = state()

/** A server on a file of its own, with what it received; `pollMs` keeps the held polls short. */
const serve = async (pollMs = 60) => {
  const dir = await mkdtemp(join(tmpdir(), 'orca-api-'))
  const file = join(dir, 'orca-cockpit', 'api.json')
  const states: [string, SessionState][] = []
  const ended: string[] = []
  const api = await startApi({ file, pollMs, onState: (id, s) => states.push([id, s]), onEnd: id => ended.push(id) })
  const url = (path: string) => baseUrl(api.address) + path
  const done = async () => {
    await api.close()
    await rm(dir, { recursive: true, force: true })
  }
  return { api, file, states, ended, url, headers: headersFor(api.address), done }
}

test('writes its address to a file only the user can read, and removes it when it stops', async () => {
  const s = await serve()
  const text = await readFile(s.file, 'utf8')
  assert.deepEqual(addressFrom(text), s.api.address)
  // Windows has no such mode: the file is under the user's own folder there.
  if (process.platform !== 'win32') assert.equal((await stat(s.file)).mode & 0o777, 0o600)
  assert.ok(s.api.address.token.length >= 32)
  await s.api.close()
  await assert.rejects(stat(s.file))
  await s.done()
})

test('refuses a request without the token, with a wrong one, or of another version', async () => {
  const s = await serve()
  const post = (headers: Record<string, string>) => fetch(s.url(sessionPath('a')), { method: 'POST', headers, body: JSON.stringify(STATE) })
  assert.equal((await post({ [VERSION_HEADER]: String(API_VERSION) })).status, STATUS.unauthorized)
  assert.equal((await post({ ...s.headers, [TOKEN_HEADER]: 'x'.repeat(64) })).status, STATUS.unauthorized)
  assert.equal((await fetch(s.url('/nowhere'))).status, STATUS.unauthorized)
  assert.equal((await post({ ...s.headers, [VERSION_HEADER]: String(API_VERSION + 1) })).status, STATUS.version)
  assert.deepEqual(s.states, [])
  await s.done()
})

test('proves it holds the token to who has none, and says nothing else', async () => {
  const s = await serve()
  const nonce = '0123456789abcdef'.repeat(2)
  const hello = await fetch(s.url(helloPath(nonce)))
  assert.equal(hello.status, STATUS.ok)
  assert.deepEqual(await hello.json(), { proof: await proofOf(s.api.address.token, nonce) })
  // Anything but a well-formed hello needs the token, before it is told whether the route exists.
  const status = async (path: string, method = 'GET') => (await fetch(s.url(path), { method })).status
  assert.deepEqual([await status('/v1/hello'), await status(helloPath('short')), await status(helloPath(nonce), 'POST'), await status('/v1/unknown')], Array(4).fill(STATUS.unauthorized))
  assert.deepEqual([s.states, s.ended], [[], []])
  await s.done()
})

test('hands a posted state to the worker, and an end', async () => {
  const s = await serve()
  const posted = await fetch(s.url(sessionPath('a b')), { method: 'POST', headers: s.headers, body: JSON.stringify(STATE) })
  assert.equal(posted.status, STATUS.done)
  assert.deepEqual(s.states, [['a b', STATE]])
  const ended = await fetch(s.url(sessionPath('a b')), { method: 'DELETE', headers: s.headers })
  assert.equal(ended.status, STATUS.done)
  assert.deepEqual(s.ended, ['a b'])
  await s.done()
})

test('answers 400 to a body that is not a state and 404 to an unknown route', async () => {
  const s = await serve()
  const post = (body: string) => fetch(s.url(sessionPath('a')), { method: 'POST', headers: s.headers, body })
  assert.equal((await post('{')).status, STATUS.invalid)
  assert.equal((await post(JSON.stringify({ workspace: 'w' }))).status, STATUS.invalid)
  assert.equal((await fetch(s.url('/v1/sessions'), { headers: s.headers })).status, STATUS.unknown)
  assert.equal((await fetch(s.url(actionsPath('a')), { method: 'POST', headers: s.headers })).status, STATUS.unknown)
  assert.deepEqual(s.states, [])
  await s.done()
})

test('a poll answers with the actions queued before it, each once', async () => {
  const s = await serve()
  s.api.enqueue('a', { type: 'pin', model: 'opus' })
  s.api.enqueue('a', { type: 'keepWarm', isOn: true, limit: null })
  s.api.enqueue('b', { type: 'auto' })
  const first = await fetch(s.url(actionsPath('a')), { headers: s.headers })
  assert.equal(first.status, STATUS.ok)
  assert.deepEqual(actionsFrom(await first.text()), [{ type: 'pin', model: 'opus' }, { type: 'keepWarm', isOn: true, limit: null }])
  const second = await fetch(s.url(actionsPath('a')), { headers: s.headers })
  assert.deepEqual(actionsFrom(await second.text()), [])
  await s.done()
})

test('a held poll answers as soon as an action is queued', async () => {
  const s = await serve(10_000)
  const poll = fetch(s.url(actionsPath('a')), { headers: s.headers })
  // The poll is on its way: the action is queued once the server holds it.
  await wait(50)
  s.api.enqueue('a', { type: 'askAgain' })
  assert.deepEqual(actionsFrom(await (await poll).text()), [{ type: 'askAgain' }])
  await s.done()
})

test('says which sessions listen: one between two polls does, one that hung up does not', async () => {
  const s = await serve(10_000)
  const hangUp = new AbortController()
  const poll = (id: string, signal?: AbortSignal) => fetch(s.url(actionsPath(id)), { headers: s.headers, signal })
  const held = poll('a')
  const lost = poll('b', hangUp.signal).catch(() => null)
  await until(() => s.api.isListening('a') && s.api.isListening('b'))
  assert.equal(s.api.isListening('c'), false)
  s.api.enqueue('a', { type: 'coachRefresh' })
  await held
  hangUp.abort()
  await lost
  await until(() => !s.api.isListening('b'))
  assert.equal(s.api.isListening('a'), true)
  await s.done()
})

test('a held poll answers with none when nothing comes, and when the server stops', async () => {
  const s = await serve(40)
  const timedOut = await fetch(s.url(actionsPath('a')), { headers: s.headers })
  assert.equal(timedOut.status, STATUS.ok)
  assert.deepEqual(await timedOut.json(), { actions: [] })
  const t = await serve(10_000)
  const held = fetch(t.url(actionsPath('a')), { headers: t.headers })
  await wait(50)
  await t.done()
  assert.deepEqual(await (await held).json(), { actions: [] })
  await s.done()
})

test('an ended session loses the actions queued for it', async () => {
  const s = await serve()
  s.api.enqueue('a', { type: 'auto' })
  await fetch(s.url(sessionPath('a')), { method: 'DELETE', headers: s.headers })
  const poll = await fetch(s.url(actionsPath('a')), { headers: s.headers })
  assert.deepEqual(await poll.json(), { actions: [] })
  await s.done()
})
