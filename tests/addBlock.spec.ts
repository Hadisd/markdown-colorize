// A new block put anywhere in a file is a block of its own, and nothing around it changes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { gapsAt, KINDS } from '../editor/addBlock.ts'
import { renderBlocks } from '../src/render.ts'

const put = (text: string, at: number, piece: string): string => {
  const { prefix, suffix } = gapsAt(text, at)
  return text.slice(0, at) + prefix + piece + suffix + text.slice(at)
}

test('a new block is set off by one blank line on each side', () => {
  assert.equal(put('a\n\nb\n', 1, 'N'), 'a\n\nN\n\nb\n')
  assert.equal(put('# a\nb\n', 3, 'N'), '# a\n\nN\n\nb\n')
  assert.equal(put('a\n', 0, 'N'), 'N\n\na\n')
  assert.equal(put('a\n', 1, 'N'), 'a\n\nN\n')
  assert.equal(put('a\n', 2, 'N'), 'a\n\nN')
  assert.equal(put('', 0, 'N'), 'N')
})

test('every kind in the menu stands alone between a table and a code block', () => {
  const table = '| a |\n| --- |\n| b |'
  const doc = `${table}\n\n\`\`\`js\nx\n\`\`\`\n`
  const [before, after] = renderBlocks(doc).blocks
  for (const kind of KINDS) {
    const { blocks } = renderBlocks(put(doc, table.length, kind.text || 'text'))
    assert.equal(blocks.length, 3, kind.label)
    assert.deepEqual([blocks[0].html, blocks[2].html], [before.html, after.html], kind.label)
  }
})
