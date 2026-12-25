// How a slow fact is read: on its own pace, apart from the others, so that a
// reader that fails or hangs only takes its own field away.

/** Past this, a reading that has not come back leaves its value absent. */
const LATE_MS = 20_000

/** What the reader gives, or undefined when it fails. */
export const attempt = async <T>(read: () => T | Promise<T>): Promise<T | undefined> => {
  try {
    return await read()
  } catch {
    return undefined
  }
}

export type Poll<T> = { value(): T | undefined; stop(): void }

/** Reads now, then `everyMs` after each reading ends: a hung one is waited for, never doubled. */
export const poll = <T>(read: () => T | Promise<T>, everyMs: number, lateMs = LATE_MS): Poll<T> => {
  let value: T | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let isStopped = false
  const run = async () => {
    const late = setTimeout(() => (value = undefined), lateMs)
    const fresh = await attempt(read)
    clearTimeout(late)
    if (isStopped) return
    value = fresh
    timer = setTimeout(run, everyMs)
  }
  void run()
  return {
    value: () => value,
    stop: () => {
      isStopped = true
      clearTimeout(timer)
    },
  }
}
