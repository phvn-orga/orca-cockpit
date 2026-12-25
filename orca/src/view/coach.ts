// The coach at the head of the tasks: its row, and its settings, one field per
// rule. What a rule means comes from the coach's own code (coach-rules.ts);
// here are what the field offers and lights up while typing, and what the
// rules do to the tasks due now. HTML text only, so the tests cover it.

import type { SessionCoach } from '../api'
import { describeRule, parseLines, verdictOf } from '../coach-rules'
import type { Rule, Task as CoachTask, Verdict } from '../coach-rules'
import { fieldsOfTask, ownName } from '../compose'
import type { Account, Fields } from '../compose'
import { capital, clock, esc } from '../format'
import { icon } from '../icons'
import type { IconName } from '../icons'
import type { Task } from '../model'
import { dueParts, isPaused, localClock } from '../today'
import { spinner, tip } from '../ui'

export type RuleSet = { block: string[]; except: string[] }
export type SettingKey = keyof RuleSet
const KEYS: SettingKey[] = ['block', 'except']

/** The settings being edited. */
export type Sheet = {
  rules: RuleSet
  /** What was sent and not answered yet, and when the last refusal seen before was. */
  sending: { rules: RuleSet; refusedAt: number | null } | null
  /** Why the last save did not go through. */
  error: string | null
  /** What is offered under the field being typed in: `chosen` is the one Enter takes. */
  offered: { key: SettingKey; index: number; offers: Offers; chosen: number } | null
}

// ---- Reading the fields ----

/** The rules a setting holds, as the coach splits them: at commas and new lines, outside quotes. */
export const linesOf = (setting: string) => (setting.match(/(?:"[^"\n]*"?|[^",\n])+/g) ?? []).map(l => l.trim()).filter(Boolean)
/** The fields as the coach's setting: one left empty is no rule. */
export const settingOf = (fields: readonly string[]) => fields.map(f => f.trim()).filter(Boolean).join(', ')
export const rulesOf = (coach: Pick<SessionCoach, 'block' | 'except'>): RuleSet => ({ block: linesOf(coach.block), except: linesOf(coach.except) })
export const isSameRules = (a: RuleSet, b: RuleSet) => KEYS.every(k => settingOf(a[k]) === settingOf(b[k]))
export const isReadable = (rules: RuleSet) => KEYS.every(k => rules[k].every(line => !('error' in parseLines(line))))

/** The rules that read, the others left out. */
const read = (fields: readonly string[]): Rule[] =>
  fields.flatMap(f => {
    const rules = parseLines(f)
    return 'error' in rules ? [] : rules
  })

const asCoachTask = (id: string, title: string, f: Fields, account: Account): CoachTask => {
  const project = account.projects.find(p => p.id === f.projectId)
  return {
    id,
    title,
    due: { day: f.date, time: f.time || null },
    isRecurring: f.recurrence !== '',
    labels: f.labels,
    project: project ? ownName(project) : null,
    // The API counts upwards, the coach as the app does.
    priority: (5 - f.priority) as CoachTask['priority'],
  }
}

/** Where a task would stand for the rest of the day under these rules; null when it has no day yet. */
export const verdictFor = (title: string, f: Fields, account: Account, rules: RuleSet, now: number): Verdict | null =>
  f.date ? verdictOf(asCoachTask('', title, f, account), { block: read(rules.block), except: read(rules.except) }, now) : null

// ---- What a field offers and lights up ----

type Offer = { group: string; value: string; note: string; icon: IconName; color?: string }
/** `from` is where the word they replace starts. */
export type Offers = { from: number; list: Offer[] }

const PRIORITY = ['', 'var(--bad)', 'var(--warni)', 'var(--s1)', 'var(--mut)']
const KEYWORD = /^(from|on|outside)$/i
const WORDS: Offer[] = [
  { group: 'Tasks', value: 'recurring', note: 'Repeats', icon: 'repeat' },
  { group: 'Tasks', value: 'once', note: 'Does not repeat', icon: 'repeat' },
  { group: 'Tasks', value: 'timed', note: 'Has an hour', icon: 'clock' },
  { group: 'Tasks', value: 'untimed', note: 'No hour', icon: 'clock' },
]
const WHEN: Offer[] = [
  { group: 'When', value: 'from', note: 'From an hour on', icon: 'clock' },
  { group: 'When', value: 'on', note: 'Only on these days or hours', icon: 'calendar' },
  { group: 'When', value: 'outside', note: 'Except on these days or hours', icon: 'calendar' },
]
const DAYS = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']] as const

