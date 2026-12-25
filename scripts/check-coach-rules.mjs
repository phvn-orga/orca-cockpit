// Checks that the panel still holds the coach's rules as the coach has them:
//
//   node scripts/check-coach-rules.mjs <the coach's repository>

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = path => readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
const MARK = '// ---- Copied from here on ----\n'

const coach = read(join(process.argv[2], 'plugin/hooks/rules.ts'))
const [, copy] = read(join(import.meta.dirname, '../orca/src/coach-rules.ts')).split(MARK)
if (!copy || !coach.endsWith(copy.trimStart())) {
  console.error('orca/src/coach-rules.ts is not the coach\'s plugin/hooks/rules.ts any more: copy it again below the mark.')
  process.exit(1)
}
