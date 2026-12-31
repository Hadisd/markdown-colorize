// Focus mode: how far down the window the block being read is. Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readingLine } from '../editor/focusMode.ts'

test('the reading line starts at the top of the page, goes down to where one reads, and never goes back', () => {
  for (const most of [1, 200, 799, 800, 801, 1100, 5000]) {
    let was = -1
    for (let top = 0; top <= most; top++) {
      const place = top + readingLine(top, 800, most)
      assert.ok(place > was, `${top} of ${most}`)
      was = place
    }
    assert.equal(readingLine(0, 800, most), 0)
    assert.equal(readingLine(most, 800, most), 280) // a third down the window
  }
  assert.equal(readingLine(2000, 800, 5000), 280)
  assert.equal(readingLine(0, 800, 0), 0) // all of the page is seen
})
