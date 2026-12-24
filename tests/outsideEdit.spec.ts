// Where the open text goes when another tool changes the file, and what is drawn around it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { aroundOpenText, moveOpenText } from '../editor/outsideEdit.ts'
import { renderBlocks } from '../src/render.ts'
import { changesBetween } from '../src/sync.ts'

const DOC = '# A\n\nMine here\n\n- one\n- two\n'
const mine = { from: DOC.indexOf('Mine'), to: DOC.indexOf('Mine') + 9 }
const moved = (next: string) => {
  const at = moveOpenText(changesBetween(DOC, next), mine, mine)
  return at && { text: next.slice(at.open.from, at.open.to), inBlock: at.inBlock, inside: at.inside.length }
}

test('the open text is found after changes around it', () => {
  for (const next of ['new\n\n' + DOC, DOC + '\nend', DOC.replace('# A', '# Longer').replace('two', '2'), DOC.replace('Mine', 'Above\n\nMine'), DOC.replace('here\n', 'here\n\nBelow\n')]) {
    assert.deepEqual(moved(next), { text: 'Mine here', inBlock: false, inside: 0 }, next)
  }
})

test('changes to the open text itself are given in its own offsets', () => {
  assert.deepEqual(moved(DOC.replace('here', 'there')), { text: 'Mine there', inBlock: true, inside: 1 })
  assert.deepEqual(moved(DOC.replace('here', 'here now')), { text: 'Mine here now', inBlock: true, inside: 1 })
  assert.equal(moved('# A\n\n- one\n- two\n')?.text ?? '', '')
})

const render = (t: string) => renderBlocks(t).blocks
test('the page around the open block has it as one block, whatever is typed in it', () => {
  const around = aroundOpenText(DOC, mine.from, mine.to, render)!
  assert.equal(around.at, 1)
  assert.deepEqual(around.blocks.map((b) => b.from), render(DOC).map((b) => b.from))
  const fence = 'Top\n\n```js\nlet a\n\nAfter\n' // still being typed: it must not take in "After"
  const open = aroundOpenText(fence, 5, 16, render)!
  assert.match(open.blocks.at(-1)!.html, /After/)
  const added = aroundOpenText(DOC, DOC.length, DOC.length, render)!
  assert.equal(added.at, added.blocks.length - 1)
  // Inside a fence begun above it, it is no block of its own.
  assert.equal(aroundOpenText('```\n' + DOC, mine.from + 4, mine.to + 4, render), null)
})
