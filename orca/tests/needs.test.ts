import { assert, test } from 'orca/testing'

import type { ApprovalLink } from '../src/api'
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
  const mark = (...states: ('working' | 'blocked' | 'done')[]) => sessionMark({ ...live, attention: [], sessions: states.map(agentState => choiceOf(0, { agentState })) })?.says
  assert.deepEqual([mark('working', 'blocked'), mark('working', 'done'), mark()], ['an agent needs you', 'no agent needs you', undefined])
  assert.equal(sessionMark({ ...live, sessions: [choiceOf(0, { agentState: 'done' })] })?.says, 'an agent needs you', 'a request waits in an idle session')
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

const asked = (id: string, over: Partial<NonNullable<Need['approval']>> = {}, state: 'pending' | 'correcting' = 'pending'): Need => ({
  ...need(id),
  approval: {
    request: { id: 1, action: `Merge <${id}>`, target: 'acme/shop#4', reason: 'loss', ifRefused: 'It stays open.', links: [{ kind: 'file', path: '/work/shop/docs/note.md' }], state, updatedAt: 1 },
    isOpen: true,
    isWriting: false,
    draft: '',
    sent: null,
    failed: null,
    unopened: null,
    ...over,
  },
})

test('every request shows on its own line, above one other need, and unfolds', () => {
  const html = needsYou([need('a'), asked('r1', { isOpen: false }), asked('r2', { isOpen: false }), asked('r3', { isOpen: false }), need('b')], false)
  for (const title of ['Merge &#60;r1', 'Merge &#60;r2', 'Merge &#60;r3', 'Title a', '1 more', 'cannot be undone']) assert.ok(html.includes(title), title)
  assert.ok(html.indexOf('r3') < html.indexOf('Title a') && !html.includes('Title b') && !html.includes('It stays open.'))
  const open = needsYou([asked('r1')], false)
  for (const part of ['If you refuse: It stays open.', '>docs/note.md<', 'data-link="0"', 'data-a="approve"', 'data-a="correct"', 'data-a="refuse"']) assert.ok(open.includes(part), part)
})

test('a link says where it opens', () => {
  const where = (link: ApprovalLink) => {
    const n = asked('r')
    n.approval!.request.links = [link]
    return /class="v mu">(\w+)</.exec(needsYou([n], false))?.[1]
  }
  const links: ApprovalLink[] = [{ kind: 'file', path: '/work/note.md' }, { kind: 'file', path: '/work/mockup.html' }, { kind: 'file', path: 'C:\\work\\mockup.html' }, { kind: 'url', url: 'https://example.com' }]
  assert.deepEqual(links.map(where), ['Open', 'Browser', 'Browser', 'Browser'])
  assert.match(needsYou([asked('r', { copies: [0] })], false), /aria-label="Open a copy of \/work\/shop\/docs\/note\.md".*class="v mu">Open a copy</)
})

test('a link that did not open says why under the links', () => {
  const html = needsYou([asked('r', { unopened: 'This file cannot be read' })], false)
  assert.match(html, /docs\/note\.md<.*role="alert".*Not opened<\/b>This file cannot be read<.*data-a="approve"/s)
})

test('a request takes the answers its state allows', () => {
  const buttons = (n: Need) => [...needsYou([n], false).matchAll(/data-a="(approve|correct|refuse|sendCorrection)"/g)].map(m => m[1])
  assert.deepEqual(buttons(asked('r', {}, 'correcting')), ['correct', 'refuse'])
  assert.deepEqual(buttons(asked('r', { isWriting: true })), ['sendCorrection'])
  assert.deepEqual(buttons(asked('r', { sent: { answer: 'approve', text: null, updatedAt: 1, at: 5 } })), [])
  // Answered before it changed: it takes an answer again.
  assert.deepEqual(buttons(asked('r', { sent: { answer: 'approve', text: null, updatedAt: 0, at: 5 } })), ['approve', 'correct', 'refuse'])
})
