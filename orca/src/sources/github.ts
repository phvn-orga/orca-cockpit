// GitHub's GraphQL API through `gh`, which holds the account: one request
// can read many repositories, for the price of one. Reads only.

import { runCli } from '../run'
import type { Ran } from '../run'

/** What went wrong with one part of a request, `path` leading to it by its alias. */
export type GithubError = { type: string; path: (string | number)[] }

/** `data` is null unless `status` is `ok`; a part that failed on its own is null in it and has an error. */
export type Answer = {
  status: 'ok' | 'missing' | 'signed_out' | 'rate_limited' | 'unreachable'
  data: Record<string, any> | null
  errors: GithubError[]
  /** The account's token lacks a scope the request needs, which refuses it whole. */
  isScopeMissing: boolean
}

export type Ask = (query: string, variables: Record<string, string | number>) => Promise<Answer>

/** Reads what `gh api graphql` answered. It exits 1 with the data printed when only some parts failed. */
export const answerOf = (ran: Ran): Answer => {
  const none = (status: Answer['status'], isScopeMissing = false): Answer => ({ status, data: null, errors: [], isScopeMissing })
  if (ran.isMissing) return none('missing')
  let body: any = null
  try {
    body = JSON.parse(ran.stdout)
  } catch {
    // An error of gh itself, told in words.
  }
  const errors: GithubError[] = (Array.isArray(body?.errors) ? body.errors : []).map((e: any) => ({ type: String(e?.type ?? ''), path: Array.isArray(e?.path) ? e.path : [] }))
  const said = `${ran.stderr}\n${body?.message ?? ''}`
  // First, as a limit reached midway comes with part of the data.
  if (errors.some(e => e.type === 'RATE_LIMITED') || /rate limit/i.test(said)) return none('rate_limited')
  if (typeof body?.data === 'object' && body.data !== null) return { status: 'ok', data: body.data, errors, isScopeMissing: false }
  // gh exits 4 when it has no account.
  if (ran.code === 4 || /HTTP 401|gh auth login/i.test(said)) return none('signed_out')
  return none('unreachable', errors.some(e => e.type === 'INSUFFICIENT_SCOPES'))
}

export const askGithub: Ask = async (query, variables) => {
  const fields = Object.entries(variables).flatMap(([name, value]) => [typeof value === 'number' ? '-F' : '-f', `${name}=${value}`])
  return answerOf(await runCli('gh', ['api', 'graphql', '-f', `query=${query}`, ...fields]))
}

export type GithubRepo = { owner: string; name: string }

/**
 * The GitHub repository a remote URL points to (`https://github.com/o/r`,
 * `git@github.com:o/r.git`); null for any other host, or an SSH alias.
 */
export const repoOfRemote = (remote: string): GithubRepo | null => {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/[^@/]+@|[^@/]+@)github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(remote.trim())
  return m === null ? null : { owner: m[1] as string, name: m[2] as string }
}

/** Runs `task` once `ms` from now; the worker does not stay alive for it. */
export const after = (ms: number, task: () => void): (() => void) => {
  const timer = setTimeout(task, ms)
  timer.unref()
  return () => clearTimeout(timer)
}
