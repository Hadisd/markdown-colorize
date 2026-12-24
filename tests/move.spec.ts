// Moving a block of Markdown to another place in the file. Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { moveRange, standsAlone } from '../editor/moveBlock.ts'
import { renderBlocks } from '../src/render.ts'

const TEXT = '# A\n\nPara one\n\n- x\n- y\n\nLast\n'
/** Moves the nth block above block `before` (or to the end), as the page does. */
const move = (text: string, nth: number, before: number) => {
  const { blocks } = renderBlocks(text)
  return moveRange(text, blocks[nth].from, blocks[nth].to, blocks[before]?.from ?? text.length)
}
const fits = (moved: NonNullable<ReturnType<typeof moveRange>>): boolean =>
  standsAlone(moved.text, renderBlocks(moved.text).blocks, moved)

test('moves a block down, up, and to the end, one blank line apart', () => {
  assert.equal(move(TEXT, 1, 3)?.text, '# A\n\n- x\n- y\n\nPara one\n\nLast\n')
  assert.equal(move(TEXT, 3, 0)?.text, 'Last\n\n# A\n\nPara one\n\n- x\n- y\n')
  assert.equal(move(TEXT, 0, 9)?.text, 'Para one\n\n- x\n- y\n\nLast\n\n# A\n')
})

test('says where the block is now', () => {
  for (const [nth, before] of [[1, 3], [3, 0], [0, 9]]) {
    const moved = move(TEXT, nth, before)!
    const { from, to } = renderBlocks(TEXT).blocks[nth]
    assert.equal(moved.text.slice(moved.from, moved.to), TEXT.slice(from, to))
  }
})

test('a drop beside where it was changes nothing', () => {
  assert.equal(move(TEXT, 1, 1), null)
  assert.equal(move(TEXT, 1, 2), null)
  assert.equal(move(TEXT, 3, 9), null)
})

test('blocks without a blank line between them get one', () => {
  assert.equal(move('# A\nText\n# B\nMore', 1, 9)?.text, '# A\n\n# B\nMore\n\nText')
})

test('every move keeps every block, as long as the page accepts it', () => {
  const text = '# T\n\n    indented code\n\n> quote\n\n```js\na\n\nb\n```\n\n| a |\n| - |\n| 1 |\n\n[d]: https://x.y\n\n***\n\nEnd'
  const sorted = (t: string): string[] => renderBlocks(t).blocks.map((b) => t.slice(b.from, b.to).trim()).sort()
  const n = renderBlocks(text).blocks.length
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= n; j++) {
      const moved = move(text, i, j)
      if (moved && fits(moved)) assert.deepEqual(sorted(moved.text), sorted(text), `${i} to ${j}`)
    }
  }
})

test('refuses a move that would change how the text around it reads', () => {
  const open = 'One\n\nTwo\n\n```js\nnever closed'
  assert.equal(fits(move(open, 2, 0)!), false) // the fence would swallow One and Two
  const rules = 'One\n\n---\n\nTwo\n\n---\n'
  assert.equal(fits(move(rules, 1, 0)!), false) // a rule at the very top would open front matter
  assert.equal(fits(move('One\n\n- a\n\nTwo\n\n- b\n', 2, 9)!), true)
})

test('two lists side by side join, which a step with the keyboard avoids', () => {
  const moved = move('- a\n\nText\n\n- b\n', 2, 1)! // - b goes right below - a
  const { blocks } = renderBlocks(moved.text)
  assert.equal(standsAlone(moved.text, blocks, moved), true)
  assert.equal(standsAlone(moved.text, blocks, moved, true), false)
  const clear = move('- a\n\nText\n\nMore\n', 2, 1)!
  assert.equal(standsAlone(clear.text, renderBlocks(clear.text).blocks, clear, true), true)
})
