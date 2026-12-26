// The band's rows of the mods the panel stands for.

import type { RenderElement } from 'claude-code'
import { type Engine, type Plugin, expect, test } from 'claude-code/testing'

import { ADDRESS, START, step, world } from './world'

const row = (name: string): Plugin => ({
  name,
  register(on) {
    on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
      const { Text } = $.ui.resolve(e)
      return h(Text, {}, $.plugin.name) as RenderElement
    })
  },
})
const ROWS = { plugins: [row('approvals'), row('topics'), row('coach'), row('auto-model')] }

const BAND = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 100, scroll: { offset: 0, height: 0, viewportHeight: 20 } }

async function shown($: Engine, surface: 'terminal' | 'mobile' = 'terminal'): Promise<string[]> {
  const ui = await $.ui.mount({ plugin: 'orca-cockpit', surface, component: 'AbovePrompt', props: BAND as never })
  return (await ui.findAll({ type: 'Text' })).map(t => t.text)
}

test("outside Orca auto-model's row sits just above topics'", ROWS, async ($, on) => {
  world(on, { workspace: undefined })
  await $.session.start(START)
  const rows = await shown($)
  expect(rows.indexOf('auto-model')).toBe(rows.indexOf('topics') - 1)
  expect([...rows].sort()).toEqual(['approvals', 'auto-model', 'coach', 'topics'])
})

test("in Orca they leave the terminal's band, another mod's stays, and a phone keeps them all", ROWS, async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await w.state()
  expect(await shown($)).toEqual(['coach'])
  expect((await shown($, 'mobile')).sort()).toEqual(['approvals', 'auto-model', 'coach', 'topics'])
})

test('the rows are there while no worker shows the session, before the first and after one stopped', ROWS, async ($, on) => {
  const w = world(on, { address: null })
  await $.session.start(START)
  await w.state()
  expect((await shown($)).length).toBe(4)
  w.now.address = ADDRESS
  await step($, 'low')
  await w.state()
  expect(await shown($)).toEqual(['coach'])
  w.now.address = null
  await w.stop()
  expect((await shown($)).length).toBe(4)
  // It is back: the session's next change finds it.
  w.now.address = ADDRESS
  await step($, 'high')
  await w.state()
  expect(await shown($)).toEqual(['coach'])
})
