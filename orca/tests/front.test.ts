import { assert, test } from 'orca/testing'

import { FRONT_MS, SOON_MS, createFront, frontOf } from '../src/sources/front'
import { until, wait } from './worker-fixtures'

const pane = (id: string) => ({ type: 'terminal', handle: `term_${id}`, tabId: `tab-${id}`, leafId: `leaf-${id}`, title: id, connected: true, active: true })
const tab = (id: string, panes: unknown = pane(id), activeLeafId = `leaf-${id}`) => ({ tabId: `tab-${id}`, title: id, activeLeafId, panes })
const group = (active: string, ...tabs: unknown[]) => ({ type: 'group', groupId: 'g', activeTabId: `tab-${active}`, tabs })
const said = (...roots: unknown[]) => ({ stdout: JSON.stringify({ ok: true, result: { terminals: [], visualLayouts: roots.map(root => ({ worktreeId: 'w1', worktreePath: '/w', root })) } }) })

test('the terminal in front of each group, through splits of groups and of panes', () => {
  assert.deepEqual(frontOf(said(group('b', tab('a'), tab('b')))), ['term_b'])
  const panes = { type: 'pane-split', direction: 'vertical', first: pane('c'), second: { type: 'pane-split', direction: 'horizontal', first: pane('d'), second: pane('e') } }
  const split = { type: 'split', direction: 'horizontal', first: group('a', tab('a')), second: { type: 'split', direction: 'vertical', first: group('c', tab('c', panes, 'leaf-e')), second: group('b', tab('b')) } }
  assert.deepEqual(frontOf(said(split)), ['term_a', 'term_e', 'term_b'])
})

test('a workspace without terminals has none, and an answer that is not one is nothing', () => {
  assert.deepEqual(frontOf({ stdout: '{"ok":true,"result":{"terminals":[]}}' }), [])
  assert.equal(frontOf({ stdout: '{"ok":false,"error":{"code":"selector_not_found"}}' }), undefined)
  assert.equal(frontOf({ stdout: '' }), undefined)
})

/** A front over a CLI that answers when the test says so. */
const start = () => {
  const asked: { id: string; answer: (front: string) => void }[] = []
  const got: [string, string[]][] = []
  const front = createFront(
    (_, args) => new Promise(done => asked.push({ id: args[3]!, answer: f => done({ code: 0, stderr: '', isMissing: false, ...said(group(f, tab(f))) }) })),
    () => 'orca',
    (id, terminals) => got.push([id, terminals]),
  )
  return { asked, got, front }
}

test('it reads while it follows, and no more after', async () => {
  const { asked, got, front } = start()
  front.follow('w1')
  front.follow('w1')
  assert.deepEqual(asked.map(a => a.id), ['w1'])
  asked[0]!.answer('a')
  await until(() => asked.length === 2, 'the next reading')
  front.follow(null)
  asked[1]!.answer('b')
  await wait(FRONT_MS + 100)
  assert.deepEqual([got, asked.length], [[['w1', ['term_a']]], 2])
})

test('a reading asked for soon takes the place of the one under way', async () => {
  const { asked, got, front } = start()
  front.soon()
  await wait(SOON_MS + 50)
  assert.equal(asked.length, 0)
  front.follow('w1')
  front.soon()
  asked[0]!.answer('old')
  await until(() => asked.length === 2, 'the reading')
  asked[1]!.answer('new')
  await until(() => got.length > 0, 'its answer')
  front.stop()
  assert.deepEqual(got, [['w1', ['term_new']]])
})
