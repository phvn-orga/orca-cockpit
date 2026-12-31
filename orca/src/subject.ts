// What the person points at in the Machine tab to ask an agent about it: its
// name and its value there, and a question made ready for it. The panel draws
// with it, the worker finds with it what to tell the agent. Pure, so the tests
// cover it.

import type { Domain } from './assess'
import { size } from './format'
import type { IconName } from './icons'
import type { Metric } from './metrics'
import type { ProcessRow, Subject } from './model'

export type SortBy = 'cpu' | 'mem'

export const amountOf = (p: { cpu: number; memoryMib: number }, by: SortBy) => (by === 'cpu' ? p.cpu : p.memoryMib)
export const amountText = (p: { cpu: number; memoryMib: number }, by: SortBy) => (by === 'cpu' ? `${p.cpu.toFixed(1)}%` : size(p.memoryMib))

/** What names a program from one reading to the next: a terminal stays, its title changes. */
export const programOf = (p: ProcessRow) => `${p.kind}:${p.terminalId ?? p.sessionId ?? p.name}`

/** One text for each subject: it names its button, and `JSON.parse` gives the subject back. */
export const subjectKey = (s: Subject) => JSON.stringify('domain' in s ? { domain: s.domain, measure: s.measure } : { program: s.program, part: s.part })

/** The longest name an agent is told. */
const NAME_MAX = 80
/** A name as an agent is told it. Anything can bear one, a program, a session or the label of a disk: it stays a name, on one line, and cannot end its quotes to pass for the person's words. */
export const plainName = (name: string) => name.replace(/[\s\x00-\x1f\x7f-\x9f]+/g, ' ').trim().replace(/["“”]/g, "'").slice(0, NAME_MAX)
const quoted = (name: string) => `“${plainName(name)}”`

/** A program as a question names it: an agent's row bears the title of its session. */
const inWords = (p: ProcessRow) => (p.kind === 'agent' ? `the agent ${quoted(p.name)}` : quoted(p.name))

const ASKED: Record<Domain, string> = {
  cpu: 'What keeps the CPU busy, and is it normal?',
  mem: 'What fills the memory, and what can be freed?',
  gpu: 'What uses the GPU, and is it normal?',
  net: 'Is the network healthy, and what limits it?',
  disk: 'What fills the disk, and what can go?',
}
const ASKED_OF: Record<string, string> = {
  Used: ASKED.mem,
  Swap: 'Why is the swap full, and can it be emptied?',
  'Video memory': 'What fills the video memory, and can some be freed?',
  'Shared memory': 'What uses the shared memory, and can some be freed?',
}

export type Target = { icon: IconName; name: string; value: string; question: string }

/** A subject as the tab shows it now; null when it shows no more. `sessionId` is the session the panel shows. */
export const targetOf = (s: Subject, metrics: readonly Metric[], rows: readonly ProcessRow[], by: SortBy, sessionId: string | null): Target | null => {
  if ('domain' in s) {
    const m = metrics.find(m => m.id === s.domain)
    if (!m) return null
    if (s.measure === undefined) return { icon: m.icon, name: m.name, value: `${m.value}${m.unit === '%' ? '' : ' '}${m.unit}`.trim(), question: ASKED[m.id] }
    const bar = m.bars?.find(b => b.name === s.measure)
    return bar ? { icon: m.icon, name: bar.name, value: bar.text, question: ASKED_OF[bar.name] ?? `What fills ${quoted(bar.name)}, and what can go?` } : null
  }
  const p = rows.find(p => programOf(p) === s.program)
  if (!p) return null
  const use = by === 'cpu' ? 'CPU' : 'memory'
  const name = sessionId !== null && p.sessionId === sessionId ? 'This session' : p.name
  if (s.part === undefined) return { icon: p.kind === 'agent' ? 'bot' : 'app-window', name, value: amountText(p, by), question: `Why does ${inWords(p)} use so much ${use}, and what can I do about it?` }
  const part = p.parts.find(x => x.name === s.part)
  return part ? { icon: 'app-window', name: `${part.name}, ${name}`, value: amountText(part, by), question: `What does ${quoted(part.name)} do in ${inWords(p)}, and why does it use this much ${use}?` } : null
}