/** A name from its first letter or digit to its last: the coach compares no more than that. */
const plain = (name: string) => /[\p{L}\p{N}](?:.*[\p{L}\p{N}])?\p{M}*/su.exec(name)?.[0] ?? name
const quoted = (sign: '#' | '@', name: string) => sign + (/[\s,]/.test(plain(name)) ? `"${plain(name)}"` : plain(name))
/** Every project and label a rule can name, with its colour. One whose name holds a quote cannot be written. */
const namesIn = (account: Account) => [
  ...account.projects.map(p => ({ group: 'Projects', value: quoted('#', ownName(p)), note: '', icon: 'inbox' as const, color: p.color })),
  ...account.labels.map(l => ({ group: 'Labels', value: quoted('@', l.name), note: '', icon: 'tag' as const, color: l.color })),
].filter(o => !/".*"./.test(o.value) && !/^.[^"]+"/.test(o.value))

/** The words of a rule and what parts them, each with its place. */
const pieces = (text: string) => [...text.matchAll(/((?:"[^"]*"?|[^\s",])+)|[\s,]+/g)].map(m => ({ text: m[0], at: m.index, isWord: m[1] !== undefined }))

/**
 * What can be written at the caret, from what the rule says before it: only
 * what the coach would accept there, narrowed to what is typed.
 */
