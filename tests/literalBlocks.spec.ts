// Finding the code, formulas and tables in the Markdown of an item or a quote. Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { literalBlocks } from '../editor/literalBlocks.ts'

const read = (raw: string): string[] => literalBlocks(raw).map(({ kind, from, to }) => `${kind}: ${raw.slice(from, to)}`)

test('code, formulas and tables in an item', () => {
  assert.deepEqual(read('- a\n\n  ```js\n  x | y\n  ```\n\n  $$\n  z\n  $$\n\n  | b | c |\n  | - | - |\n  | 1 | 2 |\n\n  d'), [
    'code: ```js\n  x | y\n  ```', 'math: $$\n  z\n  $$', 'table: | b | c |\n  | - | - |\n  | 1 | 2 |'
  ])
})

test('on the line of the marker, and in quotes', () => {
  assert.deepEqual(read('- ```\n  a\n  ```\n- $$b$$\n- c\n- $$d$$'), ['code: ```\n  a\n  ```', 'math: $$b$$', 'math: $$d$$'])
  assert.deepEqual(read('> ~~~\n> a\n> ```\n> ~~~\n> b'), ['code: ~~~\n> a\n> ```\n> ~~~'])
})

test('a fence ends with one as long, or with the text', () => {
  assert.deepEqual(read('````\n```\n````\na'), ['code: ````\n```\n````'])
  assert.deepEqual(read('a\n```\nb'), ['code: ```\nb'])
  assert.deepEqual(read('a ``` b\n```c``` d'), [])
  assert.deepEqual(read('a | b\nc'), [])
})
