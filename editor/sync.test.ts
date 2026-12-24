import { assert, mockEditorHost, test } from 'orca/testing'
import { changesBetween, lineEnding, mergeText, start } from './sync'

test('shows the file and follows a write made outside the editor', async () => {
  const host = mockEditorHost({ text: '# one' })
  const doc = await start()
  assert.equal(doc.value, '# one')
  let seen = ''
  doc.onReplace((value) => {
    seen = value
  })
  host.replace('# two') // an agent or another editor writes the file
  await host.flush()
  assert.equal(seen, '# two')
  doc.dispose()
  host.dispose()
})

test('keeps your typing when the file changes somewhere else', async () => {
  const host = mockEditorHost({ text: 'top\nmiddle\nbottom' })
  const doc = await start()
  doc.change('top\nmiddle\nbottom!') // you type at the end
  host.replace('TOP\nmiddle\nbottom') // an agent edits the start
  await host.flush()
  assert.equal(host.text, 'TOP\nmiddle\nbottom!')
  doc.dispose()
  host.dispose()
})

test('keeps typing between two outside edits', async () => {
  const host = mockEditorHost({ text: 'top\nmiddle\nbottom' })
  const doc = await start()
  try {
    doc.change('top\nMIDDLE\nbottom')
    host.replace('TOP\nmiddle\nBOTTOM')
    await host.flush()
    assert.equal(host.text, 'TOP\nMIDDLE\nBOTTOM')
  } finally {
    doc.dispose()
    host.dispose()
  }
})

test('merge: separate changes are both kept, in either order', () => {
  const base = 'one\ntwo\nthree'
  assert.equal(mergeText(base, 'ONE\ntwo\nthree', 'one\ntwo\nTHREE'), 'ONE\ntwo\nTHREE')
  assert.equal(mergeText(base, 'one\ntwo\nTHREE', 'ONE\ntwo\nthree'), 'ONE\ntwo\nTHREE')
})

test('merge: when only one side changed, that side is used', () => {
  assert.equal(mergeText('a', 'b', 'a'), 'b')
  assert.equal(mergeText('a', 'a', 'c'), 'c')
})

test('merge: overlapping changes keep the file on disk', () => {
  assert.equal(mergeText('hello world', 'hello there', 'hello brave'), 'hello there')
})

test('merge: two insertions at the same spot are both kept', () => {
  assert.equal(mergeText('hello world', 'hello brave world', 'hello big world'), 'hello brave big world')
})

test('merge: separate edits on the same line are kept, in either order', () => {
  const base = '0123456789'
  const outside = 'A12345678Z'
  const mine = '0123X56789'
  assert.equal(mergeText(base, outside, mine), 'A123X5678Z')
  assert.equal(mergeText(base, mine, outside), 'A123X5678Z')
})

test('merge: only overlapping local edits lose to the file on disk', () => {
  assert.equal(mergeText('abcde', 'aXcde', 'aYcZe'), 'aXcZe')
})

test('merge: identical edits and insertions are applied once', () => {
  assert.equal(mergeText('abc', 'a!bc', 'a!bc'), 'a!bc')
  assert.equal(mergeText('abc', 'a!bc', 'a!bc?'), 'a!bc?')
})

test('merge: deletions, boundary insertions and Unicode keep their positions', () => {
  assert.equal(mergeText('abcde', 'acde', 'abcd!e'), 'acd!e')
  assert.equal(mergeText('abc', 'aXc', 'a!bc?'), 'a!Xc?')
  assert.equal(mergeText('a🌊b🌊c', 'A🌊b🌊C', 'a🌊B🌊c'), 'A🌊B🌊C')
  assert.equal(mergeText('a\r\nb\r\nc', 'A\r\nb\r\nC', 'a\r\nB\r\nc'), 'A\r\nB\r\nC')
})

test('merge: large conflicting rewrites retain both versions as a visible conflict', () => {
  const base = 'a'.repeat(5000)
  const outside = 'b'.repeat(5000)
  const mine = base.slice(0, 2500) + '!' + base.slice(2500)
  assert.equal(mergeText(base, outside, mine), `<<<<<<< Colorized\n${mine}\n=======\n${outside}\n>>>>>>> On disk\n`)
  assert.equal(mergeText(base, outside, base + '!'), outside + '!')
})

test('line endings follow the file as it is now', () => {
  assert.equal(lineEnding('a\r\nb', '\n'), '\r\n')
  assert.equal(lineEnding('a\nb', '\r\n'), '\n')
  assert.equal(lineEnding('a', '\r\n'), '\r\n')
})

test('changes between two texts are found line by line and put back together', () => {
  assert.deepEqual(changesBetween('a\nmine\nb', 'A\nmine\nb\nc'), [{ from: 0, to: 1, insert: 'A' }, { from: 8, to: 8, insert: '\nc' }])
  assert.deepEqual(changesBetween('same', 'same'), [])
  // Random texts of a few repeated lines: applying the changes always gives the new text.
  let seed = 7
  const pick = (n: number): number => (seed = (seed * 16807) % 2147483647) % n
  const text = (): string => Array.from({ length: pick(9) }, () => ['', 'x', 'xy', '- x', '🌊'][pick(5)]).join('\n')
  for (let i = 0; i < 3000; i++) {
    const [a, b] = [text(), text()]
    let out = a
    for (const e of changesBetween(a, b).reverse()) out = out.slice(0, e.from) + e.insert + out.slice(e.to)
    assert.equal(out, b)
  }
})
