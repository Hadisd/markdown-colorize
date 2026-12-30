// Inline formats put on and taken off a selection. Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cutText, formatRange, formatsAt, joined, markLength, onlyText, sourceRange, type Format } from '../editor/format.ts'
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

test('taking text out keeps the formats around it whole', () => {
  // « and » in the first text mark what is taken out, | in the second where the cursor is.
  const cut = (marked: string, tidy = true): string => {
    const from = marked.indexOf('«')
    const { text, at } = cutText(marked.replace(/[«»]/g, ''), from, marked.indexOf('»') - 1, tidy)
    return `${text.slice(0, at)}|${text.slice(at)}`
  }
  for (const [before, after] of [
    ['a «b» c', 'a | c'],
    ['a **«bold»** c', 'a | c'],
    ['a ***«both»*** c', 'a | c'],
    ['a **bo«ld** c» d', 'a **bo**| d'],
    ['a «b **bo»ld** c', 'a |**ld** c'],
    ['*a«b* c *d»e*', '*a|e*'],
    ['**a«b** c *d»e*', '**a**|*e*'],
    ['x [li«nk](u.md) y» z', 'x [li](u.md)| z'],
    ['**a**« x »**b**', '**a|b**'],
    ['[a«b](u) c [d»e](u)', '[a|e](u)'],
    ['[a«b](u) c [d»e](v)', '[a](u)|[e](v)'],
    ['x «y [li»nk](u.md) z', 'x |[nk](u.md) z'],
    ['x [«link»](u(1).md) z', 'x | z'],
    ['`a«b` c» d', '`a`| d'],
    ['~~a«b~~ ==c»d==', '~~a~~|==d=='],
    ['x **«one »two** y', 'x **|two** y'],
    ['x **one« two»** y', 'x **one|** y'],
    ['x **one «two»** y', 'x **one|** y'],
    ['x**«one» two** y', 'x **|two** y'],
    ['a\\«*»b', 'a|b'],
    ['a «&»amp; b', 'a | b'],
    ['no * mark «here» * or', 'no * mark | * or']
  ]) assert.equal(cut(before), after, before)
  assert.equal(cut('a **«bold»** c', false), 'a **|** c')
  assert.equal(cut('a« **bold»** c', false), 'a| c')
  assert.equal(cut('a **«bold** c»', false), 'a |')
  assert.equal(cut('a **«one »two** c', false), 'a **|two** c')
})

test('a part of the text has whole formats of its own', () => {
  const only = (marked: string): string => {
    const from = marked.indexOf('«')
    return onlyText(marked.replace(/[«»]/g, ''), from, marked.indexOf('»') - 1)
  }
  for (const [marked, part] of [
    ['a «b» c', 'b'], ['a **«bold»** c', '**bold**'], ['a **bo«ld»** c', 'ld'], ['a ***«both»*** c', '***both***'], ['x [«link»](u.md) y', '[link](u.md)'],
    ['a **bo«ld** c» d', '**ld** c'], ['x «y [li»nk](u.md) z', 'y [li](u.md)'], ['«a **b** c» d', 'a **b** c'], ['**a« *b»c* d**', ' *b*']
  ]) assert.equal(only(marked), part, marked)
})

test('two formats of a kind that meet become one', () => {
  for (const [a, b, both] of [
    ['x **a**', '**b** y', 'x **a|b** y'], ['***a***', '***b***', '***a|b***'], ['`a`', '`b`', '`a|b`'], ['[a](u)', '[b](u)', '[a|b](u)'],
    ['[a](u)', '[b](v)', '[a](u)|[b](v)'], ['**a**', '*b*', '**a**|*b*'], ['**a**', ' **b**', '**a**| **b**'], ['a', '**b**', 'a|**b**']
  ]) assert.equal(joined(a, b).join('|'), both)
})

test('the marks before a text: quote, heading, item, task box, but not a box alone', () => {
  const cases: [string, number][] = [
    ['text', 0], ['# T', 2], ['- a', 2], ['12. a', 4], ['- [ ] a', 6], ['> - a', 4], ['  a', 2], ['[ ] a', 0], ['[x] a', 0], ['#a', 0], ['**b**', 0]
  ]
  for (const [raw, length] of cases) assert.equal(markLength(raw), length, raw)
})