export const offersAt = (text: string, caret: number, account: Account): Offers => {
  const done = pieces(text.slice(0, caret))
  const last = done.at(-1)
  const typed = last?.isWord ? last : null
  if (typed) done.pop()
  const from = typed?.at ?? caret
  const q = (typed?.text ?? '').toLowerCase()
  // A comma starts another rule.
  const before: string[] = []
  for (const p of done) {
    if (p.isWord) before.push(p.text.toLowerCase())
    else if (p.text.includes(',')) before.length = 0
  }
  const has = (...words: string[]) => words.some(w => before.includes(w))

  const out: Offer[] = []
  const at = before.findIndex(w => KEYWORD.test(w))
  if (at < 0) {
    if (before.length) out.push(...WHEN)
    out.push(...WORDS.filter(w => (w.icon === 'repeat' ? !has('recurring', 'once') : !has('timed', 'untimed'))))
    const isPlaced = before.some(w => w.startsWith('#'))
    out.push(...namesIn(account).filter(o => (o.value.startsWith('#') ? !isPlaced : !has(o.value.toLowerCase()))))
    if (!before.some(w => /^p[1-4]$/.test(w))) out.push(...[1, 2, 3, 4].map(p => ({ group: 'Priority', value: `p${p}`, note: p === 4 ? 'None set' : `Priority ${p}`, icon: 'flag' as const, color: PRIORITY[p] })))
  } else {
    const said = before.slice(at + 1)
    if (!said.some(w => /^\d/.test(w))) {
      if (before[at] === 'from') {
        const hour = /^\d{1,2}/.exec(q)?.[0].padStart(2, '0')
        const hours = hour && Number(hour) < 24 ? [`${hour}:00`, `${hour}:30`] : ['08:00', '09:00', '12:00', '14:00', '18:00']
        out.push(...hours.map(value => ({ group: 'From', value, note: '', icon: 'clock' as const })))
      } else {
        const ranges = said.length ? [] : ([['mon-fri', 'Monday to Friday'], ['sat-sun', 'Weekend']] as const)
        out.push(...[...ranges, ...DAYS.filter(([d]) => !has(d))].map(([value, note]) => ({ group: 'Days', value, note, icon: 'calendar' as const })))
        out.push(...['08:00-18:00', '09:00-12:00', '14:00-18:00'].map(value => ({ group: 'Hours', value, note: '', icon: 'clock' as const })))
      }
    }
  }
  // A name in quotes is found without typing them.
  const bare = (word: string) => word.toLowerCase().replaceAll('"', '')
  const fits = ({ value, note }: Offer) => {
    const v = bare(value)
    return v.startsWith(bare(q)) || v.startsWith(`0${q}`) || (/^\p{L}/u.test(q) && (v.replace(/^[@#]/, '').startsWith(q) || note.toLowerCase().startsWith(q)))
  }
  const list = out.filter(fits)
  // A word already whole needs no help.
  return { from, list: list.some(o => o.value.toLowerCase() === q) ? [] : list }
}

/** The rule with what is offered put in place of the word at the caret, and where the caret goes. */
export const withOffer = (text: string, caret: number, { from }: Offers, offer: Offer) => {
  const head = `${text.slice(0, from)}${offer.value} `
  return { text: head + text.slice(caret).replace(/^[^\s,]*\s?/, ''), caret: head.length }
}

/** What the suggestions open next to: as wide as their menu, so that either of its sides lines up with the word. */
export const OFFERS_AT = 'offers-at'
const probe = `<i data-f="${OFFERS_AT}" style="position:absolute;width:248px;height:100%"></i>`

/** The rule again, each word understood on its own ground: it lies under the field, whose text stays on top. */
export const litUp = (text: string, account: Account, probeAt: number | null = null) => {
  const colors = new Map(namesIn(account).map(o => [o.value.toLowerCase(), o.color]))
  const sameName = (word: string) => colors.get(word) ?? colors.get(word[0] + plain(word.slice(1)))
  let isWhen = false
  const colorOf = (word: string): string | undefined => {
    if (/^[@#]/.test(word)) return sameName(word)
    if (/^p[1-4]$/.test(word)) return PRIORITY[Number(word[1])]
    if (KEYWORD.test(word)) {
      isWhen = true
      return 'var(--s2)'
    }
    if (isWhen) return /^\d|^[a-z]{3}(-[a-z]{3})?$/.test(word) ? 'var(--s2)' : undefined
    return WORDS.some(w => w.value === word) ? 'var(--ac)' : undefined
  }
  const html = pieces(text).map(p => {
    const mark = p.at === probeAt ? probe : ''
    if (!p.isWord) {
      if (p.text.includes(',')) isWhen = false
      return mark + esc(p.text)
    }
    const color = colorOf(p.text.toLowerCase())
    return mark + (color ? `<mark style="--c:${esc(color)}">${esc(p.text)}</mark>` : esc(p.text))
  })
  return html.join('') + (probeAt === text.length ? probe : '')
}

/** The suggestions' menu. */
export const offersMenu = ({ offers, chosen }: NonNullable<Sheet['offered']>) => {
  let group = ''
  const rows = offers.list.map((o, i) => {
    const head = o.group === group ? '' : `<h5 role="presentation">${(group = o.group)}</h5>`
    return (
      `${head}<div class="op" role="option" id="ac-${i}" data-a="offer" data-v="${i}" aria-selected="${i === chosen}" style="--c:${esc(o.color ?? 'var(--mut)')}">` +
      `${icon(o.icon, 14)}<span>${esc(o.value.replace(/^[@#]"?|"$/g, ''))}</span>${o.note ? `<span class="e">${o.note}</span>` : ''}</div>`
    )
  })
  return `<div class="ac" id="ac" role="listbox" aria-label="Suggestions" style="max-height:270px">${rows.join('')}</div>`
}

// ---- The row ----

/** `Paused until 19:42`, null when it is not. */
export const pauseOf = (coach: SessionCoach, now: number) => {
  const until = coach.pausedUntil
  if (until === null || !isPaused(coach, now)) return null
  return `Paused until ${clock(until)}${localClock(until).day === localClock(now).day ? '' : ' tomorrow'}`
}

/** A pause (`isOn`) or its end that was asked for, and when it applies. */
export type Pausing = { isOn: boolean; when: string }

/** The coach's row. `coach` is null without a live session that says how it stands. */
export const coachRow = (coach: SessionCoach | null, blocking: number, now: number, pausing?: Pausing) => {
  const row = (text: string, buttons: string, color = '') => `<div class="co" data-s="coach"><b>Coach</b><em${color ? ` style="--c:${color}"` : ''}>${text}</em>${buttons}</div>`
  if (!coach) return row('Waiting for a Claude Code session', '')
  const settings = `<button class="ib" data-a="settings" data-f="set" aria-label="Coach settings" ${tip('Coach settings')}>${icon('settings', 15)}</button>`
  const pause = (label: string, action: string) => `<button class="b q" data-a="${action}" data-f="pause"${pausing ? ' disabled' : ''}>${label}</button>`
  if (pausing) return row(`<span role="status">${spinner()}${pausing.isOn ? 'Pauses' : 'Resumes'} ${pausing.when}</span>`, (pausing.isOn ? pause('Pause 1h', 'pause') : pause('Resume', 'resume')) + settings)
  const paused = pauseOf(coach, now)
  if (paused) return row(paused, pause('Resume', 'resume') + settings)
  if (coach.isFree) return row('Off for this conversation', pause('Resume', 'resume') + settings)
  return row(blocking ? `${blocking} blocking` : 'Nothing blocks', pause('Pause 1h', 'pause') + settings, blocking ? 'var(--warn)' : '')
}

// ---- The settings ----

const TITLES: Record<SettingKey, [title: string, text: string]> = {
  block: ['Tasks that block', 'A due task stops your prompts when one of these matches.'],
  except: ['Tasks that never block', 'These win over the rules above.'],
}

const field = (key: SettingKey, index: number, text: string, sheet: Sheet, account: Account) => {
  const rules = parseLines(text)
  const offered = sheet.offered?.key === key && sheet.offered.index === index ? sheet.offered : null
  const error = 'error' in rules ? rules.error : null
  // Between `from` and its hour nothing is wrong yet.
  const isWrong = error !== null && !offered && !/\S\s+(from|on|outside)\s*$/i.test(text)
  const said = 'error' in rules ? (offered ? '' : rules.error) : capital(rules.map(describeRule).join('; '))
  const id = `${key}-${index}`
  return (
    `<div class="ru">${icon(key === 'block' ? 'lock' : 'circle', 14)}<div class="rf"><div class="lt" aria-hidden="true">${litUp(text, account, offered?.offers.from ?? null)}</div>` +
    `<input data-f="r-${id}" data-in="rule" data-k="${key}" data-i="${index}" value="${esc(text)}" role="combobox" aria-autocomplete="list" aria-expanded="${!!offered}" aria-controls="ac"` +
    `${offered ? ` aria-activedescendant="ac-${offered.chosen}"` : ''} aria-invalid="${isWrong}" aria-label="${TITLES[key][0]}, rule ${index + 1}" placeholder="Which tasks? Try recurring, #project or @label" spellcheck="false" autocomplete="off"></div>` +
    `<button class="ib" data-a="drop-rule" data-k="${key}" data-i="${index}" data-f="x-${id}" aria-label="Remove rule ${index + 1}">${icon('x', 14)}</button><small class="${isWrong ? 'er' : ''}">${esc(said)}</small></div>`
  )
}

const VERDICT = (v: Verdict | null) =>
  v?.kind === 'blocks' ? 'Blocks' : v?.kind === 'later' ? `From ${v.at}` : v?.except ? `Free: ${v.except}` : 'No rule'

/** The rules on the tasks due today or before. */
const preview = (rules: RuleSet, tasks: readonly Task[], account: Account, now: number) => {
  const today = localClock(now).day
  const due = tasks.filter(t => t.due !== null && dueParts(t.due).day <= today)
  if (!due.length) return '<p class="mu">No task is due.</p>'
  return due
    .map(t => {
      const v = verdictFor(t.content, fieldsOfTask(t, account), account, rules, now)
      const isBlocking = v?.kind === 'blocks'
      return `<div class="pv"><span style="color:var(${isBlocking ? '--warn' : '--mut'})">${icon(isBlocking ? 'lock' : 'circle', 13)}</span><span class="el">${esc(t.content)}</span><small>${esc(VERDICT(v))}</small></div>`
    })
    .join('')
}

/** The settings over the whole panel. `saved` are the coach's own, null when no live session gives them. */
export const coachSheet = (sheet: Sheet, saved: RuleSet | null, tasks: readonly Task[], account: Account, now: number) => {
  const { rules, sending, error } = sheet
  const isSame = saved !== null && isSameRules(rules, saved)
  const isGood = isReadable(rules)
  const note = !saved
    ? 'No live session: nothing can be saved'
    : sending
      ? 'Saving'
      : (error ?? (isSame ? 'Same as in Claude Code' : isGood ? 'Applies at the next prompt' : 'Finish the rule to save'))
  const setting = (key: SettingKey) =>
    `<h3>${TITLES[key][0]}</h3><p>${TITLES[key][1]}</p><div class="rus">${rules[key].map((r, i) => field(key, i, r, sheet, account)).join('')}` +
    `<button class="radd" data-a="add-rule" data-k="${key}" data-f="add-${key}">${icon('plus', 14)}Add a rule</button></div>`
  return (
    `<div class="set" data-f="coach-sheet" role="dialog" aria-label="Coach settings"><header><button class="ib" data-a="close-settings" data-f="back" aria-label="Back">${icon('chevron-left', 18)}</button><h2>Coach settings</h2></header>` +
    `<div class="bd">${setting('block')}${setting('except')}<h3>With your tasks now</h3><div>${preview(rules, tasks, account, now)}</div></div>` +
    `<footer><span role="status"${error && !sending && saved ? ' style="color:var(--bad)"' : ''}>${esc(note)}</span><button class="b q" data-a="close-settings" data-f="cancel">Cancel</button>` +
    `<button class="b pri" data-a="save-rules" data-f="save"${!saved || sending || isSame || !isGood ? ' disabled' : ''}>Save</button></footer></div>`
  )
}
