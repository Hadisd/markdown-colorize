// What long files are drawn and counted with gives the same as going through all of the text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { commonEnds } from '../editor/commonEnds.ts'
import { renderBlocks } from '../src/render.ts'
import { inLineBoxes } from '../src/render/lineBoxes.ts'
import { countFileWords, countWords } from '../src/render/words.ts'

let seed = 7
/** The same "random" numbers at every run. */
const upTo = (n: number): number => (seed = (seed * 1664525 + 1013904223) % 4294967296) % n
const lines = (count: number, line: (i: number) => string): string => Array.from({ length: count }, (_, i) => line(i)).join('\n')

test('the common start and end of two texts, also when they are longer than a piece', () => {
  const slow = (a: string, b: string) => {
    const max = Math.min(a.length, b.length)
    let start = 0
    while (start < max && a[start] === b[start]) start++
    let end = 0
    while (end < max - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
    return { start, end }
  }
  assert.deepEqual(commonEnds('', 'abc'), { start: 0, end: 0 })
  assert.deepEqual(commonEnds('aaa', 'aaaa'), { start: 3, end: 0 }) // no letter counts twice
  for (let i = 0; i < 300; i++) {
    const text = 'ab'.repeat(upTo(6000))
    const at = upTo(text.length + 1)
    const next = text.slice(0, at) + ['', 'a', 'x', 'abab', '\n'][upTo(5)] + text.slice(at + upTo(4))
    assert.deepEqual(commonEnds(text, next), slow(text, next))
  }
})

test('counting only the lines that changed gives the words of the whole file', () => {
  const pieces = ['one', ' two ', '\n', '\n\n', "it's", '-', 'é', '# ', ' data:image/png;base64,AAAA/bb+c= ', '', '한국어']
  let body = lines(60, (i) => `Line ${i} has some words`)
  for (let i = 0; i < 1500; i++) {
    const at = upTo(body.length + 1)
    body = body.slice(0, at) + pieces[upTo(pieces.length)] + body.slice(at + upTo(12))
    if (upTo(40) === 0) body = body.slice(upTo(body.length + 1))
    if (body.length < 200) body += lines(20, (k) => `More ${k} words`)
    assert.equal(countFileWords(body), countWords(body), `edit ${i}`)
  }
})

test('a long block of code is drawn in boxes of whole lines, with the same text', () => {
  const plain = (html: string) => html.replace(/<[^>]*>/g, '')
  const boxes = (html: string) => html.split('<span class="lines"><span>').slice(1).map((box) => box.slice(0, -'</span></span>'.length))
  const short = lines(150, (i) => `line ${i}`)
  assert.equal(inLineBoxes(short), short)
  // A comment that runs past the hundredth line stays in one box.
  const html = lines(320, (i) => (i === 95 ? '<span class="hljs-comment">/* a' : i === 130 ? 'z */</span>' : `<span class="hljs-title">f${i}</span>()`)) + '\n'
  const drawn = inLineBoxes(html)
  assert.equal(plain(drawn), plain(html))
  assert.equal(boxes(drawn).join(''), html)
  assert.deepEqual(boxes(drawn).map((box) => box.split('\n').length - 1), [131, 100, 89])
  for (const box of boxes(drawn)) {
    assert.ok(box.endsWith('\n'))
    assert.equal(box.split('<span').length, box.split('</span').length)
  }
  const block = (code: string) => renderBlocks('```js\n' + code + '\n```\n').blocks[0].html
  assert.match(block(lines(250, (i) => `let a${i} = "<b>"`)), /class="lines"/)
  assert.doesNotMatch(block(lines(100, (i) => `let a${i} = 1`)), /class="lines"/)
})

test('fast word counting matches the Unicode regex on mixed scripts, punctuation and data URLs', () => {
  const ref = (text: string): number =>
    text
      .split(/\bdata:[\w.+-]+\/[\w.+-]+(?:;[\w.+-]+=[^;,\s)]*)*;base64,[A-Za-z0-9+/=]+/g)
      .reduce((n, part) => n + (part.match(/[\p{L}\p{N}'’-]+/gu) ?? []).length, 0)
  const samples = [
    '',
    'plain ascii words 123',
    "don't can’t rock-and-roll snake_case_word",
    'café naïve über 日本語 한국어-단어 東京’s',
    'a—b…c🚀d data:image/png;base64,AAAA/bb+c= tail_1',
    'pre_é_post\né_start\nend_é\n'
  ]
  for (const s of samples) {
    assert.equal(countWords(s), ref(s), JSON.stringify(s))
  }
})
