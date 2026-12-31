// The plugin's worker. It gathers what the panel draws: the sessions of every
// workspace, which post their state to the local API (./server), the machine
// and its processes, the pull requests and checks of the places worked in,
// the issue Orca linked to the workspace, and Todoist (./tasks). It answers
// the panel's requests and counts what needs the person in the status bar.
//
// Orca runs it as long as the plugin is enabled, for the status bar, and does
// not tell it whether a panel is open. What only the panel shows and costs
// something to read, the machine, starts with the first panel that asks.

import { readFile } from 'node:fs/promises'
import { arch, homedir, release, version } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { OrcaWorkerApi } from 'orca/worker'

import './protocol'
import { actionFrom, addressPath } from './api'
import type { SessionState } from './api'
import { isPage } from './approvals'
import { createAsk, holds, systemOf } from './ask'
import { attentionOf } from './attention'
import { copyInto, fileOf, isIn, isReadable, isShown, realOf, textCopy, textPage, workspaceOf } from './files'
import type { Workspace } from './files'
import { metricsOf } from './metrics'
import type { ForgeStatus, Live, Machine, Place, PullDetails, Series, SessionPull, SessionView, Work } from './model'
import { EMPTY_LIVE, EMPTY_TODO } from './model'
import { isMarkdown, wholePath } from './paths'
import { isOver, keptFrom, pullsOf, unfoundOf, withPulls, withoutPlace, workedOn } from './pulls'
import type { Kept, Worked } from './pulls'
import { NO_QUOTAS, historyFrom, withQuotas } from './quotas'
import { orcaCli, runCli } from './run'
import { createSend, createSender, isLocalHost } from './send'
import { startApi } from './server'
import type { ApiServer } from './server'
import { awaitedOf, isSilent, pickNow, sessionsOf, viewOf, withEnd, withFront, withState } from './sessions'
import type { Entries, Fronts, Pick, Roster, Session } from './sessions'
import { createAzure } from './sources/azure'
import { logEnd, readable } from './sources/checks'
import { createDetails } from './sources/details'
import { createForge } from './sources/forge'
import { createFront } from './sources/front'
import { startMachine } from './sources/machine'
import { startProcesses } from './sources/processes'
import type { ProcessReading, Program } from './sources/processes'
import { createWork } from './sources/work'
import { startStatus } from './status'
import { programOf, subjectKey } from './subject'
import { oneAtATime } from './sync'
import { startTasks } from './tasks'
import { pressingOf } from './today'
import { createTodoist } from './todoist'

/** What the worker reads the world through; the tests give their own. */
export const SOURCES = { startMachine, startProcesses, createForge, createDetails, createWork, createTodoist, runCli, orcaCli, isReadable }

/** Chart samples kept: five minutes of machine readings. */
export const SERIES_KEEP = 150
/** How long a program that left the first ones can still be asked about, as it was: the person may be typing the question. */
const GONE_MS = 5 * 60_000
/** Readings that come together are posted to the panel once; Orca takes 200 posts per 10 s. */
const PUBLISH_MS = 100
/** What one post to the panel may weigh: Orca refuses 256 KiB. */
export const POST_MAX = 240 * 1024
/** The files of each place, and the temporary ones, the panel keeps when the whole weighs too much. */
const FEW_FILES = 10
/** The subagents and past model choices the panel keeps when the whole weighs too much. */
const FEW = 20

/**
 * `live` as the panel gets it. The session's own copy of the quotas and the
 * reports never goes: they are the account's, and `live` has the newest. Past
 * what Orca posts, the oldest half of the reports goes, again and again, then
 * the oldest subagents and model choices, then all but the first files, then
 * the oldest merged pull requests, then the oldest compactions.
 */
