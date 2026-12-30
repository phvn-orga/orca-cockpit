// How the panel writes numbers, durations and names. Pure, so the tests cover it.

const pad = (n: number) => String(n).padStart(2, '0')

export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

/** `the checks of #12` reads `The checks of #12`. */
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** A token count: `346k`, `1.2M`, `8.2k`, `940`. */
export const compact = (n: number) =>
  n >= 999_500 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n >= 1e3 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}k` : String(Math.round(n))

/** A length of time (ms), as precise as its size calls for: `48s`, `1m 12s`, `26 min`, `2h 08m`, `3 days`. */
export const spent = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  if (s < 600) return `${Math.floor(s / 60)}m ${pad(s % 60)}s`
  if (s < 3600) return `${Math.floor(s / 60)} min`
  if (s < 48 * 3600) return `${Math.floor(s / 3600)}h ${pad(Math.floor((s % 3600) / 60))}m`
  return `${Math.floor(s / 86_400)} days`
}

/** How long ago (ms), to the minute: `just now`, `4 min ago`, `2h 08m ago`. */
export const ago = (ms: number) => (ms < 60_000 ? 'just now' : ms < 600_000 ? `${Math.floor(ms / 60_000)} min ago` : `${spent(ms)} ago`)

/** A countdown: `41:18`. */
export const countdown = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${pad(s % 60)}`
}

/** The local hour of a time (ms): `05:10`. */
export const clock = (ms: number) => {
  const d = new Date(ms)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** The hour of a time (ms), after its weekday unless it is today: `20:50`, `Fri 14:00`. */
export const dayClock = (ms: number, now: number) =>
  new Date(ms).toDateString() === new Date(now).toDateString() ? clock(ms) : `${new Date(ms).toLocaleDateString('en-GB', { weekday: 'short' })} ${clock(ms)}`

/** The same for a time past, by its date once its weekday could be another week's: `12 Dec 14:00`. */
export const pastClock = (ms: number, now: number) =>
  now - ms < 6 * 86_400_000 ? dayClock(ms, now) : `${new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${clock(ms)}`

/** `claude-opus-5-5` reads `Opus 5.5`, `opus` reads `Opus`; anything else stays as it is. */
export const modelName = (id: string) => {
  const m = /^(?:claude-)?([a-z]+)(?:-(\d+)(?:-(\d{1,2}))?)?(?:-\d{8})?(?:\[.*\])?$/.exec(id)
  if (!m) return id
  const family = capital(m[1]!)
  return m[2] ? `${family} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : family
}

/** Mebibytes in the unit that suits them: `620 MiB`, `1.4 GiB`, `946 GiB`, `3.6 TiB`. */
export const size = (mib: number) => {
  if (mib < 1000) return `${Math.round(mib)} MiB`
  const [n, unit] = mib < 1000 * 1024 ? [mib / 1024, 'GiB'] : [mib / 1024 ** 2, 'TiB']
  return `${n >= 100 ? Math.round(n) : n.toFixed(1).replace(/\.0$/, '')} ${unit}`
}

/** A part of a whole, in the whole's unit: `38.6 of 63 GiB`. */
export const partOf = (used: number, total: number) => {
  const [n, unit] = size(used).split(' ')
  const whole = size(total)
  return `${whole.endsWith(unit!) ? n : `${n} ${unit}`} of ${whole}`
}

/** A flow, from its KiB/s: `310 KiB/s`, `2.4 MiB/s`. */
export const rate = (kib: number) => (kib >= 1000 ? `${(kib / 1024).toFixed(1)} MiB/s` : `${Math.round(kib)} KiB/s`)

/** A pull request as its forge writes it: `#12` on GitHub, `!12` on Azure DevOps. */
export const prName = (forge: 'github' | 'azure' | null, n: number) => `${forge === 'azure' ? '!' : '#'}${n}`
