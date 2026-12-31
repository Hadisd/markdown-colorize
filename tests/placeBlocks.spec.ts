// A redraw keeps the blocks that did not move in place. Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { heaviestRising } from '../editor/placeBlocks.ts'

const longest = (list: number[]): number[] => heaviestRising(list, list.map(() => 1))

test('one moved block leaves all the others in place', () => {
  assert.deepEqual(longest([3, 0, 1, 2]), [1, 2, 3])
  assert.deepEqual(longest([1, 2, 3, 0]), [0, 1, 2])
  assert.deepEqual(longest([2, 3, 4, 0, 1]), [0, 1, 2])
})

test('new blocks (-1) are never counted as staying', () => {
  assert.deepEqual(longest([0, -1, 2, 3]), [0, 2, 3])
  assert.deepEqual(longest([-1, -1]), [])
  assert.deepEqual(longest([]), [])
})

test('of two blocks that change places the heavier one stays', () => {
  assert.deepEqual(heaviestRising([1, 0], [1, 9]), [1])
  assert.deepEqual(heaviestRising([1, 0], [9, 1]), [0])
  assert.deepEqual(heaviestRising([1, 2, 3, 0], [1, 1, 1, 9]), [3])
})

test('no other run is heavier', () => {
  let seed = 7
  const random = (n: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  for (let round = 0; round < 2000; round++) {
    const places = Array.from({ length: random(9) }, (_, i) => i).sort(() => random(3) - 1).map((n) => (random(5) === 0 ? -1 : n))
    const weights = places.map(() => 1 + random(20))
    const weigh = (run: number[]): number => run.reduce((sum, i) => sum + weights[i], 0)
    let best = 0
    for (let set = 0; set < 1 << places.length; set++) {
      const run = places.map((_, i) => i).filter((i) => set & (1 << i))
      if (run.every((i, k) => places[i] >= 0 && (k === 0 || places[run[k - 1]] < places[i]))) best = Math.max(best, weigh(run))
    }
    const found = heaviestRising(places, weights)
    assert.ok(found.every((i, k) => places[i] >= 0 && (k === 0 || (found[k - 1] < i && places[found[k - 1]] < places[i]))))
    assert.equal(weigh(found), best)
  }
})
