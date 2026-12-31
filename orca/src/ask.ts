// Asks an agent about what the Machine tab shows. The agent gets the question
// with the figures of what the person points at, as the worker reads them when
// it leaves, and the ids of its processes, so that nobody has to describe them.
// Never a command line: it can hold a secret (./sources/machine/role). Each
// question is kept until its agent is closed.

import type { PluginRequestInput, PluginRequestOutput } from 'orca'
import type { OrcaWorkerApi } from 'orca/worker'

import './protocol'
import type { SessionState } from './api'
import type { Domain } from './assess'
import { clock, plural, size, spent } from './format'
import type { Metric } from './metrics'
import type { Inquiry, Series, Subject } from './model'
import { oneLine } from './send'
import type { Sender } from './send'
import { agentStateOf } from './sessions'
import type { AgentRow, Roster } from './sessions'
import type { Program } from './sources/processes'
import { createStored } from './stored'
import { amountOf, amountText, programOf, subjectKey } from './subject'
import type { SortBy } from './subject'

// ---- The prompt ----

/** What the worker knows of the machine when a question leaves. */
export type Reading = {
  now: number
  /** The system and its version, in words. */
  system: string
  metrics: readonly Metric[]
  series: Series
  programs: readonly Program[]
  /** The program asked about when it is no longer among them: as it was last read, and when (ms). */
  gone: { program: Program; at: number } | null
}

/** `os.version()` names Windows; on Linux it is the build of the kernel, which says less than its release. */
export const systemOf = (platform: string, release: string, version: string, arch: string) => `${platform === 'win32' ? `${version} (${release})` : `Linux ${release}`}, ${arch}`

/** What the worker keeps the readings of: nothing else has a curve. */
const CURVES: Record<Domain, [key: Exclude<keyof Series, 'at'>, name: string]> = {
  cpu: ['cpu', 'CPU use of the machine, %'],
  mem: ['ram', 'Memory used on the machine, %'],
  gpu: ['gpu', 'GPU use, %'],
  net: ['ping', 'Round trip to the internet, ms'],
  disk: ['disk', 'Reads and writes of all the disks, KiB/s'],
}
/** How many points a curve is told in: each is the average of the readings it stands for. */
const POINTS = 15
/** How many programs are named around the one asked about, and how many processes of one. */
const PROGRAMS = 6
const PIDS = 40

const curveText = (domain: Domain, series: Series): string[] => {
  const [key, name] = CURVES[domain]
  const values: readonly (number | null)[] = series[key]
  const known = values.filter(v => v !== null)
  if (known.length < 2) return []
  const step = Math.ceil(values.length / POINTS)
  const points = Array.from({ length: Math.ceil(values.length / step) }, (_, i) => {
    const group = values.slice(i * step, (i + 1) * step).filter(v => v !== null)
    return group.length ? Math.round(group.reduce((n, v) => n + v, 0) / group.length) : 'no answer'
  })
  return [`${name}, over the last ${spent(series.at.at(-1)! - series.at[0]!)}, oldest first: ${points.join(', ')}. Lowest ${Math.round(Math.min(...known))}, highest ${Math.round(Math.max(...known))}.`]
}

const barText = (b: { name: string; text: string; percent: number }) => `${b.name} ${b.text} (${Math.round(b.percent)}%)`
/** All the tab says of a domain, but for its measure `except`. */
const metricText = (m: Metric, except?: string) =>
  [
    `${m.name}: ${[`${m.value}${m.unit === '%' ? '' : ' '}${m.unit}`.trim(), m.sub].filter(Boolean).join(', ')}`,
    ...m.alerts.map(a => `Alert: ${a}`),
    ...(m.bars ?? []).filter(b => b.text !== m.sub && b.name !== except).map(barText),
    ...m.facts.map(([name, value]) => `${name} ${value}`),
  ].join('. ') + '.'

const usageText = (p: { cpu: number; memoryMib: number; count: number }) => `${size(p.memoryMib)} of memory, ${p.cpu.toFixed(1)}% of the CPU, ${plural(p.count, 'process', 'processes')}`
const pidsText = (pids: readonly number[]) => `${pids.length > 1 ? 'process ids' : 'process id'} ${pids.slice(0, PIDS).join(', ')}${pids.length > PIDS ? ` and ${pids.length - PIDS} more` : ''}`
const quoted = (text: string) => `"${oneLine(text)}"`
const inWords = (p: Program) => (p.kind === 'agent' ? `the agent ${quoted(p.name)}, with what runs in its terminal` : `the program ${quoted(p.name)}`)

