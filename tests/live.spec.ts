// Checks what the block editor colors, without a browser: it builds the decorations for an editor
// state and reads them back. Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EditorState } from '@codemirror/state'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { buildDecorations, colorField, htmlToRanges, refreshCodeColors } from '../src/live/colors.ts'
import { continueOrLeave, pasteMarkdown, tableCells } from '../src/live/commands.ts'

const options = {
  highlight: (code: string, lang: string) =>
    lang === 'ts' ? '<span class="hljs-keyword">const</span> a = <span class="hljs-number">1</span>' : code
}

type Found = { from: number; to: number; cls: string; point: boolean }

const decorate = (doc: string): Found[] => {
  const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] })
  const out: Found[] = []
  const colors = buildDecorations(state, options)
  for (const layer of [colors.syntax, colors.code]) {
    layer.between(0, doc.length, (from, to, value) => {
      out.push({ from, to, cls: String(value.spec.class ?? ''), point: value.point })
    })
  }
  return out
}

const has = (found: Found[], test: (f: Found) => boolean): boolean => found.some(test)

const DOC = '# Title\n\nSome **bold** and `code` and [link](https://x.y).\n\n- [ ] todo\n- item\n\n> quoted\n\n```ts\nconst a = 1\n```\n'

test('nothing is hidden: every Markdown symbol stays visible', () => {
  const f = decorate(DOC)
  // line styles are zero-length "point" decorations; a replace that hides text would span a range
  assert.ok(!has(f, (x) => x.point && x.to > x.from), 'no decoration replaces or hides text')
})

test('symbols are dimmed and the text between them is styled', () => {
  const f = decorate(DOC)
  assert.ok(has(f, (x) => x.cls.includes('cm-h1')))
  assert.ok(has(f, (x) => x.cls === 'cm-syntax' && x.from === 0 && x.to === 1), 'the # is dim')
  const bold = DOC.indexOf('**bold**')
  assert.ok(has(f, (x) => x.cls === 'cm-syntax' && x.from === bold && x.to === bold + 2))
  assert.ok(has(f, (x) => x.cls === 'cm-strong' && x.from === bold + 2 && x.to === bold + 6))
  const code = DOC.indexOf('`code`')
  assert.ok(has(f, (x) => x.cls === 'cm-ic' && x.from === code && x.to === code + 6))
})

test('links, list marks, task boxes and quotes are colored', () => {
  const f = decorate(DOC)
  const link = DOC.indexOf('[link]')
  assert.ok(has(f, (x) => x.cls === 'cm-link' && x.from === link + 1 && x.to === link + 5))
  assert.ok(has(f, (x) => x.cls === 'cm-syntax' && x.from === link + 5), 'the address is dim')
  const task = DOC.indexOf('- [ ]')
  assert.ok(has(f, (x) => x.cls === 'cm-listmark' && x.from === task && x.to === task + 1))
  assert.ok(has(f, (x) => x.cls === 'cm-syntax' && x.from === task + 2 && x.to === task + 5), 'the [ ] box')
  assert.ok(has(f, (x) => x.cls.includes('cm-quote')))
})

test('fenced code takes its colors from the highlighter, character for character', () => {
  const f = decorate(DOC)
  const code = DOC.indexOf('const a = 1')
  assert.ok(has(f, (x) => x.cls === 'hljs-keyword' && x.from === code && x.to === code + 5))
  assert.ok(has(f, (x) => x.cls === 'hljs-number' && x.from === code + 10 && x.to === code + 11))
  assert.ok(has(f, (x) => x.cls.includes('cm-codeblock')))
})

test('typing maps existing code colors without highlighting until the idle refresh', () => {
  const seen: string[] = []
  const field = colorField({ highlight: (code) => {
    seen.push(code)
    return `<span class="hljs-keyword">${code}</span>`
  } })
  const doc = '```js\nconst a = 1\n```'
  let state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), field] })
  assert.deepEqual(seen, ['const a = 1'])
  for (const insert of ['2', '3']) {
    state = state.update({ changes: { from: state.doc.toString().indexOf('1'), insert } }).state
    assert.equal(seen.length, 1, 'keystrokes must not call the expensive highlighter')
    assert.equal(state.field(field).pending, true)
    assert.ok(state.field(field).code.size > 0, 'existing colors stay visible')
  }
  state = state.update({ effects: refreshCodeColors.of(null) }).state
  assert.deepEqual(seen, ['const a = 1', 'const a = 231'])
  assert.equal(state.field(field).pending, false)
})

test('directory tree lines are compact while editing', () => {
  const tree = '```text\nrepo/\n├── src/\n│   └── app.ts\n└── README.md\n```'
  const found = decorate(tree)
  const lines = found.filter((x) => x.point && x.cls.includes('cm-tree'))
  assert.equal(lines.length, tree.split('\n').length)
  assert.ok(lines.every((x) => x.cls.includes('cm-codeblock')))
  assert.ok(!has(decorate(DOC), (x) => x.cls.includes('cm-tree')))
})

test('a badge keeps both its link and its picture styled', () => {
  const doc = '[![python](https://img.shields.io/badge/p-1-blue.svg)](https://x.y)'
  const f = decorate(doc)
  assert.ok(has(f, (x) => x.cls === 'cm-syntax' && x.from === 0 && x.to === 1))
  assert.ok(has(f, (x) => x.cls === 'cm-syntax' && x.from === 1 && x.to === doc.indexOf('](https://x.y)')), 'the inner image')
})

