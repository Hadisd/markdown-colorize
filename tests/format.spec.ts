// Inline formats put on and taken off a selection. Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { formatRange, formatsAt, sourceRange, type Format } from '../editor/format.ts'
import { renderBlocks } from '../src/render.ts'

/** «» marks the selection, before and after. */
const run = (marked: string, kind: Format): string | null => {
  const from = marked.indexOf('«')
  const to = marked.indexOf('»') - 1
  const text = marked.replace(/[«»]/g, '')
  const e = formatRange(text, from, to, kind)
  if (!e) return null
  const out = text.slice(0, e.from) + e.insert + text.slice(e.to)
  return `${out.slice(0, e.selFrom)}«${out.slice(e.selFrom, e.selTo)}»${out.slice(e.selTo)}`
}

test('puts each format on, and takes it off again', () => {
  const on: [Format, string][] = [['bold', 'a **«b c»** d'], ['italic', 'a *«b c»* d'], ['strike', 'a ~~«b c»~~ d'], ['mark', 'a ==«b c»== d'], ['code', 'a `«b c»` d']]
  for (const [kind, want] of on) {
    assert.equal(run('a «b c» d', kind), want)
    assert.equal(run(want, kind), 'a «b c» d')
  }
})

test('spaces at the ends stay outside the markers', () => {
  assert.equal(run('a« b »c', 'bold'), 'a **«b»** c')
})

test('formats stack, and each comes off alone', () => {
  assert.equal(run('**«x»**', 'italic'), '***«x»***')
  assert.equal(run('***«x»***', 'bold'), '*«x»*')
  assert.equal(run('***«x»***', 'italic'), '**«x»**')
  assert.equal(run('~~**«x»**~~', 'strike'), '**«x»**')
  assert.equal(run('«~~**x**~~»', 'bold'), '~~«x»~~'.replace('~~«x»~~', '«~~x~~»'))
})

test('a part of a bold run takes the whole run off, and a wider selection swallows it', () => {
  assert.equal(run('**one «two» three**', 'bold'), 'one «two» three')
  assert.equal(run('«one **two** three»', 'bold'), '**«one two three»**')
  assert.equal(run('**one «two** three»', 'bold'), '**«one two three»**')
})

test('formats never cross each other', () => {
  assert.equal(run('*one «two* three»', 'bold'), '**«*one two* three»**')
  assert.equal(run('a `b «c»` d', 'bold'), 'a **«`b c`»** d')
  // Taking in one format can reach into another: that one is taken in too.
  assert.equal(run('~~a *b~~ «c* d»', 'bold'), '**«~~a *b~~ c* d»**')
})

test('links: wraps the text and leaves the cursor in the address, or unwraps', () => {
  assert.equal(run('see «docs» now', 'link'), 'see [docs](«») now')
  assert.equal(run('see [«docs»](https://a.b/c_d) now', 'link'), 'see «docs» now')
  assert.equal(run('see [«docs»](https://a.b/c_d) now', 'bold'), 'see [**«docs»**](https://a.b/c_d) now')
  assert.equal(run('«a [b](c) d»', 'link'), null)
})

test('list and heading marks are left alone; a selection over several items is refused', () => {
  assert.equal(run('«- [ ] do it»', 'bold'), '- [ ] **«do it»**')
  assert.equal(run('«## Title»', 'italic'), '## *«Title»*')
  assert.equal(run('- «one\n- two»', 'bold'), null)
  assert.equal(run('«one\n\ntwo»', 'bold'), null)
  assert.equal(run('«one\ntwo»', 'bold'), '**«one\ntwo»**')
})

test('stars, underscores and dollars that are not markers do not confuse it', () => {
  assert.deepEqual([...formatsAt('snake_case_name', 5, 9)!], [])
  assert.deepEqual([...formatsAt('2 * 3 * 4', 4, 5)!], [])
  assert.deepEqual([...formatsAt('* **a** b', 4, 5)!], ['bold'])
  assert.equal(run('a \\*«b»\\* c', 'italic'), 'a \\**«b»*\\* c')
  assert.equal(run('say «`x`» y', 'code'), 'say «x» y')
  assert.equal(run('«a `b` c»', 'code'), '`` «a `b` c» ``')
})

test('finds text of the page in its Markdown', () => {
  const find = (raw: string, before: string, selected: string): string | null => {
    const at = sourceRange(raw, before, selected)
    return at && raw.slice(at.from, at.to)
  }
  assert.equal(find('Some **bold** text', 'Some ', 'bold'), 'bold')
  assert.equal(find('Some **bold** text', 'So', 'me bold te'), 'me **bold** te')
  assert.equal(find('A [docs](https://sub.example/sub) sub', 'A docs ', 'sub'), 'sub')
  assert.deepEqual(sourceRange('A [docs](https://sub.example/sub) sub', 'A docs ', 'sub'), { from: 34, to: 37 })
  assert.equal(find('- [x] x marks', '', 'x marks'), 'x marks')
  assert.deepEqual(sourceRange('- [x] x marks', '', 'x'), { from: 6, to: 7 })
  assert.equal(find('> [!NOTE]\n> Not here', '', 'Not'), 'Not')
  assert.deepEqual(sourceRange('> [!NOTE] Not\n> Not here', '', 'Not'), { from: 16, to: 19 })
  assert.equal(find('$x+y$ and y', ' and ', 'y'), 'y')
  assert.equal(find('one two', 'zzz', 'two'), null)
  assert.equal(find('abc', '', 'ac'), null) // close, but not the same text
})

test('what it writes is what the page draws', () => {
  const tag = { bold: 'strong', italic: 'em', strike: 'del', mark: 'mark', code: 'code' } as const
  for (const text of ['Plain words here', '- item with words', '## Head words', 'a **b words** c', 'a [link words](https://x.y) c', '*it words* x']) {
    for (const kind of Object.keys(tag) as (keyof typeof tag)[]) {
      const from = text.indexOf('words')
      const has = formatsAt(text, from, from + 5)!.has(kind)
      const e = formatRange(text, from, from + 5, kind)!
      const html = renderBlocks(text.slice(0, e.from) + e.insert + text.slice(e.to)).blocks[0].html
      assert.equal(new RegExp(`<${tag[kind]}[^>]*>[^]*words[^]*</${tag[kind]}>`).test(html), !has, `${kind}: ${text}`)
    }
  }
})
