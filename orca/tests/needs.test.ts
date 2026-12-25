import { assert, test } from 'orca/testing'

import type { Need } from '../src/ui'
import { needsYou } from '../src/view/needs'
import { badge, nextTab, sessionMark, tabBar } from '../src/view/shell'
import { choiceOf, scene } from './sample'

const need = (id: string): Need => ({ id, icon: 'user', tone: 'warn', title: `Title ${id}`, detail: '', button: 'Answer', run: () => {} })

test('shows the first two things that need the person, the rest behind a fold', () => {
  assert.equal(needsYou([], false), '')
  assert.ok(!needsYou([need('a'), need('b')], false).includes('more'))
  const html = needsYou([need('a'), need('b'), need('c')], false)
  assert.ok(html.includes('1 more') && html.includes('>3<') && html.includes('Title b') && !html.includes('Title c'))
  assert.ok(needsYou([need('a'), need('b'), need('c')], true).includes('Title c'))
})

test('marks the Session tab when any session needs the person', () => {
  const { live } = scene('busy')
  const mark = (...states: ('working' | 'blocked' | 'done')[]) => sessionMark({ ...live, sessions: states.map(agentState => choiceOf(0, { agentState })) })?.says
  assert.deepEqual([mark('working', 'blocked'), mark('working', 'done'), mark()], ['an agent needs you', 'no agent needs you', undefined])
})

test('says in words what a tab carries', () => {
  const html = tabBar('tasks', { session: null, tasks: badge(7, 'open'), machine: null, reads: badge(null, 'unread') })
  assert.ok(html.includes('aria-label="Tasks, 7 open"'))
  assert.equal(html.match(/aria-selected="true"/g)?.length, 1)
  assert.equal(html.match(/tabindex="0"/g)?.length, 1)
})

test('goes around the tabs with the arrows', () => {
  assert.deepEqual([nextTab('session', 1), nextTab('session', -1), nextTab('reads', 1)], ['tasks', 'reads', 'session'])
})
