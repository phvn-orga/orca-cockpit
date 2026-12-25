// Tests the Orca side where Orca is not installed, such as in the CI:
//
//   node scripts/test-orca.mjs <a checkout of stablyai/orca>
//
// Writes orca/.orca/types, then runs orca/tests, as `orca plugin types orca`
// and `orca plugin test orca` do from an installed Orca. The checkout needs
// resources/plugins only.

import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const kit = resolve(process.argv[2], 'resources/plugins')
const plugin = resolve(import.meta.dirname, '../orca')

const write = (file, text) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}
const read = files => files.map(f => readFileSync(join(kit, f), 'utf8')).join('\n')

const types = {
  orca: ['declarative/orca.d.ts', 'declarative/orca-components.d.ts', 'declarative/orca-components-layout.d.ts', 'declarative/orca-components-data.d.ts'],
  ...Object.fromEntries(['orca-host', 'orca-frame', 'orca-worker', 'orca-services', 'orca-testing'].map(name => [name, [`types/${name}.d.ts`]])),
}
for (const [name, files] of Object.entries(types)) write(join(plugin, '.orca/types', name, 'index.d.ts'), read(files))
const compilerOptions = {
  strict: true,
  noEmit: true,
  target: 'ES2022',
  module: 'ESNext',
  moduleResolution: 'Bundler',
  allowImportingTsExtensions: true,
  isolatedModules: true,
  jsx: 'react-jsx',
  jsxImportSource: 'orca',
  lib: ['ES2022', 'DOM'],
  preserveSymlinks: true,
  typeRoots: ['.'],
  types: Object.keys(types),
}
write(join(plugin, '.orca/types/tsconfig.json'), JSON.stringify({ compilerOptions }, null, 2))

const tests = readdirSync(join(plugin, 'tests'), { recursive: true }).filter(f => /\.test\.tsx?$/.test(f))
const register = pathToFileURL(join(kit, 'declarative/orca-test-register.mjs')).href
const { status } = spawnSync(process.execPath, ['--enable-source-maps', '--import', register, '--test', ...tests.map(f => `tests/${f.replaceAll('\\', '/')}`)], {
  cwd: plugin,
  env: { ...process.env, ORCA_PLUGIN_TEST_ROOT: plugin },
  stdio: 'inherit',
})
process.exit(status ?? 1)
