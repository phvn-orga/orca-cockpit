import { assert, test } from 'orca/testing'

import { answerOf, hostFrom, repoOfRemote, sshRemote } from '../src/sources/github'

const ran = (over: Partial<Parameters<typeof answerOf>[0]>) => answerOf({ code: 1, stdout: '', stderr: '', isMissing: false, ...over })

test('reads what gh answered, or why it answered nothing', () => {
  assert.deepEqual(ran({ code: 0, stdout: '{"data":{"a":1}}' }), { status: 'ok', data: { a: 1 }, errors: [], isScopeMissing: false })
  assert.equal(ran({ code: null, isMissing: true }).status, 'missing')
  assert.equal(ran({ code: 4, stderr: 'To get started with GitHub CLI, please run:  gh auth login' }).status, 'signed_out')
  assert.equal(ran({ stdout: '{"message":"Bad credentials"}', stderr: 'gh: Bad credentials (HTTP 401)' }).status, 'signed_out')
  assert.equal(ran({ stderr: 'gh: You have exceeded a secondary rate limit. (HTTP 403)' }).status, 'rate_limited')
  assert.equal(ran({ stdout: '{"data":{"a":null},"errors":[{"type":"RATE_LIMITED","message":"wait"}]}' }).status, 'rate_limited')
  assert.equal(ran({ stderr: 'error connecting to api.github.com' }).status, 'unreachable')
  assert.equal(ran({ code: null, stderr: 'Command failed' }).status, 'unreachable')
})

test('keeps the parts that were read when another failed', () => {
  const answer = ran({ stdout: '{"data":{"t0":null,"t1":{}},"errors":[{"type":"NOT_FOUND","path":["t0"],"message":"no"}]}', stderr: 'gh: no' })
  assert.deepEqual(answer, { status: 'ok', data: { t0: null, t1: {} }, errors: [{ type: 'NOT_FOUND', path: ['t0'] }], isScopeMissing: false })
})

test('tells a scope the token lacks from a network failure', () => {
  assert.equal(ran({ stdout: '{"errors":[{"type":"INSUFFICIENT_SCOPES","message":"no scope"}]}' }).isScopeMissing, true)
  assert.equal(ran({ stderr: 'error connecting' }).isScopeMissing, false)
})

test('finds the repository of a GitHub remote only', () => {
  const repo = { owner: 'acme', name: 'web.site' }
  for (const url of ['git@github.com:acme/web.site.git', 'https://github.com/acme/web.site', 'https://github.com/acme/web.site.git/', 'ssh://git@github.com/acme/web.site.git', 'git@ssh.github.com:acme/web.site.git']) assert.deepEqual(repoOfRemote(url), repo, url)
  for (const url of ['git@gitlab.com:acme/web.git', 'https://dev.azure.com/acme/web/_git/web', 'work:acme/web.git', '/srv/git/web.git', 'https://example.com/github.com/acme/web']) assert.equal(repoOfRemote(url), null, url)
})

test('reads the destination of an SSH remote, and the real host ssh gives', () => {
  const path = 'acme/web.git'
  assert.deepEqual(sshRemote('git@work:acme/web.git'), { destination: 'git@work', path })
  assert.deepEqual(sshRemote('work:/acme/web.git'), { destination: 'work', path })
  assert.deepEqual(sshRemote('ssh://git@work:2222/acme/web.git'), { destination: 'git@work', path })
  for (const url of ['https://gitlab.com/acme/web.git', '/srv/git/web.git', 'C:/work/web.git', 'C:\\work\\web.git', 'file:///srv/web.git']) assert.equal(sshRemote(url), null, url)
  const ran = { code: 0, stdout: 'host work\r\nuser git\r\nhostname github.com\r\nport 22\r\n', stderr: '', isMissing: false }
  assert.equal(hostFrom(ran), 'github.com')
  assert.equal(hostFrom({ ...ran, code: 255 }), null)
})
