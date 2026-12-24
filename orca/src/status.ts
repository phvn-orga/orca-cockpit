// The plugin's item in Orca's status bar: how many things need the person,
// and nothing at all when none does. Orca keeps a plugin that has one running,
// so it counts with the panel closed too.

import type { OrcaWorkerApi } from 'orca/worker'

/** The item's id in orca-plugin.json. */
const ITEM = 'needs'

/** Returns what shows a count. The item starts hidden: the manifest cannot say so. */
export function startStatus(orca: OrcaWorkerApi): (count: number) => void {
  let shown = -1
  const show = (count: number) => {
    if (count === shown) return
    shown = count
    const change = count ? { text: `${count} ${count === 1 ? 'needs' : 'need'} you`, visible: true } : { visible: false }
    orca.host.call('statusBar.update', { id: ITEM, ...change }).catch(e => orca.log(`status bar: ${String(e)}`))
  }
  show(0)
  return show
}
