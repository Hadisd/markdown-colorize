// The page is cut into blocks that each know their exact place in the file, so one block can be
// swapped for an editor and written back. These tests check those places. Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { countBlockWords, listItemRanges, renderBlocks } from '../src/render.ts'
import { fitsReplacement } from '../editor/blockRanges.ts'
import { codeIndentOf, textEnd } from '../editor/partialEdit.ts'

const slices = (text: string, mdx = false): string[] =>
  renderBlocks(text, { mdx }).blocks.map((b) => text.slice(b.from, b.to))

test('plain Markdown: one block per paragraph, list, heading and code block', () => {
  const text = '# Title\n\nPara one\nstill one\n\n- a\n- b\n\n```js\nx\n```\n'
  assert.deepEqual(slices(text), ['# Title', 'Para one\nstill one', '- a\n- b', '```js\nx\n```'])
  const { blocks } = renderBlocks(text)
  assert.match(blocks[0].html, /<h1 id="user-content-title"><a class="anchor" href="#title"/)
  assert.match(blocks[2].html, /<ul>/)
})

test('front matter is its own block', () => {
  const text = '---\ntitle: Hi\n---\n\n# After\n'
  assert.deepEqual(slices(text), ['---\ntitle: Hi\n---', '# After'])
  assert.match(renderBlocks(text).blocks[0].html, /front matter/)
})

test('MDX: modules and components are their own blocks, Markdown stays Markdown', () => {
  const text = "import A from './a'\nimport B from './b'\n\n# Heading\n\n<Chart data={[1]} />\n\nText **here**\n"
  assert.deepEqual(slices(text, true), ["import A from './a'\nimport B from './b'", '# Heading', '<Chart data={[1]} />', 'Text **here**'])
  const { blocks } = renderBlocks(text, { mdx: true })
  assert.match(blocks[0].html, /mdx-module/)
  assert.match(blocks[2].html, /mdx-jsx/)
  assert.match(blocks[3].html, /<strong>here<\/strong>/)
})

test('reference links still resolve inside their own block', () => {
  const text = 'See [the docs][d] now.\n\n[d]: https://example.com/docs\n'
  const { blocks } = renderBlocks(text)
  assert.deepEqual(slices(text), ['See [the docs][d] now.', '[d]: https://example.com/docs'])
  assert.match(blocks[0].html, /href="https:\/\/example\.com\/docs"/)
})

test('math and diagram blocks stay whole', () => {
  const text = '$$\nx^2\n$$\n\n```mermaid\nflowchart LR\n  A --> B\n```\n'
  assert.deepEqual(slices(text), ['$$\nx^2\n$$', '```mermaid\nflowchart LR\n  A --> B\n```'])
  const { blocks } = renderBlocks(text)
  assert.match(blocks[0].html, /katex/)
  assert.match(blocks[1].html, /data-src=/)
})

