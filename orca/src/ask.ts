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
  /** The program asked about when it, or the part asked about, is no longer told: as it was last read, and when (ms). */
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
/** The longest name the prompt holds. */
const NAME_MAX = 80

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

/** A name as the prompt has it. Anything can bear one, a program, a session or the label of a disk: it stays a name, on one line and in its quotes. */
const plain = (name: string) => oneLine(name).replace(/"/g, "'").slice(0, NAME_MAX)
const quoted = (name: string) => `"${plain(name)}"`

const barText = (b: { name: string; text: string; percent: number }) => `${plain(b.name)} ${b.text} (${Math.round(b.percent)}%)`
/** All the tab says of a domain, but for its measure `except`. */
const metricText = (m: Metric, except?: string) =>
  [
    `${m.name}: ${[`${m.value}${m.unit === '%' ? '' : ' '}${m.unit}`.trim(), m.sub].filter(Boolean).join(', ')}`,
    ...m.alerts.map(a => `Alert: ${oneLine(a)}`),
    ...(m.bars ?? []).filter(b => b.text !== m.sub && b.name !== except).map(barText),
    ...m.facts.map(([name, value]) => `${name} ${value}`),
  ].join('. ') + '.'

const usageText = (p: { cpu: number; memoryMib: number; count: number }) => `${size(p.memoryMib)} of memory, ${p.cpu.toFixed(1)}% of the CPU, ${plural(p.count, 'process', 'processes')}`
const pidsText = (pids: readonly number[]) => `${pids.length > 1 ? 'process ids' : 'process id'} ${pids.slice(0, PIDS).join(', ')}${pids.length > PIDS ? ` and ${pids.length - PIDS} more` : ''}`
const inWords = (p: Program) => (p.kind === 'agent' ? `the agent ${quoted(p.name)}, with what runs in its terminal` : `the program ${quoted(p.name)}`)

const programText = (p: Program, part: string | undefined): string[] => {
  const line = (x: { name: string; cpu: number; memoryMib: number; count: number; pids: number[] }) => `${quoted(x.name)}: ${usageText(x)}, ${pidsText(x.pids)}`
  // With parts, their lines hold every id.
  if (p.parts.length < 2) return [`${line(p)}.`]
  return [`${quoted(p.name)}: ${usageText(p)}. It is made of:`, ...p.parts.map(x => `- ${line(x)}${x.name === part ? ' (the one I ask about)' : ''}`)]
}

/** Whether a program is the one a subject names, with the part it names. */
export const holds = (p: Program, s: { program: string; part?: string }) => programOf(p) === s.program && (s.part === undefined || p.parts.some(x => x.name === s.part))

/** What the person points at, in words, and what is known of it; null when nothing is any more. */
const aboutOf = (subject: Subject, r: Reading): { what: string; lines: string[]; domain?: Domain } | null => {
  if ('domain' in subject) {
    const m = r.metrics.find(m => m.id === subject.domain)
    const bar = m?.bars?.find(b => b.name === subject.measure)
    if (!m || (subject.measure !== undefined && !bar)) return null
    return { what: bar ? `${m.name} > ${plain(bar.name)}` : m.name, lines: [...(bar ? [`${barText(bar)}.`] : []), metricText(m, bar?.name), ...curveText(m.id, r.series)], domain: m.id }
  }
  const { part } = subject
  const isTold = (p: Program) => holds(p, subject)
  const gone = !r.programs.some(isTold) && r.gone && isTold(r.gone.program) ? r.gone : null
  const p = gone?.program ?? r.programs.find(isTold)
  if (!p) return null
  return {
    what: part === undefined ? inWords(p) : `${quoted(part)}, a part of ${inWords(p)}`,
    lines: [...(gone ? [`The panel no longer tells it apart. As it was at ${clock(gone.at)}:`] : []), ...programText(p, part), ...curveText('mem', r.series), ...curveText('cpu', r.series)],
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
/** How long one that worked must stay idle to have answered: a question that waited for the end of its turn starts the next one. */
const SETTLED_MS = 5_000
/** How long an agent must be missing to be closed: Orca lists none for a moment when it starts. */
const CLOSED_MS = 10_000
/** What the panel shows of a question: every state it is sent holds them all. */
const SHOWN_MAX = 300

/** `sent`: its agent is not listed yet; `starting`: it is, and has not worked; `idle`: it still has not, for long. */
type Phase = 'sent' | 'starting' | 'idle' | Inquiry['state']
type Kept = { subject: Subject; question: string; phase: Phase; at: number; workspaceId: string | null; terminalId: string | null }

const isKept = (v: any): v is Kept => typeof v?.subject === 'object' && v.subject !== null && typeof v.question === 'string' && typeof v.phase === 'string' && typeof v.at === 'number'

/** Where a question stands, by what its agent does. An answer stays one, whatever the agent does next. */
const phaseOf = ({ phase, at }: Kept, agent: AgentRow, said: SessionState | undefined, now: number): Phase => {
  if (phase === 'answered') return phase
  const { state, stateStartedAt } = agentStateOf(agent, said)
  if (said?.question || state === 'blocked' || state === 'waiting') return 'blocked'
  if (state === 'working') return 'working'
  const idleFor = now - Math.max(stateStartedAt, at)
  if (phase === 'working' || phase === 'blocked') return idleFor < SETTLED_MS ? 'working' : 'answered'
  return idleFor < STARTING_MS ? 'starting' : 'idle'
}

export type AskOptions = {
  host: OrcaWorkerApi['host']
  storage: OrcaWorkerApi['storage']
  sender: Sender
  /** The machine as it is now, to ask about `subject`; null before its first reading. */
  read: (subject: Subject) => Reading | null
  /** Called when a question asked changed. */
  onChange: () => void
  /** Called with a question that could not leave, once the panel was told that it had. */
  onUnsent: (subject: Subject, question: string) => void
}

export type Ask = {
  ask(input: PluginRequestInput<'machine.ask'>): Promise<PluginRequestOutput<'machine.ask'>>
  /** Brings the agent asked about a subject to the front. */
  show(subject: Subject): Promise<{ ok: boolean; reason?: string }>
  view(): Inquiry[]
  /** Follows the agents asked, as Orca lists them; `isWhole` is false when some could not be read. */
  follow(roster: Roster, isWhole: boolean, saidBy: (sessionId: string) => SessionState | undefined, now?: number): void
}

export function createAsk({ host, storage, sender, read, onChange, onUnsent }: AskOptions): Ask {
  const { view, change, add } = createStored(storage, KEY, isKept, k => subjectKey(k.subject), onChange)
  /** What became of a question that another one on the same subject had replaced: where it went, or null when it could not leave. */
  const replaced = new WeakMap<Kept, Kept | null>()
  /** Since when each agent asked is missing (ms). */
  const missing = new Map<string, number>()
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
        ({ workspaceId, terminalId }) => {
          const landed = { ...sent, workspaceId, terminalId }
          if (isLast()) add(landed)
          else replaced.set(sent, landed)
        },
        isLate => {
          const back = before && replaced.has(before) ? replaced.get(before) : before
          if (isLast()) change([...view().filter(k => k !== sent), ...(back ? [back] : [])])
          else replaced.set(sent, back ?? null)
          if (isLate) onUnsent(subject, sent.question)
        },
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

    view: () => view().map(({ subject, question, phase }) => ({
      subject,
      question: question.length > SHOWN_MAX ? `${question.slice(0, SHOWN_MAX)}…` : question,
      state: phase === 'sent' || phase === 'starting' ? 'working' : phase === 'idle' ? 'answered' : phase,
    })),

    follow(roster, isWhole, saidBy, now = Date.now()) {
      // Before Orca's first list, no agent is one that was closed.
      if (!roster.size || !view().length) return
      const agents = [...roster.values()].flatMap(w => w.agents)
      const next = view().flatMap(k => {
        // A workspace made for the question holds its agent alone, and may have been made before it had a terminal.
        const agent = k.terminalId ? agents.find(a => a.terminalId === k.terminalId) : roster.get(k.workspaceId ?? '')?.agents.find(a => a.terminalId)
        const key = subjectKey(k.subject)
        if (!agent) {
          if (k.phase === 'sent') return now - k.at < LISTED_MS ? [k] : []
          if (!isWhole) return [k]
          const since = missing.get(key) ?? now
          missing.set(key, since)
          return now - since < CLOSED_MS ? [k] : []
        }
        missing.delete(key)
        const phase = phaseOf(k, agent, agent.sessionId ? saidBy(agent.sessionId) : undefined, now)
        return [phase === k.phase && agent.terminalId === k.terminalId ? k : { ...k, phase, terminalId: agent.terminalId }]
      })
      for (const key of missing.keys()) if (!next.some(k => subjectKey(k.subject) === key)) missing.delete(key)
      if (next.length !== view().length || next.some((k, i) => k !== view()[i])) change(next)
    },
  }
}