test('front matter is not styled as Markdown', () => {
  const doc = '---\ntitle: A *b*\n---\n\n# Real heading\n'
  const f = decorate(doc)
  assert.ok(has(f, (x) => x.cls.includes('cm-front') && x.from === 0))
  assert.ok(!has(f, (x) => x.cls.includes('cm-em') && x.from < 20))
  assert.ok(has(f, (x) => x.cls.includes('cm-h1')))
})

test('htmlToRanges maps highlight.js HTML back onto the plain code', () => {
  const html = '<span class="hljs-keyword">if</span> (a &lt; b &amp;&amp; <span class="hljs-title function_">f</span>)'
  const r = htmlToRanges(html)
  assert.deepEqual(r, [
    { from: 0, to: 2, cls: 'hljs-keyword' },
    { from: 13, to: 14, cls: 'hljs-title function_' }
  ])
  assert.equal(htmlToRanges('<span class="x">unclosed'), null)
})

test('footnote marks and ==highlights== are colored, but not inside code', () => {
  const doc = 'Note[^1] and ==mark== but `[^2] ==x==` stays.\n\n[^1]: text\n'
  const f = decorate(doc)
  const ref = doc.indexOf('[^1]')
  assert.ok(has(f, (x) => x.cls === 'cm-fnref' && x.from === ref && x.to === ref + 4))
  const m = doc.indexOf('==mark==')
  assert.ok(has(f, (x) => x.cls === 'cm-mark' && x.from === m + 2 && x.to === m + 6))
  assert.ok(has(f, (x) => x.cls === 'cm-syntax' && x.from === m && x.to === m + 2))
  const code = doc.indexOf('`[^2]')
  assert.ok(!has(f, (x) => (x.cls === 'cm-fnref' || x.cls === 'cm-mark') && x.from > code && x.from < code + 12))
  assert.ok(has(f, (x) => x.cls === 'cm-fnref' && x.from === doc.indexOf('[^1]:')))
})

test('tableCells finds each cell between unescaped pipes', () => {
  const line = '| a | b \\| c | `x|y` |'
  assert.deepEqual(
    tableCells(line).map((c) => line.slice(c.from, c.to)),
    [' a ', ' b \\| c ', ' `x|y` ']
  )
})

test('a footnote mark is not styled as a link', () => {
  const doc = 'See[^1] and [plain] here.\n\n[^1]: note\n'
  const f = decorate(doc)
  assert.ok(!has(f, (x) => x.cls === 'cm-link' && x.from === 3), 'no link style on [^1]')
  assert.ok(has(f, (x) => x.cls === 'cm-fnref' && x.from === 3 && x.to === 7))
  assert.ok(has(f, (x) => x.cls === 'cm-link' && x.from === doc.indexOf('[plain]')), 'ordinary brackets unchanged')
})

test('Enter continues a list, and on an empty item ends it', () => {
  const enter = (doc: string): string => {
    let state = EditorState.create({ doc, selection: { anchor: doc.length }, extensions: [markdown({ base: markdownLanguage })] })
    assert.ok(continueOrLeave({ state, dispatch: (tr) => { state = tr.state } }), doc)
    const { head } = state.selection.main
    return state.sliceDoc(0, head) + '|' + state.sliceDoc(head)
  }
  assert.equal(enter('- a'), '- a\n- |')
  assert.equal(enter('- a\n- '), '- a\n\n|')
  assert.equal(enter('- a\n- b\n- '), '- a\n- b\n\n|')
  assert.equal(enter('1. a\n2. '), '1. a\n\n|')
  assert.equal(enter('- [ ] a\n- [ ] '), '- [ ] a\n\n|')
  assert.equal(enter('- a\n  - b\n  - '), '- a\n  - b\n- |') // out one level first
  assert.equal(enter('> - a\n> - '), '> - a\n>\n> |')
  assert.equal(enter('- a\n\n- '), '- a\n\n|')
})

test('pasted Markdown fits in with the text around it', () => {
  /** `text` pasted at | in `open`; null when it goes in as it is. */
  const paste = (open: string, text: string): string | null => {
    const at = open.indexOf('|')
    let state = EditorState.create({ doc: open.replace('|', ''), selection: { anchor: at } })
    const view = { get state() { return state }, dispatch: (spec: Parameters<EditorState['update']>[0]) => { state = state.update(spec).state } }
    if (!pasteMarkdown(text, view as never)) return null
    const { head } = state.selection.main
    return `${state.sliceDoc(0, head)}|${state.sliceDoc(head)}`
  }
  assert.equal(paste('- a|\n- c', '- b\n'), '- a\n- b|\n- c', 'an item under an item')
  assert.equal(paste('  1. a|', '7. b'), '  1. a\n7. b|', 'a numbered one')
  assert.equal(paste('Text|', '- b'), 'Text\n\n- b|', 'a list after a text')
  assert.equal(paste('- a|', '## H'), '- a\n\n## H|', 'a heading after a list')
  assert.equal(paste('## A|', '## B'), '## A\n\n## B|', 'a heading after a heading')
  assert.equal(paste('x **a**|', '**b** y'), 'x **ab** y|', 'bold after bold')
  assert.equal(paste('|`b`', '`a`'), '`a|b`', 'code before code')
  for (const [open, text] of [['Te|xt', '- b'], ['|', '- b'], ['Text|', 'words'], ['Text|', '#1 -x'], ['**a**|', ' **b**']]) assert.equal(paste(open, text), null, `${open} + ${text}`)
})
