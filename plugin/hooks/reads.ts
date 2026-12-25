// The weekly reading reports of the claude.ai account the session is signed
// in with, through its artifacts server: the account's own artifacts whose
// title starts with the configured prefix, the rest of the title being the
// week. A report lists its articles in its `articles.json`, and marks each
// one read by a document of that id in its database's `reads` collection.

import type { EngineInterface } from 'claude-code'

import type { ReadReport, SessionState } from './api'

type $ = EngineInterface

const SERVER = 'claude-artifacts'
/** How many reports are read, the latest weeks. */
const MAX_REPORTS = 13
/** How old a reading gets before a turn's end or the terminal's focus takes another (ms). */
const FRESH_MS = 15 * 60_000

type Listed = Pick<ReadReport, 'week' | 'url'> & { slug: string }

let reads: SessionState['reads'] = null
let isReading = false

export const lastReads = (): SessionState['reads'] => reads

/** Reads the reports again when the last reading is old enough; whether they were read. */
export async function readReports($: $, prefix: string): Promise<boolean> {
  if (prefix === '' || isReading) return false
  isReading = true
  try {
    const now = await $.clock.now()
    if (reads !== null && now - reads.at < FRESH_MS) return false
    const answer = leadingJson(await call($, 'list_artifacts', { query: prefix, limit: 100 }))
    if (!Array.isArray(answer?.artifacts)) return false
    const listed = reportsOf(answer, prefix)
    const known = reads?.reports ?? []
    const reports = await Promise.all(
      listed.map(r => {
        const was = known.find(k => k.url === r.url)
        // Wholly read, it changes no more.
        return was && was.articles.length > 0 && was.articles.every(a => a.isRead) ? was : readReport($, r)
      }),
    )
    reads = { at: now, reports }
    return true
  } catch {
    // Not signed in, the server not connected yet, or one call of many failed: the last reading stands, and the next turn's end tries again.
    return false
  } finally {
    isReading = false
  }
}

async function readReport($: $, { slug, week, url }: Listed): Promise<ReadReport> {
  // One without a list of articles, or without a database, still shows.
  const [file, read] = await Promise.all([
    call($, 'read_file', { slug, path: 'articles.json' }).then(wrapped, noneIf(/serves no file at that path/)),
    call($, 'db_list', { slug, collection: 'reads', limit: 1000 }).then(wrapped, noneIf(/not_declared/)),
  ])
  return { week, url, ...contentsOf(file, idsOf(read)) }
}

/** Nothing, where the server says that the report has no such thing; any other failure is one. */
const noneIf = (absent: RegExp) => (error: unknown): string => {
  if (absent.test(String(error))) return ''
  throw error
}

/** The text of a tool's answer; throws when the server reports a failure. */
async function call($: $, tool: string, args: Record<string, unknown>): Promise<string> {
  const r = await $.mcp.call(SERVER, tool, args)
  const text = r.content.map(b => (b.type === 'text' ? b.text : '')).join('\n')
  if (r.isError) throw new Error(text.slice(0, 200))
  return text
}

/** The first JSON object of an answer, which a notice may follow. */
function leadingJson(text: string): any {
  const start = text.indexOf('{')
  for (let end = text.indexOf('}', start); start >= 0 && end >= 0; end = text.indexOf('}', end + 1)) {
    try {
      return JSON.parse(text.slice(start, end + 1))
    } catch {}
  }
  return null
}

/** What the server wraps in its untrusted-document tag: a file, or a collection's documents. */
const wrapped = (text: string): string => /<(untrusted-document-[\w-]+)>([\s\S]*?)<\/\1>/.exec(text)?.[2] ?? ''

/** The account's own reports in what `list_artifacts` answered, the latest week first, one by week. */
export function reportsOf(answer: any, prefix: string): Listed[] {
  const byWeek = new Map<string, Listed>()
  for (const a of Array.isArray(answer?.artifacts) ? answer.artifacts : []) {
    if (a?.rel !== 'mine' || typeof a.title !== 'string' || !a.title.startsWith(prefix)) continue
    if (typeof a.slug !== 'string' || typeof a.url !== 'string') continue
    const week = a.title.slice(prefix.length).trim()
    // Another artifact may start the same way.
    if (!/^\d{4}-W\d{2}$/.test(week)) continue
    if (!byWeek.has(week)) byWeek.set(week, { week, slug: a.slug, url: a.url })
  }
  return [...byWeek.values()].sort((a, b) => (a.week < b.week ? 1 : -1)).slice(0, MAX_REPORTS)
}

/** The headline and the articles of an `articles.json`, in its order; one without an id is left out. */
export function contentsOf(file: string, read: ReadonlySet<string>): Pick<ReadReport, 'headline' | 'articles'> {
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  let held: any = null
  try {
    held = JSON.parse(file)
  } catch {}
  const list: any[] = Array.isArray(held?.articles) ? held.articles : []
  return {
    headline: text(held?.headline),
    articles: list
      .filter(a => typeof a?.id === 'string')
      .map(a => ({ id: a.id, title: text(a.title), section: text(a.section), isFirst: a.first === true, isRead: read.has(a.id) })),
  }
}

/** The ids of a collection's documents, one JSON object per line. */
export function idsOf(lines: string): Set<string> {
  const ids = lines.split('\n').map(line => {
    try {
      return JSON.parse(line)?.id
    } catch {
      return undefined
    }
  })
  return new Set(ids.filter(id => typeof id === 'string'))
}
