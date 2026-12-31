// How the lines of an open list are laid out: how far in, and what is before their text. Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { listLines } from '../src/live/listLines.ts'

/** Each line as `level:what is before its text`, with + for one that starts an item; null for one in no item. */
const read = (text: string): (string | null)[] => {
  const lines = text.split('\n')
  return listLines(lines).map((line, i) => line && `${line.level}${line.isItem ? '+' : ''}:${lines[i].slice(0, line.before)}`)
}

test('items and the lists in them', () => {
  assert.deepEqual(read('- a\n  - b\n    - c\n- d'), ['1+:- ', '2+:  - ', '3+:    - ', '1+:- '])
  assert.deepEqual(read('1. a\n   * b\n10) c\n    + d'), ['1+:1. ', '2+:   * ', '1+:10) ', '2+:    + '])
  assert.deepEqual(read('- a\n\t- b\n\t\t- c'), ['1+:- ', '2+:\t- ', '3+:\t\t- '])
})

test('an item under another one, opened on its own, starts at the first level', () => {
  assert.deepEqual(read('    - a\n      - b\n    - c'), ['1+:    - ', '2+:      - ', '1+:    - '])
  assert.deepEqual(read('\t- a\n\t\t- b'), ['1+:\t- ', '2+:\t\t- '])
})

test('a box belongs to the marker, and an item can be empty', () => {
  assert.deepEqual(read('- [ ] a\n  - [x] b\n- \n-'), ['1+:- [ ] ', '2+:  - [x] ', '1+:- ', '1+:-'])
  assert.deepEqual(listLines(['- [ ] a', '  more', '100. b']).map((line) => [line?.isTask, line?.digits]), [[true, 0], [false, 0], [false, 2]])
})

test('a list is loose with a blank line between its items, or between what one of them holds', () => {
  const loose = (text: string, isLoose?: boolean): string => listLines(text.split('\n'), isLoose).map((line) => (line === null ? ' ' : line.list.isLoose ? '+' : '-')).join('')
  assert.equal(loose('- a\n- b\n  - c'), '---')
  assert.equal(loose('- a\n- b\n\n- c'), '++ +')
  assert.equal(loose('- a\n  - b\n\n- c'), '+- +') // the blank line is after the item under a, not in its list
  assert.equal(loose('- a\n  - b\n\n  - c\n- d'), '-+ +-')
  assert.equal(loose('- a\n\n  - b\n- c'), '+ -+')
  assert.equal(loose('- a\n  - b\n\n  more\n- c'), '+- ++')
  assert.equal(loose('- a\n  ```\n  b\n\n  c\n  ```\n- d'), '--- ---') // in code it is no space between things
  assert.equal(loose('text\n\n- a\n- b\n\ntext\n\n- c\n\n- d'), '  --   + +')
  assert.equal(loose('- a\n  - b\n\n  * c'), '+- -') // two lists under a
  assert.equal(loose('- a\n  - b', true), '+-') // one item of a loose list, on its own
})

test('more of a text, code, and what is in no item', () => {
  assert.deepEqual(read('- a\n  more\nlazy\n\n  - b\n\n  of a\n\ntext'), ['1+:- ', '1:  ', '1:', null, '2+:  - ', null, '1:  ', null, null])
  assert.deepEqual(read('- a\n  ```\n    - code\n  ```\n- b'), ['1+:- ', '1:  ', '1:  ', '1:  ', '1+:- '])
  assert.deepEqual(read('- ```\n  - code\n  ```\n  - b'), ['1+:- ', '1:  ', '1:  ', '2+:  - '])
  assert.deepEqual(read('- a\n      - b')[1], '1:  ') // too far in for an item
  assert.deepEqual(read('- a\n\n- - -'), ['1+:- ', null, null]) // a line across the page
})
