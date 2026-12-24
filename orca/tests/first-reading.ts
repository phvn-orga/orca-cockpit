type Start<T> = (emit: (reading: T) => void) => () => void

/** The first reading a source of this machine gives that `isComplete` accepts. Past a minute it fails, and the source is stopped either way: one left running would keep the tests from ending. */
export const firstReading = <T>(start: Start<T>, isComplete: (reading: T) => boolean = () => true): Promise<T> =>
  new Promise((resolve, reject) => {
    let last: T | undefined
    const stop = start(reading => {
      last = reading
      if (!isComplete(reading)) return
      end()
      resolve(reading)
    })
    const late = setTimeout(() => {
      end()
      reject(new Error(`no complete reading within a minute, the last one: ${JSON.stringify(last)}`))
    }, 60_000)
    const end = () => {
      clearTimeout(late)
      stop()
    }
  })
