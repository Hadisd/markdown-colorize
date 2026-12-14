// Which blocks a fold hides. Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { foldLayout } from '../editor/fold.ts'

// Each block's heading level, or 0 for any other block, and which headings are folded.
const hiddenOf = (depths: number[], foldedAt: number[]): number[] => {
  const { hidden } = foldLayout(depths, depths.map((_, i) => foldedAt.includes(i)))
  return hidden.flatMap((h, i) => (h ? [i] : []))
}

test('a fold hides up to the next heading of the same level', () => {
  //            0  1  2  3  4  5
  const page = [2, 0, 3, 0, 2, 0]
  assert.deepEqual(hiddenOf(page, [0]), [1, 2, 3])
})

test('a fold hides up to a higher heading too, and nothing past it', () => {
  const page = [1, 0, 2, 0, 3, 0, 1, 0]
  assert.deepEqual(hiddenOf(page, [2]), [3, 4, 5])
  assert.deepEqual(hiddenOf(page, [0]), [1, 2, 3, 4, 5])
})

test('the last section runs to the end of the file', () => {
  assert.deepEqual(hiddenOf([1, 0, 2, 0, 2, 0], [4]), [5])
  assert.deepEqual(hiddenOf([2, 0, 0, 0], [0]), [1, 2, 3])
})

test('a fold inside a folded section stays hidden with it, and folds again when opened', () => {
  const page = [1, 2, 0, 2, 0]
  assert.deepEqual(hiddenOf(page, [0, 1]), [1, 2, 3, 4])
  assert.deepEqual(hiddenOf(page, [1]), [2])
})

test('a heading with nothing under it has nothing to fold', () => {
  const page = [2, 2, 0, 3, 1]
  const { empty } = foldLayout(page, page.map(() => false))
  assert.deepEqual(empty, [true, false, false, true, true])
  // Folding an empty heading hides nothing; the next section is its own.
  assert.deepEqual(hiddenOf(page, [0]), [])
})

test('text before the first heading is never hidden', () => {
  assert.deepEqual(hiddenOf([0, 0, 2, 0], [2]), [3])
})
