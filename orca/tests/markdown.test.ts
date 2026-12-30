import { assert, test } from 'orca/testing'

import { markdown, markdownStart } from '../src/view/markdown'

test('draws a description, its links opening in Orca', () => {
  const html = markdown('## Why\n\nSee [the *design*](https://example.com/d?a=1&b=2).\n\n- [x] done\n- [ ] to do\n\n|a|b|\n|-|-|\n|1|2|')
  assert.ok(html.includes('<h3>Why</h3>') && html.includes('aria-label="Done"') && html.includes('aria-label="To do"') && html.includes('<td>2</td>'))
  assert.match(html, /<button class="lk" data-a="open" data-url="https:\/\/example\.com\/d\?a=1&#38;b=2" data-f="md-0">the <em>design<\/em><\/button>/)
})

test('takes nothing of what a description holds as markup', () => {
  const told = [
    '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '<pre><img src=x onerror=alert(1)></pre>', 'a <b onclick="x()">b</b> c', '<details>\n<summary>More</summary>\n\nHidden <iframe src="x"></iframe>\n\n</details>',
    '[x](javascript:alert(1))', '![a" onload="x](https://example.com/i.png)', '`<i>`', '```\n<svg onload=x>\n```', '<pre>\n<img src=x\nonerror=alert(1)//\n</pre>', '<a href="javascript:x">y</a>', '[a]: javascript:x\n\n[a]', '"><img src=x>', '&lt;img src=x&gt;',
  ]
  for (const text of told) {
    const tags = [...markdown(text).matchAll(/<\/?([a-z0-9]+)([^>]*)>/gi)].filter(([, name]) => !['svg', 'path', 'circle'].includes(name!))
    assert.ok(tags.every(([, name]) => ['p', 'pre', 'code', 'button', 'ul', 'li'].includes(name!)), `${text} -> ${markdown(text)}`)
    assert.ok(!tags.some(([, , attributes]) => /\son\w+=/i.test(attributes!.replace(/"[^"]*"/g, ''))), text)
    assert.ok(!markdown(text).includes('data-url="javascript'), text)
  }
  // The words stay, an entity as its character.
  assert.ok(markdown('<details>\n<summary>More</summary>\n\nHidden\n\n</details>').includes('More'))
  assert.ok(markdown('a&nbsp;b & c').includes('a&nbsp;b &#38; c'))
})

test('a linked image is a link, as a button holds no other', () => {
  const html = markdown('[![Deploy](https://e.co/x.png)](https://e.co/deploy) ![Shot](https://e.co/y.png)')
  assert.deepEqual([...html.matchAll(/data-url="([^"]*)"[^>]*>([^<]*)</g)].map(m => [m[1], m[2]]), [['https://e.co/deploy', 'Deploy'], ['https://e.co/y.png', 'Shot']])
})

test('starts a description with its first words, without titles, code or marks', () => {
  assert.equal(markdownStart('# Title\n\nSplits the **total** in `three`.\n\n```\ncode\n```\n\n- one\n- two'), 'Splits the total in three . one two')
  assert.equal(markdownStart('\n<!-- template -->\n'), '')
})
