// Which color codes get a square in that color. Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { colorCodes } from '../src/colorCodes.ts'
import { renderBlocks } from '../src/render.ts'

const inText = (text: string): string[] => colorCodes(text, false).map(({ code }) => code)
const inCode = (text: string): string[] => colorCodes(text, true).map(({ code }) => code)

test('color codes in text', () => {
  assert.deepEqual(inText('#a5e3eb, (#FFFFFF) and #11223344.'), ['#a5e3eb', '#FFFFFF'])
  assert.deepEqual(inText('#a5e3ebcc #333333 #112233 #000000'), ['#a5e3ebcc', '#333333', '#112233', '#000000'])
  assert.deepEqual(inText('rgb(1, 2, 3) hsl(120deg 100% 50% / .5) rgba(0,0,0,.5) oklch(0.7 0.1 200)'),
    ['rgb(1, 2, 3)', 'hsl(120deg 100% 50% / .5)', 'rgba(0,0,0,.5)', 'oklch(0.7 0.1 200)'])
})

test('issues, words and addresses are none', () => {
  assert.deepEqual(inText('#123 #1234 #123456 #20241231 #fff #add #facade #decade x#a5e3eb #a5e3ebx #a5e3eb-x &#123456; a.html#abcdef ](#abcdef)'), [])
  assert.deepEqual(inText('rgb(10, 20) rgb(var(--x)) rgb(1, 2, 3, 4, 5) srgb(1, 2, 3)'), [])
})

test('short ones only in inline code', () => {
  assert.deepEqual(inCode('#fff #f00 #000 #0af8 #123456'), ['#fff', '#f00', '#000', '#0af8', '#123456'])
  assert.deepEqual(inCode('#123 #1234 #1111 #add #abc'), [])
})

test('on the page: in text, code, links, headings and tables, not in code blocks', () => {
  const square = '<span class="swatch" style="--c:#a5e3eb">#a5e3eb</span>'
  const html = (source: string): string => renderBlocks(source).blocks.map((b) => b.html).join('')
  assert.equal(html('a & #a5e3eb'), `<p>a &amp; ${square}</p>\n`)
  assert.equal(html('`"#a5e3eb"`'), `<p><code class="ic">&quot;${square}&quot;</code></p>\n`)
  for (const source of ['[#a5e3eb](u.md)', '**#a5e3eb**', '| #a5e3eb |\n| - |', '- #a5e3eb', '# #a5e3eb']) assert.ok(html(source).includes(square), source)
  assert.equal(renderBlocks('# The #a5e3eb').toc[0].text, 'The #a5e3eb')
  for (const source of ['```css\n#a5e3eb\n```', '$#a5e3eb$', '[a](#a5e3eb)', '<https://e.org/#a5e3eb>']) assert.ok(!html(source).includes('swatch'), source)
})
