// Makes cockpit.html, the mockup in one file, from src/. Run: node design/build.mjs
import { readFileSync, writeFileSync } from 'node:fs'

const PARTS = ['head.html', 'style.css', 'body.html', 'icons.js', 'themes.js', 'data.js', 'coach.js', 'views.js', 'pulls.js', 'ask.js', 'notes.js', 'app.js']
// body.html opens the script and its block: they close here.
const END = '}\n</script>\n</body>\n</html>\n'

const read = (name) => readFileSync(new URL(`src/${name}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
writeFileSync(new URL('cockpit.html', import.meta.url), PARTS.map(read).join('') + END)
