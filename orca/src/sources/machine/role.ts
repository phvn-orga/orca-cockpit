// What tells apart the processes that share a program's name, from their
// command line, in words. An argument can hold a secret: only the kinds
// known here and the name of a script ever leave this file.

export type Role = {
  /** What a process of a browser, or of an app built on one, is for. */
  kind?: string
  /** The script a Node process runs, by its package or its file. */
  script?: string
}

/** Chromium's process types, then Firefox's. */
const KINDS: Record<string, string> = {
  renderer: 'pages',
  'gpu-process': 'graphics',
  utility: 'utility',
  zygote: 'process launcher',
  tab: 'pages',
  gpu: 'graphics',
  rdd: 'media decoding',
  socket: 'network',
  forkserver: 'process launcher',
}

/** A command line as the system gives it: apart by null characters on Linux, or by spaces when the program wrote it over. */
const argsOf = (commandLine: string): string[] =>
  commandLine.replace(/\0+$/, '').includes('\0') ? commandLine.split('\0') : (commandLine.match(/"[^"]*"|[^\s"\0]+/g) ?? []).map(a => a.replace(/"/g, ''))

const kindOf = (args: readonly string[], comm?: string): string | undefined => {
  // Firefox gives the type last.
  const type = (args.includes('-contentproc') ? args.filter(Boolean).at(-1) : args.find(a => a.startsWith('--type='))?.slice(7)) ?? ''
  if (!Object.hasOwn(KINDS, type)) return undefined
  if (args.includes('--extension-process') || comm === 'WebExtensions') return 'extensions'
  // `network.mojom.NetworkService` is the network service.
  const service = type === 'utility' && args.map(a => /^--utility-sub-type=\w+\.mojom\.(\w+)$/.exec(a)?.[1]).find(Boolean)
  return service ? service.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase() : KINDS[type]
}

/** Names that say nothing: the folder above says more. */
const VAGUE = /^(index|main|cli|server|app|start|run|dist|build|out|src|lib|bin|scripts|\.+)$/i

const scriptOf = (args: readonly string[]): string | undefined => {
  // Code given on the command line comes after such a flag.
  const first = args.slice(1).find(a => !/^(-(?!e$|p$|-eval$|-print$)|file:|data:)/.test(a))
  if (!first) return undefined
  const path = first.replace(/\\/g, '/')
  const inPackage = /.*\/?node_modules\/(?:\.bin\/|@[^/]+\/)?([^/]+)/.exec(path)?.[1]
  if (!inPackage && !/\.[cm]?[jt]s$/.test(path)) return undefined
  const name = inPackage ?? path.replace(/\.\w+$/, '').split('/').reverse().find(part => part && !VAGUE.test(part))
  return name && /^[a-z][\w. -]{0,31}$/i.test(name) ? name : undefined
}

/** `comm` is the name Linux has for the process, which Firefox sets. */
export const roleOf = (name: string, commandLine: string, comm?: string): Role => {
  const args = argsOf(commandLine)
  const kind = kindOf(args, comm)
  const script = name === 'node' ? scriptOf(args) : undefined
  return { ...(kind && { kind }), ...(script && { script }) }
}
