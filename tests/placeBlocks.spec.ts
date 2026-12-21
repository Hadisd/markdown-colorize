// Which blocks a redraw may leave where they are. Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { longestRising } from '../editor/placeBlocks.ts'

test('one moved block leaves all the others in place', () => {
  assert.deepEqual(longestRising([3, 0, 1, 2]), [1, 2, 3])
  assert.deepEqual(longestRising([1, 2, 3, 0]), [0, 1, 2])
  assert.deepEqual(longestRising([2, 3, 4, 0, 1]), [0, 1, 2])
})

test('new blocks (-1) are never counted as staying', () => {
  assert.deepEqual(longestRising([0, -1, 2, 3]), [0, 2, 3])
  assert.deepEqual(longestRising([-1, -1]), [])
  assert.deepEqual(longestRising([]), [])
})
