// Opens the real panel in a browser, on sample data and without Orca:
//
//   node orca/tests/harness.mjs [port]     then http://127.0.0.1:4870/
//
// The address takes `theme` (dark, light, oled, contrast,
// contrast-light), `scene` (busy, quiet, first,
// bare, paused, ended), `width` in px (the whole window without it), `tab`,
// `todoist` (the status of its reading, such as `refused`), and `lost` (how many
// first requests of the state fail). It serves the `orca` folder, turning
// TypeScript into JavaScript as Orca does, and stands for Orca's frame API:
// `asked` keeps the requests of the panel, `post` sends it an event.

import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { stripTypeScriptTypes } from 'node:module'
import { extname, join, normalize } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const TYPES = { '.ts': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' }

const THEMES = {
  dark: { background: '#0a0a0a', foreground: '#f0f0f0', card: '#171717', popover: '#171717', 'popover-foreground': '#f0f0f0', primary: '#e5e5e5', 'primary-foreground': '#171717', muted: '#262626', 'muted-foreground': '#acacac', accent: '#404040', 'accent-foreground': '#f0f0f0', destructive: '#ff6568', border: '#ffffff12', input: '#ffffff26', ring: '#737373' },
  light: { background: '#ffffff', foreground: '#0a0a0a', card: '#ffffff', popover: '#ffffff', 'popover-foreground': '#0a0a0a', primary: '#171717', 'primary-foreground': '#fafafa', muted: '#f5f5f5', 'muted-foreground': '#696969', accent: '#f5f5f5', 'accent-foreground': '#171717', destructive: '#e40014', border: '#e5e5e5', input: '#e5e5e5', ring: '#a1a1a1' },
  // Orca's two high contrast themes.
  contrast: { background: '#0a0c10', foreground: '#f0f3f6', card: '#010409', popover: '#272b33', 'popover-foreground': '#f0f3f6', primary: '#09b43a', 'primary-foreground': '#0a0c10', muted: '#0a0c10', 'muted-foreground': '#f0f3f6', accent: '#191c21', 'accent-foreground': '#f0f3f6', destructive: '#ff6568', border: '#7a828e', input: '#7a828e', ring: '#409eff' },
  'contrast-light': { background: '#ffffff', foreground: '#0e1116', card: '#ffffff', popover: '#ffffff', 'popover-foreground': '#0e1116', primary: '#055d20', 'primary-foreground': '#ffffff', muted: '#ffffff', 'muted-foreground': '#0e1116', accent: '#e7ecf0', 'accent-foreground': '#0e1116', destructive: '#e40014', border: '#20252c', input: '#20252c', ring: '#0349b4' },
  // Orca OLED: what floats has the background's own colour.
  oled: { background: '#000000', foreground: '#e6e6e6', card: '#000000', popover: '#000000', 'popover-foreground': '#e6e6e6', primary: '#e6e6e6', 'primary-foreground': '#000000', muted: '#0f0f0f', 'muted-foreground': '#a3a3a3', accent: '#1a1a1a', 'accent-foreground': '#f5f5f5', destructive: '#ff6568', border: '#1f1f1f', input: '#2a2a2a', ring: '#8c8c8c' },
}

const page = query => {
  const theme = Object.hasOwn(THEMES, query.get('theme') ?? '') ? query.get('theme') : 'dark'
  const variables = Object.entries(THEMES[theme]).map(([name, value]) => `--orca-${name}:${value}`)
  const width = Number(query.get('width'))
  const text = name => JSON.stringify(query.get(name) ?? '').replace(/</g, '\\u003c')
  return `<!doctype html><html lang="en" class="${theme.endsWith('light') ? 'light' : 'dark'}"><meta charset="utf-8"><title>Cockpit harness</title>
<style>:root{${variables.join(';')};--orca-radius:10px;--orca-font-sans:Geist,system-ui,sans-serif;--orca-font-mono:ui-monospace,monospace${width ? `;width:${width}px` : ''}}</style><body>
<script type="module">
import { scene } from '/tests/sample.ts'
const { live, todo, answers } = scene(${text('scene')})
todo.status = ${text('todoist')} || todo.status
const heard = {}
const said = { state: live, todoist: todo }
let lost = Number(${text('lost')})
const kept = { ui: { tab: ${text('tab')} } }
Object.assign(window, { asked: [], live, todo, post: (event, payload) => ((said[event] = payload), heard[event]?.(payload)) })
window.orca = {
  on: () => {},
  plugin: {
    on: (event, handler) => void (heard[event] = handler),
    request: async (name, input) => {
      if (name === 'state' && lost-- > 0) throw new Error('lost')
      if (name in said) return said[name]
      window.asked.push([name, input])
      if (name === 'task.get') return todo.tasks.find(t => t.id === input.id) ?? null
      if (name === 'task.add') return { ok: true, task: { ...todo.tasks[0], id: 'added', content: input.task?.content ?? input.text } }
      const answer = answers[name] ?? { ok: true }
      return typeof answer === 'function' ? answer(input) : answer
    },
  },
  storage: { get: async key => kept[key] ?? null, set: async (key, value) => void (kept[key] = value) },
}
await import('/src/panel.ts')
</script></body></html>`
}

const find = async path => {
  // A module is named without its extension, as Orca resolves it.
  const file = extname(path) ? path : `${path}.ts`
  const content = await readFile(join(ROOT, file))
  return { type: TYPES[extname(file)] ?? 'application/octet-stream', body: extname(file) === '.ts' ? stripTypeScriptTypes(String(content)) : content }
}

const port = Number(process.argv[2] ?? 4870)
createServer(async (request, response) => {
  const url = new URL(request.url, 'http://harness')
  try {
    const { type, body } = url.pathname === '/' ? { type: 'text/html', body: page(url.searchParams) } : await find(normalize(url.pathname))
    response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(body)
  } catch (error) {
    response.writeHead(error.code === 'ENOENT' ? 404 : 500).end(String(error))
  }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`))
