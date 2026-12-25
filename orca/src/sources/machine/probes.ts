// The round trip to the default gateway and to the internet. The package's
// latency reading hides the replies that were lost, so `ping` is read here.

import type { Machine, Probe } from '../../model'
import { runCli } from '../../run'
import { poll } from './poll'
import { tenth } from './units'

/** Cloudflare's public resolver, which answers from nearly everywhere. */
const INTERNET = '1.1.1.1'
const SENT = 3
const EVERY_MS = 5_000
const WINDOW_MS = 30_000

export type Round = { at: number; sent: number; replies: number[] }

/** The round trips a `ping` printed, ms. Only a reply names its TTL, in every language Windows prints in. */
export const repliesOf = (stdout: string): number[] =>
  stdout
    .split('\n')
    .filter(line => /ttl=/i.test(line))
    .flatMap(line => {
      const time = /[=<]\s*([\d.,]+)\s*ms/i.exec(line)
      return time ? [Number(time[1]!.replace(',', '.'))] : []
    })

export const probeOf = (rounds: readonly Round[]): Probe | undefined => {
  const sent = rounds.reduce((n, r) => n + r.sent, 0)
  if (sent === 0) return undefined
  const replies = rounds.flatMap(r => r.replies).sort((a, b) => a - b)
  const middle = replies.length >> 1
  const median = replies.length % 2 ? replies[middle]! : (replies[middle - 1]! + replies[middle]!) / 2
  return { ...(replies.length ? { rtt_ms: tenth(median) } : {}), loss: Math.round(100 * Math.max(0, 1 - replies.length / sent)) }
}

/** Probes one address at a time. One that never answered gives nothing: many networks drop pings, which is no loss. */
const createProbe = () => {
  let address = ''
  let hasAnswered = false
  let rounds: Round[] = []
  return async (to: string): Promise<Probe | undefined> => {
    if (to !== address) {
      address = to
      hasAnswered = false
      rounds = []
    }
    const args = process.platform === 'win32' ? ['-n', String(SENT), '-w', '1000', to] : ['-n', '-c', String(SENT), '-i', '0.5', '-W', '1', to]
    const { stdout, isMissing } = await runCli('ping', args, { timeoutMs: 10_000 })
    if (isMissing) return undefined
    const now = Date.now()
    const replies = repliesOf(stdout)
    hasAnswered ||= replies.length > 0
    rounds = [...rounds.filter(r => now - r.at < WINDOW_MS), { at: now, sent: SENT, replies }]
    return hasAnswered ? probeOf(rounds) : undefined
  }
}

/** `gatewayOf` gives the default gateway's address, '' when there is none. */
export const pollProbes = (gatewayOf: () => Promise<string>) => {
  let known = ''
  const gateway = poll(async () => (known = (await gatewayOf()) || known), 60_000)
  const toGateway = createProbe()
  const toInternet = createProbe()
  const probes = poll(async (): Promise<Machine['network']['probes']> => {
    const address = gateway.value()
    const [near, far] = await Promise.all([address ? toGateway(address) : undefined, toInternet(INTERNET)])
    return { ...(near ? { gateway: near } : {}), ...(far ? { internet: far } : {}) }
  }, EVERY_MS)
  return {
    value: probes.value,
    stop: () => {
      gateway.stop()
      probes.stop()
    },
  }
}
