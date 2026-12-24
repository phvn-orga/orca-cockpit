// The band's rows of the mods the panel stands for.

import type { RenderElement } from 'claude-code'
import { type Engine, type Plugin, expect, test } from 'claude-code/testing'

import { START, world } from './world'

const row = (name: string): Plugin => ({
  name,
  register(on) {
    on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
      const { Text } = $.ui.resolve(e)
      return h(Text, {}, $.plugin.name) as RenderElement
    })
  },
})
const ROWS = { plugins: [row('topics'), row('coach'), row('auto-model')] }

const BAND = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 100, scroll: { offset: 0, height: 0, viewportHeight: 20 } }

async function shown($: Engine): Promise<string[]> {
  const ui = await $.ui.mount({ plugin: 'orca-cockpit', surface: 'terminal', component: 'AbovePrompt', props: BAND as never })
  return (await ui.findAll({ type: 'Text' })).map(t => t.text)
}

test("outside Orca auto-model's row sits just above topics'", ROWS, async ($, on) => {
  world(on, { workspace: undefined })
  await $.session.start(START)
  const rows = await shown($)
  expect(rows.indexOf('auto-model')).toBe(rows.indexOf('topics') - 1)
  expect([...rows].sort()).toEqual(['auto-model', 'coach', 'topics'])
})

test("in Orca both leave the band, another mod's stays", ROWS, async ($, on) => {
  world(on)
  await $.session.start(START)
  expect(await shown($)).toEqual(['coach'])
})
