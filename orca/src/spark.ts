// The panel's charts, as SVG text: the small curve of a row or a tile, and the
// large one of what is unfolded. Drawn in a stretched box with strokes that keep
// their width, so neither needs to know its size, and in CSS colours, so both
// follow the theme.

import { esc } from './format'

/** A point of a curve: how far along, 0 to 1, and its value; null leaves a gap. */
export type Point = readonly [x: number, value: number | null]

/** The line through the points, as an SVG path on `width`; a null breaks it. */
const path = (points: readonly Point[], width: number, y: (v: number) => number) => {
  let d = ''
  let isDown = false
  for (const [x, v] of points) {
    if (v !== null) d += `${isDown ? 'L' : 'M'}${(x * width).toFixed(1)},${y(v).toFixed(1)}`
    isDown = v !== null
  }
  return d
}

const LINE = 'fill="none" vector-effect="non-scaling-stroke" stroke-linejoin="round"'

/** At most `n` of the points, the last one kept: more only adds noise at a small size. */
const thin = (points: readonly Point[], n: number) => {
  const step = Math.ceil(points.length / n)
  return step < 2 ? points : points.filter((_, i) => (points.length - 1 - i) % step === 0)
}

/** A row's small curve, scaled to its own range; `ahead` runs on from the last point, dashed. Empty under two values. */
export const spark = (all: readonly Point[], color: string, { height: h = 18, ahead = null as Point | null } = {}) => {
  const points = thin(all, 48)
  const values = [...points, ...(ahead ? [ahead] : [])].map(p => p[1]).filter((v): v is number => v !== null)
  if (points.filter(p => p[1] !== null).length < 2) return ''
  const low = Math.min(...values) * 0.92
  const high = Math.max(...values) * 1.05
  const y = (v: number) => h - 1 - ((v - low) / (high - low || 1)) * (h - 3)
  const last = points.at(-1)!
  return (
    `<svg class="spk" viewBox="0 0 100 ${h}" preserveAspectRatio="none" aria-hidden="true"><path ${LINE} stroke="${color}" stroke-width="1.5" d="${path(points, 100, y)}"/>` +
    `${ahead ? `<path ${LINE} stroke="${color}" stroke-width="1.5" stroke-dasharray="2 3" d="${path([last, ahead], 100, y)}"/>` : ''}</svg>`
  )
}

/** The large chart of what is unfolded. */
export type Curve = {
  /** What it shows, in words, for whoever cannot see it. */
  label: string
  points: Point[]
  /** The top of its scale, which starts at zero. */
  max: number
  color: string
  /** Under its two ends. */
  ends: [string, string]
  /** Under its middle: what is drawn, when the title does not say it. */
  caption?: string
  /** Where it goes on, dashed. */
  ahead?: Point | null
  /** A point in words, for the tooltip. */
  say(value: number, x: number): string
}

/** The top of a scale over `highest`, on a round number. */
export const scaleOver = (highest: number) => {
  const room = Math.max(1, highest * 1.3)
  const step = 10 ** Math.floor(Math.log10(room))
  return Math.ceil(room / step) * step
}

export const chart = (id: string, c: Curve) => {
  const y = (v: number) => 100 - (Math.min(v, c.max) / c.max) * 100
  const known = c.points.filter(p => p[1] !== null)
  const last = known.at(-1)
  const first = known[0]
  const line = path(c.points, 100, y)
  const area = first && last ? `${path(known, 100, y)}L${last[0] * 100},100L${first[0] * 100},100Z` : ''
  const levels = [0, c.max / 2, c.max]
  return (
    `<div class="cht" data-chart="${id}" data-f="cht-${id}" role="img" aria-label="${esc(c.label)}">` +
    levels.map(v => `<span class="y" style="top:calc(5px + (100% - 23px) * ${1 - v / c.max})">${Number(v.toFixed(1))}</span>`).join('') +
    `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${levels.map(v => `<path ${LINE} stroke="var(--fill)" d="M0,${y(v)}H100"/>`).join('')}` +
    `<path fill="${c.color}" opacity=".13" d="${area}"/><path ${LINE} stroke="${c.color}" stroke-width="1.75" d="${line}"/>` +
    `${c.ahead && last ? `<path ${LINE} stroke="${c.color}" stroke-width="1.5" stroke-dasharray="3 4" d="${path([last, c.ahead], 100, y)}"/>` : ''}</svg>` +
    `<span class="x0">${esc(c.ends[0])}</span>${c.caption ? `<span class="xm">${esc(c.caption)}</span>` : ''}<span class="x1">${esc(c.ends[1])}</span></div>`
  )
}

/** The point of the curve closest to `x` (0 to 1): where it is, how high (0 at the top, 1 at the bottom) and its words. */
export const pointAt = (c: Curve, x: number) => {
  let best: { x: number; value: number } | null = null
  for (const [px, value] of c.points) if (value !== null && (!best || Math.abs(px - x) < Math.abs(best.x - x))) best = { x: px, value }
  return best && { x: best.x, y: 1 - Math.min(best.value, c.max) / c.max, text: c.say(best.value, best.x) }
}