const programText = (p: Program, part: string | undefined): string[] => {
  const line = (x: { name: string; cpu: number; memoryMib: number; count: number; pids: number[] }) => `${quoted(x.name)}: ${usageText(x)}, ${pidsText(x.pids)}`
  // With parts, their lines hold every id.
  if (p.parts.length < 2) return [`${line(p)}.`]
  return [`${quoted(p.name)}: ${usageText(p)}. It is made of:`, ...p.parts.map(x => `- ${line(x)}${x.name === part ? ' (the one I ask about)' : ''}`)]
}

/** What the person points at, in words, and what is known of it; null when nothing is any more. */
const aboutOf = (subject: Subject, r: Reading): { what: string; lines: string[]; domain?: Domain } | null => {
  if ('domain' in subject) {
    const m = r.metrics.find(m => m.id === subject.domain)
    const bar = m?.bars?.find(b => b.name === subject.measure)
    if (!m || (subject.measure !== undefined && !bar)) return null
    return { what: bar ? `${m.name} > ${bar.name}` : m.name, lines: [...(bar ? [`${barText(bar)}.`] : []), metricText(m, bar?.name), ...curveText(m.id, r.series)], domain: m.id }
  }
  const gone = r.gone && programOf(r.gone.program) === subject.program ? r.gone : null
  const p = r.programs.find(p => programOf(p) === subject.program) ?? gone?.program
  if (!p) return null
  const { part } = subject
  return {
    what: part === undefined ? inWords(p) : `${quoted(part)}, a part of ${inWords(p)}`,
    lines: [...(gone ? [`It is no longer among the first programs of the panel. As it was at ${clock(gone.at)}:`] : []), ...programText(p, part), ...curveText('mem', r.series), ...curveText('cpu', r.series)],
  }
}

const most = (programs: readonly Program[], by: SortBy) =>
  [...programs]
    .sort((a, b) => amountOf(b, by) - amountOf(a, by))
    .slice(0, PROGRAMS)
    .map(p => `${quoted(p.name)} ${amountText(p, by)}`)
    .join(', ')

/** The whole prompt; null when nothing is known any more of what is asked about. `isUnderWay`: the agent has work of its own. */
export const askPrompt = (subject: Subject, question: string, r: Reading, isUnderWay: boolean): string | null => {
  const about = aboutOf(subject, r)
  if (!about) return null
  const rest = r.metrics.filter(m => m.id !== about.domain).map(m => metricText(m))
  const programs = r.programs.length ? [`First programs by memory: ${most(r.programs, 'mem')}.`, `First programs by CPU: ${most(r.programs, 'cpu')}.`] : []
  return [
    question.trim(),
    `This is about the machine you run on. I am looking at ${about.what} in a monitoring panel, which read this at ${clock(r.now)}:`,
    about.lines.join('\n'),
    ['The rest of the machine:', `System: ${r.system}.`, ...rest, ...programs].map((l, i) => (i ? `- ${l}` : l)).join('\n'),
    [
      'These readings are where you start, not the answer: investigate on the machine, including what the panel does not show, then explain what you found and what can be done.',
      ...(isUnderWay ? ['This is a side question, not part of the work under way here.'] : []),
      'Explain first. Stop no program and change no setting unless I ask for it here.',
    ].join('\n'),
  ].join('\n\n')
}

// ---- The questions asked ----

/** The storage key of the questions asked. */
const KEY = 'inquiries'
/** How long an agent may take to be listed: the setup of a new workspace comes before it. */
const LISTED_MS = 10 * 60_000
/** How long an agent that has not worked yet is taken for one that starts: it is idle until it reads its prompt. */
const STARTING_MS = 30_000

/** `sent`: its agent is not listed yet; `starting`: it is, and has not worked. */
type Phase = 'sent' | 'starting' | Inquiry['state']
type Kept = { subject: Subject; question: string; phase: Phase; at: number; workspaceId: string | null; terminalId: string | null }