export const forPanel = (live: Live): Live => {
  const s = live.session
  const session: SessionView | null = s && {
    ...s,
    state: s.state && { ...s.state, quotas: null, reads: null },
  }
  let sent: Live = { ...live, session }
  const isHeavy = () => Buffer.byteLength(JSON.stringify(sent)) > POST_MAX
  while (sent.reads && sent.reads.reports.length > 1 && isHeavy()) {
    const newest = [...sent.reads.reports].sort((a, b) => (a.week < b.week ? 1 : -1))
    sent = { ...sent, reads: { ...sent.reads, reports: newest.slice(0, Math.floor(newest.length / 2)) } }
  }
  const auto = session?.state?.autoModel
  if (session?.state && auto && isHeavy())
    sent = { ...sent, session: { ...session, state: { ...session.state, autoModel: { ...auto, history: auto.history.slice(-FEW), agents: auto.agents.slice(-FEW) } } } }
  if (sent.session?.state && isHeavy()) {
    const { places, temporary } = sent.session.state
    const state = {
      ...sent.session.state,
      places: places.map(p => (p.files ? { ...p, files: p.files.slice(0, FEW_FILES) } : p)),
      ...(temporary && { temporary: { ...temporary, files: temporary.files.slice(0, FEW_FILES) } }),
    }
    sent = { ...sent, session: { ...sent.session, state } }
  }
  // One that is merged waits for nobody: its checks go, then the oldest.
  if (sent.session && isHeavy()) sent = { ...sent, session: { ...sent.session, pulls: sent.session.pulls.map(p => (isOver(p) ? { ...p, checks: null } : p)) } }
  for (let over = sent.session?.pulls.filter(isOver).length ?? 0; over > 0 && isHeavy(); ) {
    over = Math.floor(over / 2)
    const { session } = sent
    if (session) sent = { ...sent, session: { ...session, pulls: [...session.pulls.filter(p => !isOver(p)), ...session.pulls.filter(isOver).slice(0, over)] } }
  }
  // Their notes are long: the latest ones matter most.
  for (let kept = sent.session?.state?.compactions?.length ?? 0; kept > 1 && isHeavy(); ) {
    kept = Math.floor(kept / 2)
    const { session } = sent
    if (session?.state) sent = { ...sent, session: { ...session, state: { ...session.state, compactions: session.state.compactions?.slice(-kept) } } }
  }
  return sent
}

/** `series` with one more reading of the machine. */
export const withReading = (series: Series, m: Machine, now: number): Series => {
  const keep = <T,>(list: readonly T[], v: T) => [...list, v].slice(-SERIES_KEEP)
  const { total_mib: total, available_mib: available = 0 } = m.memory
  const p = m.network.probes?.internet
  return {
    at: keep(series.at, now),
    cpu: keep(series.cpu, m.cpu.usage ?? 0),
    ram: keep(series.ram, total ? Math.round(((total - available) / total) * 100) : 0),
    gpu: keep(series.gpu, m.gpus[0]?.usage ?? 0),
    ping: keep(series.ping, p && p.loss < 100 ? (p.rtt_ms ?? null) : null),
    disk: keep(series.disk, m.disks.reduce((n, d) => n + (d.read_kib_s ?? 0) + (d.write_kib_s ?? 0), 0)),
  }
}

/** The key Orca gives this plugin: the owner it comes from, which only Orca knows, then the manifest's id. */
const pluginKey = async (run: typeof runCli, cli: string): Promise<string | null> => {
  const { id } = JSON.parse(await readFile(new URL('../../orca-plugin.json', import.meta.url), 'utf8'))
  const { plugins } = JSON.parse((await run(cli, ['plugin', 'list', '--json'])).stdout).result as { plugins: { pluginKey: string; status: string }[] }
  return plugins.find(p => p.pluginKey.endsWith(`.${id}`) && p.status === 'running')?.pluginKey ?? null
}

// Ends what activate started.
let stop: () => unknown = () => {}

/** Orca awaits it, for 2 s at most, before the worker stops. */
export function deactivate() {
  return stop()
}