test('directory trees get compact spacing without changing their text', () => {
  const tree = 'repo/\n├── src/\n│   └── app.ts\n└── README.md'
  for (const language of ['', 'text', 'bash']) {
    const block = renderBlocks('```' + language + '\n' + tree + '\n```').blocks[0]
    assert.match(block.html, /class="codeblock tree-block"/)
    assert.match(block.html, /repo\//)
    assert.match(block.html, /│   └── app\.ts/)
  }
  const ordinary = renderBlocks('```js\nconsole.log("├── src/")\n```').blocks[0]
  assert.doesNotMatch(ordinary.html, /tree-block/)
})

test('Windows line endings are normalized, and offsets follow the normalized text', () => {
  const text = '# A\r\n\r\nB\r\n'
  const normalized = text.replace(/\r\n/g, '\n')
  assert.deepEqual(slices(normalized), ['# A', 'B'])
  assert.equal(renderBlocks(text).blocks.length, 2)
})

test('headings are numbered in order across blocks', () => {
  const { toc } = renderBlocks('# One\n\ntext\n\n## Two\n\n# One\n')
  assert.deepEqual(
    toc.map((t) => t.id),
    ['one', 'two', 'one-1']
  )
})

test('the sample files cut into ordered, non-overlapping, non-empty blocks', () => {
  for (const file of readdirSync('examples')) {
    const text = readFileSync(`examples/${file}`, 'utf8').replace(/\r\n?/g, '\n')
    const { blocks } = renderBlocks(text, { mdx: file.endsWith('.mdx') })
    let end = 0
    for (const b of blocks) {
      assert.ok(b.from >= end, `${file}: block at ${b.from} overlaps the one before`)
      assert.ok(b.to > b.from, `${file}: empty block at ${b.from}`)
      assert.ok(b.to <= text.length, `${file}: block past the end`)
      assert.ok(text.slice(b.from, b.to).trim() !== '', `${file}: blank block`)
      end = b.to
    }
    assert.ok(blocks.length > 0, `${file}: no blocks`)
  }
})

test('replacing one block in the text changes only that block', () => {
  const text = '# One\n\nSecond paragraph\n\n- x\n'
  const { blocks } = renderBlocks(text)
  const second = blocks[1]
  const edited = text.slice(0, second.from) + 'Edited **text**' + text.slice(second.to)
  assert.equal(edited, '# One\n\nEdited **text**\n\n- x\n')
  assert.deepEqual(
    renderBlocks(edited).blocks.map((b) => edited.slice(b.from, b.to)),
    ['# One', 'Edited **text**', '- x']
  )
})

const html = (text: string): string =>
  renderBlocks(text).blocks.map((b) => b.html).join('')

test('footnotes: numbered by first use, linked both ways, each note its own block', () => {
  const text = 'Beta[^b] then alpha[^a] and beta again[^b].\n\n[^a]: Alpha note.\n[^b]: Beta note\n    with a second line.\n'
  const { blocks } = renderBlocks(text)
  assert.deepEqual(slices(text), ['Beta[^b] then alpha[^a] and beta again[^b].', '[^a]: Alpha note.', '[^b]: Beta note\n    with a second line.'])
  assert.match(blocks[0].html, /id="user-content-fnref-b"[^>]*><a href="#fn-b"[^>]*>1<\/a>/)
  assert.match(blocks[0].html, /href="#fn-a"[^>]*>2<\/a>/)
  assert.equal((blocks[0].html.match(/id="user-content-fnref-b"/g) ?? []).length, 1)
  assert.match(blocks[1].html, /id="user-content-fn-a"[^>]*><span class="fn-num">2<\/span>/)
  assert.match(blocks[2].html, /with a second line/)
  assert.match(blocks[2].html, /href="#fnref-b"/)
})

test('footnotes: the back link ends the last paragraph, not the first line', () => {
  const two = html('Text[^a]\n\n[^a]: First paragraph.\n\n    Second paragraph.\n')
  assert.match(two, /Second paragraph\. <a class="fn-back"[^>]*>↩<\/a><\/p>\s*<\/div><\/div>/)
  assert.equal((two.match(/fn-back/g) ?? []).length, 1)
  // A note that ends in code keeps the link inside the note, after the code.
  assert.match(html('Text[^a]\n\n[^a]: Note.\n\n        code\n'), /<\/pre><\/div><a class="fn-back"[^>]*>↩<\/a><\/div><\/div>/)
})

test('footnotes: an undefined reference and code stay plain text', () => {
  assert.match(html('Nothing[^x] here.'), /Nothing\[\^x\] here/)
  assert.doesNotMatch(html('```\n[^a]: not a note\n```\n\nText[^a]\n'), /fn-ref/)
})

test('==marked== text and :emoji: shortcodes', () => {
  assert.match(html('a ==very *big*== deal'), /<mark>very <em>big<\/em><\/mark>/)
  assert.doesNotMatch(html('if a == b and b == c'), /<mark>/)
  assert.match(html('Ship it :rocket: at 10:30:15 :nope:'), /Ship it 🚀 at 10:30:15 :nope:/)
  assert.match(html('`:rocket:`'), /:rocket:/)
})

test('callouts: extra kinds, custom titles, and the five GitHub ones', () => {
  assert.match(html('> [!NOTE]\n> Plain'), /callout-note"><div class="callout-title">Note<\/div><p>Plain/)
  assert.match(html('> [!bug] Crash on **save**\n> Steps follow'), /callout-caution"><div class="callout-title">Crash on <strong>save<\/strong><\/div><p>Steps follow/)
  assert.match(html('> [!success]\n> Done'), /callout-tip"><div class="callout-title">Success/)
  assert.doesNotMatch(html('> [!unknown]\n> text'), /class="callout/)
  // Formatting spanning the break stays balanced on both sides.
  assert.match(
    html('> [!NOTE] Custom **bold\n> title**\n> body'),
    /callout-title">Custom <strong>bold<\/strong><\/div><p><strong>title<\/strong>\nbody<\/p>/
  )
  assert.match(html('> [!NOTE] One<br>Two'), /callout-title">One<\/div><p>Two<\/p>/)
})

test('front matter: flat YAML becomes a property list, anything else stays code', () => {
  const flat = renderBlocks('---\ntitle: "Hi: there"\ndraft: false\ntags: [a, "b, c"]\nauthors:\n  - Ann\n  - Bo\n---\n\nBody\n').blocks[0].html
  assert.match(flat, /<dt>title<\/dt><dd><span class="v-str">Hi: there<\/span>/)
  assert.match(flat, /<span class="v-bool">false<\/span>/)
  assert.match(flat, /<span class="chip"><span class="v-str">b, c<\/span>/)
  assert.match(flat, /Ann.*Bo/)
  const nested = renderBlocks('---\nseo:\n  title: x\n---\n').blocks[0].html
  assert.match(nested, /<pre><code class="hljs">/)
  assert.match(renderBlocks('---\nt: <img src=x onerror=alert(1)>\n---\n').blocks[0].html, /&lt;img/)
})

test('footnote scan ignores every line of a fenced code block, and lists of maps stay code', () => {
  assert.doesNotMatch(html('```\nfirst line\n[^a]: not a note\n```\n\nText[^a]\n'), /fn-ref/)
  assert.doesNotMatch(html('~~~\nx\ny\n[^a]: no\n\nz\n~~~\n\nText[^a]\n'), /fn-ref/)
  assert.match(renderBlocks('---\nitems:\n  - name: x\n---\n').blocks[0].html, /<pre><code/)
  assert.match(renderBlocks('---\nitems:\n  - plain\n  - "q: r"\n---\n').blocks[0].html, /class="chip"/)
})

test('front matter: unindented lists, comments after quoted values, and quote escapes', () => {
  const fm = renderBlocks(
    "---\ntags:\n- one\n- two\ntitle: \"A \\\"quoted\\\" word\" # a comment\nnote: 'It''s fine'\nplain: value # comment\ninline: [\"a \\\"b, c\\\"\", 'it''s, ok']\nauthor: # todo\n---\n"
  ).blocks[0].html
  assert.match(fm, /class="chip"><span class="v-str">one<\/span>.*class="chip"><span class="v-str">two</)
  assert.match(fm, /<dd><span class="v-str">A &quot;quoted&quot; word<\/span><\/dd>/)
  assert.match(fm, /It's fine/)
  assert.match(fm, /<dd><span class="v-str">value<\/span><\/dd>/)
  assert.match(fm, /class="chip"><span class="v-str">a &quot;b, c&quot;<\/span><\/span><span class="chip"><span class="v-str">it's, ok<\/span>/)
  assert.match(fm, /<dt>author<\/dt><dd><span class="v-null">empty<\/span><\/dd>/)
  assert.doesNotMatch(fm, /comment|todo/)
  assert.match(renderBlocks('---\n- stray\n---\n').blocks[0].html, /<pre><code/)
})

test('link reference definitions: every block that uses them resolves them, and they show as written', () => {
  const text = '# T\n\n[![npm][badge]][url]\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n[badge]: https://img.shields.io/badge/npm-1.0-blue\n[url]: https://example.com/pkg\n'
  const page = renderBlocks(text)
  const defs = '[badge]: https://img.shields.io/badge/npm-1.0-blue\n[url]: https://example.com/pkg'
  assert.deepEqual(slices(text), ['# T', '[![npm][badge]][url]', '| a | b |\n|---|---|\n| 1 | 2 |', defs])
  assert.match(page.blocks[1].html, /<a href="https:\/\/example\.com\/pkg"[^>]*><span class="badge"/)
  assert.equal(page.blocks[3].html, `<div class="link-defs">${defs}</div>\n`)
  assert.equal(page.definitions, defs)
  // Typed into a block on their own, they stay in view (and are escaped like any text).
  assert.deepEqual(renderBlocks('  [a]: <https://a.a/?b=1&c=2> "<b>"\n').blocks, [
    { from: 2, to: 35, html: '<div class="link-defs">[a]: &lt;https://a.a/?b=1&amp;c=2&gt; &quot;&lt;b&gt;&quot;</div>\n' }
  ])
  // A block drawn on its own, as after an edit, is given the file's definitions.
  assert.match(html('See [the docs][d].'), /See \[the docs\]\[d\]\./)
  assert.match(renderBlocks('See [the docs][d].', { definitions: '[d]: https://example.com/docs' }).blocks[0].html, /<a href="https:\/\/example\.com\/docs"/)
  // They go in front, so a code fence left open at the end does not show them.
  const open = '[d]: https://example.com\n\nIntro [x][d]\n\n```js\nlet a = [1]\n'
  const blocks = renderBlocks(open).blocks
  assert.deepEqual(blocks.map((b) => open.slice(b.from, b.to)), ['[d]: https://example.com', 'Intro [x][d]', '```js\nlet a = [1]'])
  assert.match(blocks[1].html, /<a href="https:\/\/example\.com"/)
  assert.doesNotMatch(blocks[2].html, /example\.com/)
})

test('web addresses in text become links, beside :emoji: too', () => {
  assert.match(html('See https://example.com for more :rocket:'), /See <a href="https:\/\/example\.com"[^>]*>https:\/\/example\.com<\/a> for more 🚀/)
  assert.match(html('Run http://localhost:3000/:id/edit now'), /<a href="http:\/\/localhost:3000\/:id\/edit"/)
})

test('heading anchors are made as on GitHub, and the outline shows the text a reader sees', () => {
  const { toc } = renderBlocks('## my_function\n\n## Foo & Bar\n\n## 🚀 Launch\n\n## <img src="i.png" width="20"> Features\n\n## Tom &amp; Jerry\n\n## Install <a name="install"></a>\n')
  assert.deepEqual(toc.map((t) => t.id), ['my_function', 'foo--bar', '-launch', '-features', 'tom--jerry', 'install-'])
  assert.deepEqual(toc.map((t) => t.text), ['my_function', 'Foo & Bar', '🚀 Launch', 'Features', 'Tom & Jerry', 'Install'])
  // ² and ½ are dropped, Ⅻ is a letter; a repeat takes the first free number, never another's id.
  const ids = (md: string): string[] => renderBlocks(md).toc.map((t) => t.id)
  assert.deepEqual(ids('# x² + y½\n\n# Ⅻ\n'), ['x--y', 'ⅻ'])
  assert.deepEqual(ids('# a\n\n# a\n\n# a-1\n\n# a\n'), ['a', 'a-1', 'a-1-1', 'a-2'])
  // An anchor in HTML can be jumped to; no id can take one of the editor's own (#outline, #shell).
  assert.match(html('## Install <a name="install"></a>'), /<a id="user-content-install"><\/a>/)
  assert.match(html('## Outline'), /<h2 id="user-content-outline"><a class="anchor" href="#outline"/)
})

test('$$…$$ inside a sentence is drawn where it is; a $$ block still takes its own lines', () => {
  const inline = html('Euler: $$e^{i\\pi}+1=0$$, neat.')
  assert.match(inline, /^<p>Euler: <span class="math-block"><span class="katex-display">/)
  assert.match(inline, /<\/span>, neat\.<\/p>\n$/)
  assert.doesNotMatch(inline, /\$\$|<div/)
  assert.match(html('Before\n$$\nx^2\n$$\nAfter'), /^<p>Before<\/p>\n<div class="math-block">[\s\S]*<\/div>\n<p>After<\/p>\n$/)
})

test('links: any address without a scheme is a link, other schemes are not, and HTML entities count once', () => {
  const out = html('[a](CONTRIBUTING.md#setup) [b](page?x=1) [c](한국.md) [d](javascript:alert(1)) [e](JavaScript:alert(1))')
  assert.match(out, /<a href="CONTRIBUTING\.md#setup"/)
  assert.match(out, /<a href="page\?x=1"/)
  assert.match(out, /<a href="한국\.md"/)
  assert.doesNotMatch(out, /javascript/i)
  assert.match(
    html('<a href="https://x.com/?a=1&amp;b=2" title="Tom &amp; Jerry">x</a>'),
    /<a href="https:\/\/x\.com\/\?a=1&amp;b=2" data-href="https:\/\/x\.com\/\?a=1&amp;b=2" title="Tom &amp; Jerry">/
  )
  assert.match(html('<img alt="Tom &amp; Jerry" src="a.png">'), /data-alt="Tom &amp; Jerry"/)
  assert.doesNotMatch(html('<a href="java&#x09;script:alert(1)">x</a> <a href="javascript&#58;alert(1)">y</a>'), /href=/)
})

test('MDX: a component inside a sentence stays in it, and a fence inside a component stays in its block', () => {
  assert.match(
    renderBlocks('Press <Kbd>Ctrl</Kbd> to copy.\n', { mdx: true }).blocks[0].html,
    /^<p>Press <code class="ic">&lt;Kbd&gt;<\/code>Ctrl<code class="ic">&lt;\/Kbd&gt;<\/code> to copy\.<\/p>/
  )
  const text = '<Tabs>\n```js\nconst a = 1\n```\n</Tabs>\n'
  const { blocks } = renderBlocks(text, { mdx: true })
  assert.deepEqual(slices(text, true), ['<Tabs>\n```js\nconst a = 1\n```\n</Tabs>'])
  assert.equal((blocks[0].html.match(/class="codeblock/g) ?? []).length, 1)
  assert.match(blocks[0].html, /```js\nconst a = 1\n```\n.*Tabs/)
  // A line starting with backticks and an info string inside a fence does not close the fence.
  const nestedFence = '```md\n```js\nimport foo from "bar"\n```\n'
  const nested = renderBlocks(nestedFence, { mdx: true }).blocks
  assert.equal(nested.length, 1)
  assert.doesNotMatch(nested[0].html, /mdx-module/)
})

test('metaOnly gives the same block ranges, outline, words and definitions as a full render', () => {
  const text = '---\ntitle: Example\n---\n\n# A [x]\n\nSee [one][x] and [Two].\n\n> Quoted setext\n> -------------\n\n- item\n  ### In list\n\n[x]: /x\n[two]: /two\n  "title"\n'
  const full = renderBlocks(text)
  const meta = renderBlocks(text, { metaOnly: true })
  assert.deepEqual(meta.toc.map((h) => h.id), ['a-x', 'quoted-setext', 'in-list'])
  assert.deepEqual([meta.toc, meta.words, meta.definitions], [full.toc, full.words, full.definitions])
  assert.deepEqual(meta.blocks, full.blocks.map((b) => ({ from: b.from, to: b.to, html: '' })))
})

test('block replacements require a page redraw if the edit joins neighboring blocks', () => {
  const check = (before: string, edit: string, after: string): boolean => {
    const metadata = renderBlocks(before + edit + after, { metaOnly: true })
    const local = renderBlocks(edit).blocks
    return fitsReplacement(metadata.blocks, before.length, before.length + edit.length, local)
  }
  assert.equal(check('', '```js\nconst x = 1;', '\n\nNext paragraph.'), false)
  assert.equal(check('- First\n\n', '', '\n\n- Second'), false)
  assert.equal(check('Before\n\n', 'Edited text.', '\n\nAfter'), true)
})

test('editing the word count accounts for words that join across the edited block', () => {
  const count = countBlockWords('Earlier words\n東京', '도시\nLater words')
  assert.equal(count(''), 5)
  assert.equal(count(' middle '), 7)
  assert.equal(count('-part\nnew-'), 6)
  assert.equal(count(''), 5)
})

test('list item ranges keep nested indentation and exclude separators between items', () => {
  const text = '3. First\n   - Nested\n     - Deep\n   - Other\n\n4. Second\n\n   Continuation'
  const items = (ranges: ReturnType<typeof listItemRanges>) => ranges.map(({ from, to }) => text.slice(from, to))
  const parent = { item: 0, list: 0 }
  assert.deepEqual(items(listItemRanges(text)), ['3. First\n   - Nested\n     - Deep\n   - Other', '4. Second\n\n   Continuation'])
  assert.deepEqual(items(listItemRanges(text, [parent])), ['   - Nested\n     - Deep', '   - Other'])
  assert.deepEqual(items(listItemRanges(text, [parent, parent])), ['     - Deep'])
  assert.deepEqual(listItemRanges('- - Child', [parent]).map(({ from, to }) => [from, to]), [[2, 9]])
  // Under a task, with its box, also with blank lines between the items.
  for (const [task, want] of [['- [x] A\n  - b\n  - c\n- d', ['  - b', '  - c']], ['- [ ] A\n\n  - b\n\n  - [x] c\n\n- d', ['  - b', '  - [x] c']], ['- [x] A\n\n  More\n\n  - b', ['  - b']]] as const) {
    assert.deepEqual(listItemRanges(task, [parent]).map(({ from, to }) => task.slice(from, to)), want)
  }
})

test('a block gets only the reference definitions it uses, and its links still work', () => {
  const { definitions } = renderBlocks('[a]: /a\n[B\n  c]: /bc "t"\n[ foo ]: /foo\n')
  const html = renderBlocks('Go [here][b  C], [a], or [ foo ].', { definitions }).blocks[0].html
  assert.match(html, /href="\/bc"/)
  assert.match(html, /href="\/a"/)
  assert.match(html, /href="\/foo"/)
})

test('data:image tags keep width and height attributes', () => {
  const src = 'data:image/png;base64,iVBORw0KGgo='
  assert.match(html(`<img src="${src}" width="200px" height="100" alt="pic">`), /<img class="md-img" src="data:image\/png;base64,iVBORw0KGgo=" alt="pic" width="200" height="100">/)
  assert.match(html(`<img src="${src}" height="48">`), /style="height:48px"/)
})

test('the word count while editing leaves out front matter, as the page does', () => {
  const doc = (before: string, block: string, after: string) => renderBlocks(before + block + after).words
  const cases: [string, string, string][] = [
    ['---\ntitle: Many words in here\n---\n\nIntro text\n\n', 'Edited block', '\n\nOutro'],
    ['', '---\ntitle: Many words here\n---', '\n\nBody text'],
    ['', 'Plain first block', '\n\nBody text'],
    ['---\ntitle: x\n', 'still front', '\n---\n\nBody'],
    ['', '---', '\n\nNot front matter']
  ]
  for (const [before, block, after] of cases) {
    assert.equal(countBlockWords(before, after)(block), doc(before, block, after), JSON.stringify(before + block + after))
  }
  // Typing the front matter's opening line in the first block changes what counts.
  const after = '\ntitle: Hidden words\n---\n\nBody'
  const count = countBlockWords('', after)
  assert.equal(count('Intro'), doc('', 'Intro', after))
  assert.equal(count('---'), doc('', '---', after))
  assert.equal(count('---'), 1)
})

test('a code line indents with the indentation its code block uses', () => {
  assert.equal(codeIndentOf('def f():\n    return 1\n'), '    ')
  assert.equal(codeIndentOf('if (a) {\n  b()\n    c()\n}'), '  ')
  assert.equal(codeIndentOf('func f() {\n\treturn\n}'), '\t')
  assert.equal(codeIndentOf('/**\n * doc\n */\nx'), '  ')
  assert.equal(codeIndentOf('flat'), '  ')
})

test('cached blocks draw the same as fresh ones, and heading ids and notes stay numbered per page', () => {
  const text = '# Intro\n\nSome *text* with $x$ and `# not a heading`.\n\n# Intro\n\n- item\n  # Intro\n\nA note[^n].\n\n[^n]: The note.\n\n```sh\n# comment\n```\n'
  const first = renderBlocks(text)
  assert.deepEqual(renderBlocks(text), first)
  // The same blocks in another page: headings are numbered for that page, not taken from the cache.
  const other = renderBlocks('# Intro\n\n' + text)
  assert.deepEqual(other.toc.map((h) => h.id), ['intro', 'intro-1', 'intro-2', 'intro-3'])
  assert.match(other.blocks[other.blocks.length - 1].html, /# comment/)
  // A page without $ draws the same text without math.
  assert.notEqual(renderBlocks('Price $5 and $6.').blocks[0].html, renderBlocks('Price 5 and 6.').blocks[0].html)
})

test('the outline pass finds every heading a full render draws, also in lists, quotes, tasks and notes', () => {
  const cases = [
    '# A\n\nText with # inside and a [link](#a).\n\n```sh\n# comment\n```\n\nSetext\n======\n\nOther\n-----',
    '- item\n  # In item\n- [ ] # In task\n- [x] ## Done task\n\n1) ### Numbered\n\n> # Quoted\n>\n> - ## Quoted item',
    'Note[^1].\n\n[^1]: # In a note\n\n> [!NOTE]\n> ## In a callout',
    '   # Indented\n\n<details>\n\n## In details\n\n</details>\n\n#NotAHeading\n\n# Same\n\n# Same'
  ]
  for (const text of cases) {
    const ids = (r: ReturnType<typeof renderBlocks>) => r.toc.map((h) => `${h.depth}:${h.id}`)
    const full = renderBlocks(text)
    assert.deepEqual(ids(renderBlocks(text, { metaOnly: true })), ids(full), text)
    assert.deepEqual(ids(renderBlocks(text, { metaOnly: true })), ids(full), 'from the heading cache: ' + text)
  }
})

test('a tilde before a code span keeps the code span and makes no strikethrough', () => {
  const html = renderBlocks('~`14–15` replaced by `~2.5–2.7` molecules, ~`22` within `0.60 nm`.').blocks[0].html
  assert.match(html, /~<code[^>]*>14–15<\/code>/)
  assert.match(html, /<code[^>]*>~2\.5–2\.7<\/code>/)
  assert.match(html, /~<code[^>]*>22<\/code>/)
  assert.match(html, /<code[^>]*>0\.60 nm<\/code>/)
  assert.doesNotMatch(html, /<del>/)
})

test('images on their own lines inside HTML keep the gap between them', () => {
  const html = renderBlocks('<div align="center">\n\n<img src="a.png" />\n\n<img src="b.png" />\n\n</div>\n').blocks.map((b) => b.html).join('')
  assert.match(html, /data-img="a\.png"[^]*?<\/span>\s+<span class="img-ph"[^>]*data-img="b\.png"/)
})

test('an image written in as data is not counted as words', () => {
  const data = 'data:image/png;base64,' + 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='.repeat(50)
  const page = `Two words.\n\n![Figure one](${data})\n\n<img src="${data}" alt="x">\n`
  assert.equal(renderBlocks(page).words, renderBlocks('Two words.\n\n![Figure one]()\n\n<img src="" alt="x">\n').words)
  assert.equal(countBlockWords('Two words.\n\n', '\n')(`![Figure one](${data})`), renderBlocks('Two words.\n\n![Figure one]()\n').words)
})

test('a heading is found on any line of a block, and not inside a long line', () => {
  const long = 'x'.repeat(200_000) + ' # not a heading'
  const html = renderBlocks(`> quote\n> ## Quoted heading\n\n${long}\n\nSetext\n---\n`).blocks.map((b) => b.html).join('')
  assert.match(html, /<h2 id="user-content-quoted-heading"/)
  assert.match(html, /<h2 id="user-content-setext"/)
  assert.doesNotMatch(html, /<h1[^>]*>not a heading/)
})

test('names every JavaScript object has are ordinary text in the document', () => {
  for (const name of ['constructor', '__proto__', 'hasOwnProperty']) {
    const { blocks } = renderBlocks(`# Hi\n\n\`\`\`${name}\na < b\n\`\`\`\n`)
    assert.equal(blocks.length, 2)
    assert.match(blocks[1].html, /a &lt; b/)
  }
  assert.equal(renderBlocks('# a &constructor; b').toc[0].text, 'a &constructor; b')
  assert.match(renderBlocks('![x](https://img.shields.io/badge/a-b-constructor)').blocks[0].html, /--b:var\(--lav\)/)
})

test('of two definitions with one label the first counts, and a label can hold an escaped bracket', () => {
  const html = renderBlocks('[same] and [a \\] b]\n\n[same]: /first\n[SAME]: /second\n[a \\] b]: /escaped\n').blocks[0].html
  assert.match(html, /href="\/first"/)
  assert.doesNotMatch(html, /second/)
  assert.match(html, /href="\/escaped"/)
})

test('footnotes: empty fences, multi-backtick code, 1-char word before [^1]:, and non-ASCII labels', () => {
  // Empty fenced code block must not swallow subsequent footnotes.
  const afterEmptyFence = html('```\n```\n\nText[^1].\n\n[^1]: Real note.\n')
  assert.match(afterEmptyFence, /class="fn-ref"/)
  assert.match(afterEmptyFence, /class="fn-def"/)
  // Multi-backtick inline code containing [^a] is ignored by footnote scanning.
  assert.doesNotMatch(html('`` `[^a]` ``\n\n[^a]: Unused\n'), /class="fn-ref"/)
  // A 1-char word before [^1]: inside a paragraph must NOT split the paragraph into a footnote definition.
  const midSentence = renderBlocks('A[^1]: it works!\n\n[^1]: Actual note.\n')
  assert.equal(midSentence.blocks.length, 2)
  assert.match(midSentence.blocks[0].html, /^<p>A<sup class="fn-ref"[^>]*>.*<\/sup>: it works!<\/p>\n$/)
  assert.match(midSentence.blocks[1].html, /Actual note/)
  // Non-ASCII footnote labels must get distinct ids (not collide on "_").
  const korean = html('One[^각주] and two[^메모].\n\n[^각주]: First.\n[^메모]: Second.\n')
  assert.match(korean, /id="user-content-fn-각주"/)
  assert.match(korean, /id="user-content-fn-메모"/)
})

test('local paths with /badge/ stay local images, and quoted > inside HTML tags stays valid', () => {
  const localBadge = html('![Logo](images/badge/my-cool-logo.png) ![](assets/badge.svg)')
  assert.match(localBadge, /class="img-ph" data-img="images\/badge\/my-cool-logo\.png"/)
  assert.match(localBadge, /class="img-ph" data-img="assets\/badge\.svg"/)
  assert.doesNotMatch(localBadge, /class="badge"/)
  assert.match(html('<img alt="a > b" src="pic.png">'), /data-img="pic\.png" data-alt="a &gt; b"/)
  assert.match(html('<a href="https://example.com" title="x > y">link</a>'), /title="x &gt; y"/)
  assert.match(html('![](data:image/avif;base64,AAAA)'), /<img class="md-img" src="data:image\/avif;base64,AAAA"/)
})

test('incremental block rendering matches a cold render across adversarial edits', () => {
  const cold = (src: string, metaOnly = false) => {
    // Force full lexing by rendering a tiny unrelated document first so the incremental snapshot misses.
    renderBlocks('---\nx: 1\n---\n\nreset', { metaOnly: true })
    return renderBlocks(src, { metaOnly })
  }
  const chunks = [
    '# Title',
    'Intro paragraph with [ref][r1] and **bold**.',
    '```python\n# comment\ndef f(x):\n    return x + 1\n```',
    '- item one\n- item two',
    '## Section A',
    '> quote with *em*',
    '<div align="center">\n\n**Centered**\n\n</div>',
    '| a | b |\n| - | - |\n| 1 | 2 |',
    '## Section B',
    'Math $x + y$ and :rocket: and ==mark==.',
    'Note[^n1] here.',
    '[^n1]: Footnote body.',
    '[r1]: https://example.com/1',
    'Closing paragraph.'
  ]
  const mutations = [
    'Edited paragraph text.',
    '## Renamed Heading',
    '```js\n// unclosed fence',
    '- new list item',
    '<div>',
    '</div>',
    '---\ntitle: front\n---',
    '$$\nx^2 + y^2\n$$',
    '[r1]: https://example.com/changed',
    '[^n2]: Another note.',
    '    indented code block',
    ''
  ]
  let state = [...chunks]
  let seed = 42
  const next = (n: number) => (seed = (seed * 1664525 + 1013904223) % 4294967296) % n
  let doc = state.join('\n\n') + '\n'
  renderBlocks(doc)
  for (let i = 0; i < 120; i++) {
    const idx = next(state.length)
    const op = next(4)
    const prevDoc = doc
    if (op === 0) state[idx] = mutations[next(mutations.length)]
    else if (op === 1) state.splice(idx, 0, mutations[next(mutations.length)])
    else if (op === 2 && state.length > 3) state.splice(idx, 1)
    else state[idx] = chunks[next(chunks.length)]
    const sep = next(5) === 0 ? '\n' : '\n\n'
    doc = state.filter((s) => s !== '').join(sep) + '\n'
    // Warm up snapshot with prevDoc, then incrementally render doc:
    renderBlocks(prevDoc)
    const incFull = renderBlocks(doc)
    const refFull = cold(doc)
    assert.deepEqual(incFull, refFull, `full edit ${i}`)
    renderBlocks(prevDoc)
    const incMeta = renderBlocks(doc, { metaOnly: true })
    const refMeta = cold(doc, true)
    assert.deepEqual(incMeta, refMeta, `meta edit ${i}`)
  }
})

// ---- a redraw after an edit reuses blocks; it must give what a first draw gives ----

const afterEdit = (before: string, after: string): string[] => {
  renderBlocks(before, {})
  return renderBlocks(after, {}).blocks.map((b) => b.html)
}
const FOUR = 'One\n\nTwo\n\nThree\n\nFour'

test('an <a> that is never closed does not stop the links in later blocks', () => {
  const html = renderBlocks('Read <a href="q">this\n\nSee http://open.tag', {}).blocks[1].html
  assert.match(html, /<a href="http:\/\/open\.tag"/)
})

test('link definitions inside <details> survive an edit elsewhere', () => {
  const page = (first: string): string =>
    `${first}\n\n${FOUR}\n\n<details>\n\n[wrapped]: http://x.y\n\n</details>\n\n${FOUR}\n\nSee [it][wrapped].\n\nLast`
  assert.match(afterEdit(page('Start'), page('Starts')).at(-2)!, /<a href="http:\/\/x\.y"/)
})

test('link definitions inside a quote or a list count for the whole page, also after an edit', () => {
  for (const holder of ['> [inside]: http://x.y', '- [inside]: http://x.y']) {
    const page = (first: string): string => `${first}\n\n${FOUR}\n\n${holder}\n\n${FOUR}\n\nSee [it][inside].\n\nLast`
    for (const html of [renderBlocks(page('A')).blocks.map((b) => b.html), afterEdit(page('B'), page('Bc'))]) {
      assert.match(html.at(-2)!, /<a href="http:\/\/x\.y"/)
    }
  }
})

test('a $$ typed far below closes the formula above it', () => {
  const page = (end: string): string => `${FOUR}\n\ntext\n$$ a\n\n${FOUR}\n\nb${end}\n\nLast`
  const html = afterEdit(page(''), page(' $$'))
  assert.ok(html.some((h) => h.includes('math-block')))
  assert.equal(html.length, 7)
})

test('typing at the end of a block stays inside what closes or underlines it', () => {
  // `|` marks the place.
  for (const marked of [
    'Text|', '- a\n- b|', '> quote|', '# Title|', 'Title|\n===', 'Title|\n---', '```js\na|\n```', '```\n|\n```', '```js\n|```', '~~~\na|\n~~~',
    '- a\n\n  ```\n  b|\n  ```', '> ```\n> a|\n> ```', '$$\nx|\n$$', '$$x|$$', 'both $$x$$|', '---\nt: 1|\n---', '```js\nnot closed|'
  ]) assert.equal(textEnd(marked.replace('|', '')), marked.indexOf('|'), marked)
})
