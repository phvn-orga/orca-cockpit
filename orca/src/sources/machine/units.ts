export const mib = (bytes: number) => Math.round(bytes / 1024 ** 2)
export const tenth = (n: number) => Math.round(n * 10) / 10

/** Turns byte counters into KiB/s, from one reading to the next. Undefined at the first one, and when a counter went back. */
export const createRates = () => {
  const last = new Map<string, { at: number; bytes: number[] }>()
  return (name: string, bytes: number[], now: number): number[] | undefined => {
    const before = last.get(name)
    last.set(name, { at: now, bytes })
    if (!before || now <= before.at) return undefined
    const rates = bytes.map((b, i) => (b - (before.bytes[i] ?? 0)) / 1024 / ((now - before.at) / 1000))
    return rates.some(r => r < 0) ? undefined : rates.map(tenth)
  }
}