export default function activate(orca: OrcaWorkerApi, sources: typeof SOURCES = SOURCES): void {
  const { host, storage, panels } = orca
  const run = sources.runCli
  const cli = sources.orcaCli

  // ---- What the sources last said ----
  let entries: Entries = new Map()
  let roster: Roster = new Map()
  let workspaces: readonly Workspace[] = []
  /** The workspaces whose agents could not be read last. */
  const unread = new Set<string>()
  /** The focused workspace, as `workspace.list` names it; empty when none is. */
  let focused = ''
  /** How many times Orca said the focus moved. */
  let moves = 0
  let pick: Pick | null = null
  let fronts: Fronts = new Map()
  let sessions: Session[] = []
  let session: SessionView | null = null
  /** What the panel last showed of each workspace: an ended session stays until another takes its place. */
  const shown = new Map<string, SessionView>()
  let machine: Machine | null = null
  let series = EMPTY_LIVE.series
  let processes: ProcessReading | null = null
  /** The programs seen lately and their parts, by subject, each as it was last read. */
  let seen = new Map<string, { program: Program; at: number }>()
  let quotas = NO_QUOTAS
  let reads: SessionState['reads'] = null
  let work: Work | null = null
  let attention: Live['attention'] = []
  /** The branches each live session works on, and their pull requests. */
  let worked = new Map<string, Worked[]>()
  let pulls = new Map<string, SessionPull[]>()
  /** The pull requests found so far, by session: they outlive their worktrees and a restart of Orca. */
  let kept: Kept = {}
  let isKeptRead = false
  let todo = EMPTY_TODO
  let stopped = false

  const sessionOf = (terminalId: string | undefined) => (terminalId ? sessions.find(s => s.terminalId === terminalId) : undefined)
  /** An agent's row, named after its session. */
  const named = (p: Program): Program => {
    const s = sessionOf(p.terminalId)
    return s ? { ...p, name: s.title, sessionId: s.sessionId } : p
  }
  const live = (): Live => ({
    machine,
    series,
    processes: processes && processes.rows.map(named).map(({ pids: _, parts, ...row }) => ({ ...row, parts: parts.map(({ pids: _, ...part }) => part) })),
    ...quotas,
    reads,
    work,
    attention,
    sessions: sessions.map(({ terminalId: _t, workspaceId: _w, ...choice }) => choice),
    session,
    sent: send.view(),
    inquiries: ask.view(),
  })

  // ---- To the panel ----
  let isWatched = false
  let publishing: ReturnType<typeof setTimeout> | null = null
  const publish = () => {
    if (!isWatched || stopped) return
    publishing ??= setTimeout(() => {
      publishing = null
      panels.post('state', forPanel(live()))
    }, PUBLISH_MS)
  }
  const notice = (text: string) => panels.post('notice', { text })
  const showCount = startStatus(orca)
  /** As many as the panel's "Needs you" has rows: the blocking tasks make one, the late ones another. */
  const count = () => {
    const { blocking, late } = pressingOf(todo.tasks ?? [], session?.state?.coach ?? null, Date.now())
    showCount(attention.length + (blocking.length && 1) + (late.length && 1))
  }

  // ---- The sources ----
  // One account for both.
  const azure = createAzure()
  const forge = sources.createForge(() => show(), undefined, undefined, azure)
  const details = sources.createDetails({ azure })
  const workSource = sources.createWork(value => {
    work = value
    publish()
  })
  const front = createFront(run, cli, (workspaceId, inFront) => {
    const next = withFront(fronts, workspaceId, inFront, Date.now())
    if (next === fronts) return
    fronts = next
    show()
  })
  const running: (() => void)[] = [() => forge.stop(), () => workSource.stop(), () => front.stop()]
  /** The panel is open for the first time: what it alone shows is read from now on. */
  const watch = () => {
    if (isWatched) return
    isWatched = true
    running.push(
      sources.startMachine(m => {
        machine = m
        series = withReading(series, m, Date.now())
        publish()
      }),
      sources.startProcesses(p => {
        processes = p
        const now = Date.now()
        seen = new Map([...[...seen].filter(([, s]) => now - s.at < GONE_MS), ...p.rows.flatMap(program => [undefined, ...program.parts.map(x => x.name)].map(part => [subjectKey({ program: programOf(program), part }), { program, at: now }] as const))])
        show()
      }),
    )
  }

  const sender = createSender({
    host,
    run,
    cli,
    about(sessionId) {
      const state = entries.get(sessionId)?.state
      return { title: state?.title ?? null, isAsking: !!state?.question, said: state }
    },
    isHere: workspaceId => workspaces.some(w => w.id === workspaceId && isLocalHost(w.hostId)),
    notice,
  })
  const send = createSend({ sender, storage, onChange: publish })
  const ask = createAsk({
    host,
    storage,
    sender,
    read(subject) {
      if (!machine) return null
      const now = Date.now()
      const last = 'program' in subject && !processes?.rows.some(p => holds(p, subject)) ? seen.get(subjectKey(subject)) : undefined
      return {
        now,
        system: systemOf(process.platform, release(), version(), arch()),
        metrics: metricsOf(machine, series, now),
        series,
        programs: (processes?.rows ?? []).map(named),
        gone: last ? { ...last, program: named(last.program) } : null,
      }
    },
    onChange: publish,
    onUnsent: (subject, question) => panels.post('unsent', { subject, question }),
  })

  /** The folder of a workspace of this machine. */
  const folderOf = (workspaceId: string) => workspaces.find(w => w.id === workspaceId && isLocalHost(w.hostId))?.path
  /** `workspaceOf`, whichever way the file and the workspace are named. */
  const holderOf = (path: string, own: string) => workspaceOf(path, workspaces, own) ?? workspaceOf(realOf(path), workspaces.map(w => ({ ...w, path: realOf(w.path) })), own)
  /** Whether a file opens as a copy in the workspace of its session: a Markdown one outside it. */
  const isCopied = (path: string, workspaceId: string) => {
    const folder = folderOf(workspaceId)
    return !!folder && isMarkdown(path) && !isIn(path, folder) && !isIn(realOf(path), realOf(folder))
  }
  const copiesOf = (state: SessionState, own: string) => {
    const written = [...state.places.flatMap(p => (p.files ?? []).map(f => wholePath(p.path, f.path))), ...(state.compactions ?? []).flatMap(c => c.files)]
    return [...new Set([...(state.temporary?.files ?? []), ...written.filter(path => isMarkdown(path) && !holderOf(path, own))])].filter(path => isCopied(path, own))
  }

  /** The workspace that shows what changed in a place: the worktree's own, else the folder it is in. */
  const reviewerOf = (path: string) => {
    const id = holderOf(wholePath(path, '.git'), '')
    const found = workspaces.find(w => w.id === id)
    // A worktree inside another is not on its branch: only a folder shows those it holds.
    return found && (found.kind === 'folder' || realOf(found.path) === realOf(path)) ? id : null
  }

  /** The places the person stopped following, by session, until its state no longer has them. */
  const left = new Map<string, Set<string>>()
  const keep = (next: Kept) => {
    if (next === kept) return
    kept = next
    // Not before what was kept is known: it would be lost.
    if (isKeptRead) void storage.set('pulls', kept).catch(() => {})
  }
  /** Finds the pull requests of every session, and keeps those of the shown one's branches and of the others'. */
  const readPulls = () => {
    const read = (p: SessionState['places'][number]) => forge.place(p)
    worked = new Map(
      sessions.flatMap(({ sessionId }) => {
        const state = entries.get(sessionId)?.state
        if (!state) return []
        const gone = left.get(sessionId)
        for (const path of gone ?? []) if (!state.places.some(p => p.path === path)) gone!.delete(path)
        return [[sessionId, workedOn(state.places.filter(p => !gone?.has(p.path)), kept[sessionId]?.pulls)] as const]
      }),
    )
    // Only a place that still stands on the branch shows its changes.
    const isHeld = (sessionId: string) => (p: SessionState['places'][number]) => !!entries.get(sessionId)?.state.places.some(o => o.path === p.path && o.branch === p.branch) && reviewerOf(p.path) !== null
    pulls = new Map([...worked].map(([id, list]) => [id, pullsOf(list, read, isHeld(id))]))
    let next = kept
    for (const [id, list] of worked) next = withPulls(next, id, list, read, Date.now())
    keep(next)
  }

  /** Works out what shows from what the sources last said. */
  function show() {
    if (stopped) return
    sessions = sessionsOf(roster, focused, entries, fronts)
    pick = pickNow(sessions, focused, pick, fronts)
    const here = sessions.filter(s => s.workspaceId === focused)
    // Nobody looks, one session has no other to give way to, and those that say their focus need no one else.
    front.follow(isWatched && (here.length > 1 || pick) && here.some(isSilent) ? focused : null)
    readPulls()
    const around = { place: (p: SessionState['places'][number]): Place => forge.place(p), pullsOf: (id: string) => pulls.get(id) ?? [], unfoundOf: (id: string) => unfoundOf(worked.get(id) ?? [], p => forge.place(p)), awaited: () => forge.awaited(), resourcesOf: (terminalId: string) => processes?.byTerminal[terminalId] ?? null }
    session = viewOf(sessions, focused, pick, entries, shown.get(focused) ?? null, around)
    const own = sessions.find(s => s.sessionId === session?.sessionId)?.workspaceId
    if (session?.state && own) session = { ...session, copies: copiesOf(session.state, own) }
    if (session && !pick) shown.set(focused, session)
    // Every session's own work is followed, for what needs the person; what a session only read, for the one shown.
    const states = sessions.flatMap(s => entries.get(s.sessionId)?.state ?? [])
    forge.follow(
      sessions.flatMap(({ sessionId }) => {
        const isShown = sessionId === session?.sessionId
        // What is merged waits for nobody: it is read for the session on screen only.
        const own = (worked.get(sessionId) ?? []).map(w => w.place).filter(p => isShown || !p.isOver)
        if (!isShown) return own
        const read = (entries.get(sessionId)?.state.places ?? []).filter(p => !own.some(o => o.path === p.path && o.branch === p.branch))
        return [...own, ...read]
      }),
      states.flatMap(awaitedOf),
    )
    workSource.follow(focused || null)
    attention = attentionOf(sessions, entries, around.place, id => worked.get(id) ?? [], isCopied)
    count()
    send.resolve(sessions)
    ask.follow(roster, unread.size === 0, sessionId => entries.get(sessionId)?.state)
    publish()
  }

  // ---- Orca's workspaces and agents ----
  const agentsOf = (workspaceId: string) =>
    host.call('agents.list', { workspaceId }).then(
      r => (unread.delete(workspaceId), r.agents),
      () => (unread.add(workspaceId), roster.get(workspaceId)?.agents ?? []),
    )
  /** Reads every workspace that runs a terminal. */
  const readAll = oneAtATime(async () => {
    const before = moves
    const [context, list] = await Promise.all([host.call('workspace.readContext').catch(() => undefined), host.call('workspace.list', { includeStatus: true }).catch(() => null)])
    // The person went to another workspace during the reading: it says where they were.
    if (context !== undefined && moves === before) focused = context?.workspaceId ?? ''
    if (list) {
      workspaces = list.workspaces
      const open = list.workspaces.filter(w => w.id === focused || w.status?.terminalCount !== 0)
      roster = new Map(await Promise.all(open.map(async w => [w.id, { name: w.name, project: w.project ?? null, agents: await agentsOf(w.id) }] as const)))
      for (const id of unread) if (!roster.has(id)) unread.delete(id)
      for (const id of shown.keys()) if (!list.workspaces.some(w => w.id === id)) shown.delete(id)
      fronts = new Map([...fronts].filter(([id]) => list.workspaces.some(w => w.id === id)))
    }
    show()
  })
  const stale = new Set<string>()
  const readStale = oneAtATime(async () => {
    const ids = [...stale]
    stale.clear()
    const read = await Promise.all(ids.map(async id => [id, await agentsOf(id)] as const))
    const next = new Map(roster)
    for (const [id, agents] of read) if (next.has(id)) next.set(id, { ...next.get(id)!, agents })
    roster = next
    show()
  })
  /** Reads one workspace's agents again, or every workspace's when it is not a known one. */
  const refresh = (workspaceId: string | null | undefined) => {
    if (!workspaceId || !roster.has(workspaceId)) return readAll()
    stale.add(workspaceId)
    return readStale()
  }
  orca.events.on('agent.status.changed', ({ workspaceListId }) => void refresh(workspaceListId))
  orca.events.on('workspace.created', () => void readAll())
  orca.events.on('workspace.removed', () => void readAll())
  // Sent once at the start too, with the workspace in focus.
  orca.events.on('workspace.changed', ({ context }) => {
    moves++
    focused = context?.workspaceId ?? ''
    const known = roster.get(focused)
    if (known && context) roster = new Map(roster).set(focused, { ...known, name: context.displayName })
    // The panel follows at once; the agents, read next, may have changed too.
    show()
    if (focused) void refresh(focused)
  })
  void readAll()

  // ---- The sessions ----
  /** The sessions that posted while Orca listed no agent for them: each is looked for once, not at every post. */
  const unlisted = new Set<string>()
  let api: ApiServer | null = null
  void startApi({
    file: addressPath(homedir()),
    onState(sessionId, posted) {
      const before = entries.get(sessionId)?.state
      entries = withState(entries, sessionId, posted, Date.now(), roster)
      const next = withQuotas(quotas, posted.quotas)
      if (next !== quotas) {
        quotas = next
        void storage.set('quotaHistory', quotas.quotaHistory).catch(() => {})
      }
      if (posted.reads && posted.reads.at > (reads?.at ?? 0)) {
        reads = posted.reads
        void storage.set('reads', reads).catch(() => {})
      }
      show()
      if (posted.focus !== before?.focus) front.soon()
      if (sessions.some(s => s.sessionId === sessionId) || unlisted.has(sessionId)) return
      unlisted.add(sessionId)
      void readAll()
    },
    onEnd(sessionId) {
      entries = withEnd(entries, sessionId)
      show()
    },
  })
    .then(started => {
      if (stopped) void started.close()
      else api = started
    })
    .catch(e => orca.log(`local API: ${String(e)}`))

  // Both outlive a restart of Orca: no session may be there to post them again.
  void storage
    .get('quotaHistory')
    .then(kept => {
      const read = historyFrom(kept)
      quotas = { ...quotas, quotaHistory: { ...read, ...quotas.quotaHistory } }
      publish()
    })
    .catch(() => {})
  void storage
    .get('reads')
    .then(kept => {
      const read = kept as SessionState['reads']
      if (!Array.isArray(read?.reports) || typeof read.at !== 'number' || read.at <= (reads?.at ?? 0)) return
      reads = read
      publish()
    })
    .catch(() => {})

  void storage
    .get('pulls')
    .then(value => {
      const read = keptFrom(value, Date.now())
      // What was found meanwhile is newer.
      for (const [id, { at, pulls }] of Object.entries(kept)) read[id] = { at, pulls: [...(read[id]?.pulls ?? []).filter(o => !pulls.some(p => p.remote === o.remote && p.branch === o.branch)), ...pulls] }
      kept = read
      isKeptRead = true
      show()
    })
    .catch(() => {})

  // ---- Todoist ----
  /** The coach's tasks are shared by every session of the machine: one is told. */
  const refreshCoach = () => {
    const told = sessions.find(s => entries.get(s.sessionId)?.state.coach && api?.isListening(s.sessionId))
    if (told) api?.enqueue(told.sessionId, { type: 'coachRefresh' })
  }
  const tasks = startTasks({
    todoist: sources.createTodoist({ onWrite: refreshCoach }),
    handle: (name, handler) => void panels.handle(name, handler as never),
    post: value => {
      todo = value
      count()
      panels.post('todoist', value)
    },
    notice,
    onTasks: send.keep,
    onClosed: send.forget,
  })
  panels.handle('task.targets', () => sender.targets())
  panels.handle('task.send', input => send.send(input))
  panels.handle('machine.ask', input => ask.ask(input))
  panels.handle('machine.showAgent', ({ subject }) => ask.show(subject))

  // ---- The panel's other requests ----
  panels.handle('state', () => {
    if (!isWatched) {
      watch()
      show()
    }
    return forPanel(live())
  })
  panels.handle('session.sync', async () => {
    unlisted.clear()
    await readAll()
    return { ok: true }
  })
  panels.handle('session.pick', async ({ sessionId, isFocused }) => {
    const picked = sessions.find(s => s.sessionId === sessionId)
    if (!picked) return { ok: false }
    // A tab gone to just before the pick must not pass for one gone to after it.
    if (focused) await front.read(focused)
    pick = { sessionId, at: Date.now(), workspaceId: focused }
    show()
    if (isFocused && picked.terminalId) await host.call('terminal.focus', { terminalId: picked.terminalId }).catch(() => null)
    return { ok: true }
  })
  panels.handle('session.action', async ({ sessionId, action }) => {
    const known = actionFrom(action)
    if (!known || !api?.isListening(sessionId)) return { ok: false }
    api.enqueue(sessionId, known)
    if (known.type === 'closePlace') {
      left.set(sessionId, (left.get(sessionId) ?? new Set()).add(known.path))
      keep(withoutPlace(kept, sessionId, known.path))
      show()
    }
    return { ok: true }
  })
  // The CLI resolves the workspace from its working directory, which is Orca's own here: it is named instead.
  panels.handle('open', async ({ url }) => {
    if (!/^https:\/\//.test(url)) return { ok: false }
    const { code, refusal } = await run(cli(), ['tab', 'create', '--url', url, '--focus', ...(focused ? ['--worktree', focused] : [])])
    return { ok: code === 0, ...(refusal ? { reason: refusal } : {}) }
  })
  /** The address a file shows at in the browser: its own, or a text copy's; `reason` in words when there is none. */
  const pageOf = async (path: string): Promise<{ url: string } | { reason: string }> => {
    if (!(await sources.isReadable(path))) return { reason: 'This file cannot be read' }
    // The path's own form says its system.
    if (isShown(path)) return { url: pathToFileURL(path, { windows: !path.startsWith('/') }).href }
    return textCopy(path, join(homedir(), '.cache', 'orca-cockpit', 'view'))
  }
  /**
   * Opens a Markdown file in Orca's editor, in the session's own workspace, whose
   * agents get the notes left on it: a copy when it is outside. Null when no copy can be made.
   */
  const openMarkdown = async (path: string, workspaceId: string) => {
    const folder = folderOf(workspaceId)
    if (!folder) return null
    const file = !isCopied(path, workspaceId) ? path : await copyInto(path, folder, join(homedir(), '.cache', 'orca-cockpit', 'copies')).catch(() => null)
    if (!file) return null
    const { code, refusal } = await run(cli(), ['file', 'open', file, '--focus', '--worktree', workspaceId])
    return { ok: code === 0, ...(code !== 0 && refusal ? { reason: refusal } : {}) }
  }
  // A link of a waiting request, named by its place in it: the panel never sends a path or an address of its own.
  panels.handle('openLink', async ({ sessionId, id, index }) => {
    const link = entries.get(sessionId)?.state.approvals?.find(r => r.id === id)?.links[index]
    const workspaceId = sessions.find(s => s.sessionId === sessionId)?.workspaceId
    if (!link || !workspaceId) return { ok: false }
    if (link.kind === 'url' && !/^https?:\/\//i.test(link.url)) return { ok: false }
    const edited = link.kind === 'file' && isMarkdown(link.path) ? await openMarkdown(link.path, workspaceId) : null
    if (edited) return edited
    const at = ['--focus', '--worktree', workspaceId]
    if (link.kind === 'file' && !isPage(link)) {
      const { code, stderr, refusal } = await run(cli(), ['file', 'open', link.path, ...at])
      if (code === 0) return { ok: true }
      // Orca's editor opens the files of the workspace only: any other shows in the browser.
      if (!stderr.includes('invalid_relative_path')) return { ok: false, ...(refusal ? { reason: refusal } : {}) }
    }
    const page = link.kind === 'url' ? link : await pageOf(link.path)
    if ('reason' in page) return { ok: false, reason: page.reason }
    const { code, refusal } = await run(cli(), ['tab', 'create', '--url', page.url, ...at])
    if (code !== 0) return { ok: false, ...(refusal ? { reason: refusal } : {}) }
    // A tab comes forward in its workspace without bringing that one on screen, which a file does.
    if (workspaceId !== focused) await host.call('workspace.open', { workspaceId }).catch(() => null)
    return { ok: true }
  })
  // A file of a place, a temporary one, or one written before a compaction, named by where the session's state has it.
  panels.handle('openFile', async ({ sessionId, ...ref }) => {
    const state = entries.get(sessionId)?.state
    const own = sessions.find(s => s.sessionId === sessionId)?.workspaceId
    const file = state && fileOf(state, ref)
    if (!file || !own) return { ok: false }
    // A temporary file shows in the browser, or as a copy for Markdown, wherever it is.
    if (!file.isTemporary) workspaces = await host.call('workspace.list').then(r => r.workspaces, () => workspaces)
    const target = file.isTemporary ? null : holderOf(file.path, own)
    let args: string[]
    if (target) {
      args = file.hasDiff ? ['file', 'diff', file.path, ...(file.isStaged ? ['--staged'] : [])] : ['file', 'open', file.path]
    } else {
      if (file.isDeleted) return { ok: false, reason: 'Deleted: there is nothing to show' }
      const copied = isMarkdown(file.path) ? await openMarkdown(file.path, own) : null
      if (copied) return copied
      const page = await pageOf(file.path)
      if ('reason' in page) return { ok: false, reason: page.reason }
      args = ['tab', 'create', '--url', page.url]
    }
    // It shows where the person is: a tab does not bring its workspace on screen.
    const { code, refusal } = await run(cli(), [...args, '--focus', '--worktree', target || focused || own])
    return { ok: code === 0, ...(code !== 0 && refusal ? { reason: refusal } : {}) }
  })
  // ---- A pull request, opened ----
  // Named by its key, and a check by its job: the panel never sends a repository or a path of its own.
  const pullOf = (sessionId: string, key: string) => (pulls.get(sessionId) ?? shown.get(focused)?.pulls)?.find(p => p.key === key)
  /** The place of a session where a pull request's branch is checked out, and the workspace that shows it. */
  const reviewed = (sessionId: string, key: string) => {
    const place = (entries.get(sessionId)?.state.places ?? []).find(p => {
      const { repo, branch } = forge.place(p)
      return `${repo}@${branch}` === key && reviewerOf(p.path) !== null
    })
    return place && { path: place.path, workspaceId: reviewerOf(place.path)! }
  }
  panels.handle('pull.read', async ({ sessionId, key }): Promise<{ details: PullDetails | null; status: ForgeStatus }> => {
    const pull = pullOf(sessionId, key)
    if (!pull) return { details: null, status: 'not_found' }
    const read = await details.read(pull)
    return typeof read === 'string' ? { details: null, status: read } : { details: read, status: 'ok' }
  })
  /** The log of a failed check of a pull request, by its job. */
  const logOf = async ({ sessionId, key, job }: { sessionId: string; key: string; job: string }) => {
    const pull = pullOf(sessionId, key)
    return pull?.checks?.jobs.some(j => j.id === job) ? details.log(pull, job) : null
  }
  panels.handle('pull.log', async input => {
    const log = await logOf(input)
    return { log: log && logEnd(log.text, log.step) }
  })
  panels.handle('pull.openLog', async input => {
    const log = await logOf(input)
    if (!log) return { ok: false, reason: 'The forge gives no log of this check' }
    const url = await textPage(`${input.key}:${input.job}`, `log-${input.job}`, readable(log.text), join(homedir(), '.cache', 'orca-cockpit', 'view'))
    const { code, refusal } = await run(cli(), ['tab', 'create', '--url', url, '--focus', ...(focused ? ['--worktree', focused] : [])])
    return { ok: code === 0, ...(code !== 0 && refusal ? { reason: refusal } : {}) }
  })
  panels.handle('pull.review', async ({ sessionId, key }) => {
    const place = reviewed(sessionId, key)
    if (!place) return { ok: false, reason: 'The workspace of this branch is gone' }
    const opened = await host.call('workspace.open', { workspaceId: place.workspaceId }).then(() => true, () => false)
    if (!opened) return { ok: false, reason: 'Orca could not open the workspace' }
    // After the workspace: a folder remembers the pane it had open.
    return host.call('commands.run', { action: 'sidebar.sourceControl.toggle' }).then(() => ({ ok: true }), () => ({ ok: false, reason: 'The workspace is open, but Orca did not show Source Control' }))
  })
  panels.handle('pull.openFile', async ({ sessionId, key, path, line }) => {
    const place = reviewed(sessionId, key)
    if (!place) return { ok: false, reason: 'The workspace of this branch is gone' }
    const file = wholePath(place.path, path)
    // The path comes from what a check printed: it stays in the worktree.
    const isInside = !/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(path) && isIn(realOf(file), realOf(place.path))
    if (!isInside || !(await sources.isReadable(file))) return { ok: false, reason: `${path} is not in the workspace` }
    const at = line && Number.isInteger(line) && line > 0 ? ['--line', String(line)] : []
    const { code, refusal } = await run(cli(), ['file', 'open', file, ...at, '--focus', '--worktree', place.workspaceId])
    return { ok: code === 0, ...(code !== 0 && refusal ? { reason: refusal } : {}) }
  })
  // What a press on the status bar's item runs.
  orca.commands.register('open', async () => {
    const key = await pluginKey(run, cli())
    if (key) await run(cli(), ['plugin', 'open', key])
  })

  stop = () => {
    stopped = true
    if (publishing) clearTimeout(publishing)
    for (const end of running) end()
    return Promise.all([api?.close(), tasks.stop()])
  }
}
