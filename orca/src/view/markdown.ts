// The description of a pull request, as the panel draws it. Someone else may
// have written it: nothing of it is taken as markup, and a link opens in Orca.

import { Marked } from '../../vendor/marked/marked.esm.js'
import { esc } from '../format'
import { icon } from '../icons'
import { opens } from '../ui'

/** Text as HTML; what the person wrote as an entity (`&nbsp;`) stays one. */
const safe = (s: string) => esc(s).replace(/&#38;(#?\w+;)/g, '&$1')

let links = 0
const link = (href: string, inner: string) => (/^https:\/\//i.test(href) ? `<button class="lk" ${opens(href)} data-f="md-${links++}">${inner}</button>` : inner)

/** Inside a link: an image there is its text, as a button holds no other. */
let isLinked = false

const marked = new Marked({
  gfm: true,
  async: false,
  renderer: {
    // A band of the view already names the description: its own titles are all of one size.
    heading({ tokens }) {
      return `<h3>${this.parser.parseInline(tokens)}</h3>`
    },
    text(token) {
      return 'tokens' in token && token.tokens ? this.parser.parseInline(token.tokens) : safe(token.text)
    },
    html: ({ text }) => safe(text.replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/<[^>]*>/g, ' ').trim()),
    code: ({ text }) => `<pre class="log" tabindex="0">${esc(text)}</pre>`,
    codespan: ({ text }) => `<code>${esc(text)}</code>`,
    link({ href, tokens }) {
      isLinked = true
      try {
        return link(href, this.parser.parseInline(tokens))
      } finally {
        isLinked = false
      }
    },
    image: ({ href, text }) => (isLinked ? safe(text || 'Image') : link(href, safe(text || 'Image'))),
    checkbox: ({ checked }) => `<span class="cb" role="img" aria-label="${checked ? 'Done' : 'To do'}">${icon(checked ? 'circle-check' : 'circle', 13)}</span> `,
    table(token) {
      const row = (cells: typeof token.header, name: 'th' | 'td') => `<tr>${cells.map(c => `<${name}>${this.parser.parseInline(c.tokens)}</${name}>`).join('')}</tr>`
      return `<div class="tbl" tabindex="0"><table>${row(token.header, 'th')}${token.rows.map(r => row(r, 'td')).join('')}</table></div>`
    },
  },
})

// The panel draws every second.
const drawn = new Map<string, string>()
const once = (key: string, draw: () => string) => {
  const html = drawn.get(key) ?? draw()
  drawn.delete(key)
  drawn.set(key, html)
  if (drawn.size > 20) drawn.delete(drawn.keys().next().value!)
  return html
}

export const markdown = (text: string): string =>
  once(`all:${text}`, () => {
    links = 0
    return marked.parse(text) as string
  })

/** The parts read for the start of a description: enough for three lines. */
const PARTS = 8

/** The start of a text without its titles, its code and its marks, as HTML. */
export const markdownStart = (text: string): string =>
  once(`start:${text}`, () => {
    const parts = marked.lexer(text).filter(t => t.type === 'paragraph' || t.type === 'list' || t.type === 'blockquote' || t.type === 'text')
    return (marked.parser(parts.slice(0, PARTS)) as string).replace(/<pre[\s\S]*?<\/pre>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  })
