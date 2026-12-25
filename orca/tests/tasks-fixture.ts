// An invented Todoist account for the tests.

import type { Account } from '../src/compose'
import type { Task } from '../src/model'

/** Wednesday 16 September 2026, 18:42. */
export const NOW = new Date(2026, 8, 16, 18, 42).getTime()
export const TODAY = '2026-09-16'

export const ACCOUNT: Account = {
  projects: [
    { id: 'inbox', name: 'Inbox', color: '#888888', isInbox: true },
    { id: 'home', name: '🏠 Home', color: '#22aa88', isInbox: false },
    { id: 'garden', name: '🏠 Home / Garden', color: '#22aa44', isInbox: false },
    { id: 'admin', name: 'Admin', color: '#ccaa22', isInbox: false },
  ],
  sections: [
    { id: 'bills', projectId: 'admin', name: 'To pay' },
    { id: 'letters', projectId: 'admin', name: 'Letters' },
    { id: 'repairs', projectId: 'home', name: 'Repairs' },
  ],
  labels: [
    { name: 'errand', color: '#dd4466' },
    { name: 'info', color: '#4488dd' },
    { name: 'to read', color: '#8844dd' },
  ],
}

export const task = (over: Partial<Task> = {}): Task => ({
  id: 't',
  content: 'A task',
  priority: 1,
  labels: [],
  due: null,
  isRecurring: false,
  description: '',
  recurrence: null,
  projectId: 'inbox',
  sectionId: null,
  parentId: null,
  order: 0,
  ...over,
})