const isKept = (v: any): v is Kept => typeof v?.subject === 'object' && v.subject !== null && typeof v.question === 'string' && typeof v.phase === 'string' && typeof v.at === 'number'

/** Where a question stands once Orca lists `agent`, undefined when it does not; null once its agent is closed. An answer stays one, whatever the agent does next. */
const phaseOf = ({ phase, at }: Kept, agent: AgentRow | undefined, said: SessionState | undefined, now: number): Phase | null => {
  if (!agent) return phase === 'sent' && now - at < LISTED_MS ? phase : null
  if (phase === 'answered') return phase
  const { state } = agentStateOf(agent, said)
  if (said?.question || state === 'blocked' || state === 'waiting') return 'blocked'
  if (state === 'working') return 'working'
  return (phase === 'sent' || phase === 'starting') && now - at < STARTING_MS ? 'starting' : 'answered'
}

export type AskOptions = {
  host: OrcaWorkerApi['host']
  storage: OrcaWorkerApi['storage']
  sender: Sender
  /** The machine as it is now, to ask about `subject`; null before its first reading. */
  read: (subject: Subject) => Reading | null
  /** Called when a question asked changed. */
  onChange: () => void
}

export type Ask = {
  ask(input: PluginRequestInput<'machine.ask'>): Promise<PluginRequestOutput<'machine.ask'>>
  /** Brings the agent asked about a subject to the front. */
  show(subject: Subject): Promise<{ ok: boolean; reason?: string }>
  view(): Inquiry[]
  /** Follows the agents asked, as Orca lists them. */
  follow(roster: Roster, saidBy: (sessionId: string) => SessionState | undefined): void
}

export function createAsk({ host, storage, sender, read, onChange }: AskOptions): Ask {
  const { view, change, add } = createStored(storage, KEY, isKept, k => subjectKey(k.subject), onChange)
  const of = (subject: Subject) => view().find(k => subjectKey(k.subject) === subjectKey(subject))

  return {
    async ask({ subject, question, to }) {
      const reading = read(subject)
      const prompt = reading && askPrompt(subject, question, reading, to.kind === 'agent')
      if (!prompt) return { ok: false, reason: 'The panel has no reading of it any more' }
      const before = of(subject)
      const sent: Kept = { subject, question: question.trim(), phase: 'sent', at: Date.now(), workspaceId: null, terminalId: null }
      // Another question may have been asked about it meanwhile.
      const isLast = () => of(subject) === sent
      add(sent)
      return sender.send(
        to,
        { prompt, title: question, isLocal: true },
        'The question',
        ({ workspaceId, terminalId }) => isLast() && add({ ...sent, workspaceId, terminalId }),
        () => isLast() && change([...view().filter(k => k !== sent), ...(before ? [before] : [])]),
      )
    },

    async show(subject) {
      const asked = of(subject)
      if (!asked) return { ok: false, reason: 'Its agent is closed' }
      const { terminalId, workspaceId } = asked
      if (!workspaceId) return { ok: false, reason: 'Its agent is still starting' }
      const shown = terminalId ? host.call('terminal.focus', { terminalId }) : host.call('workspace.open', { workspaceId })
      return shown.then(() => ({ ok: true }), () => ({ ok: false, reason: 'Orca could not show its terminal' }))
    },

    view: () => view().map(({ subject, question, phase }) => ({ subject, question, state: phase === 'sent' || phase === 'starting' ? 'working' : phase })),

    follow(roster, saidBy) {
      // Before Orca's first list, no agent is one that was closed.
      if (!roster.size || !view().length) return
      const now = Date.now()
      const agents = [...roster.values()].flatMap(w => w.agents)
      const next = view().flatMap(k => {
        // A workspace made for the question holds its agent alone, and may have been made before it had a terminal.
        const agent = k.terminalId ? agents.find(a => a.terminalId === k.terminalId) : roster.get(k.workspaceId ?? '')?.agents.find(a => a.terminalId)
        const phase = phaseOf(k, agent, agent?.sessionId ? saidBy(agent.sessionId) : undefined, now)
        const terminalId = agent?.terminalId ?? k.terminalId
        return phase === null ? [] : [phase === k.phase && terminalId === k.terminalId ? k : { ...k, phase, terminalId }]
      })
      if (next.length !== view().length || next.some((k, i) => k !== view()[i])) change(next)
    },
  }
}
