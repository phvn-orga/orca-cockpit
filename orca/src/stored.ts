// A list kept in the plugin's storage from one run to the next.

import type { OrcaWorkerApi } from 'orca/worker'

export type Stored<T> = {
  view(): T[]
  change(next: T[]): void
  /** Adds one, in the place of the one of the same `idOf`. */
  add(one: T): void
}

export const createStored = <T>(storage: OrcaWorkerApi['storage'], key: string, isOne: (v: unknown) => v is T, idOf: (one: T) => string, onChange: () => void): Stored<T> => {
  let list: T[] = []
  const change = (next: T[]) => {
    list = next
    void storage.set(key, list as never).catch(() => {})
    onChange()
  }
  void storage
    .get(key)
    .then(kept => {
      if (!Array.isArray(kept)) return
      // One added while the storage was read is newer than what it holds.
      list = [...(kept as unknown[]).filter(isOne).filter(k => !list.some(o => idOf(o) === idOf(k))), ...list]
      onChange()
    })
    .catch(() => {})
  return { view: () => list, change, add: one => change([...list.filter(o => idOf(o) !== idOf(one)), one]) }
}
