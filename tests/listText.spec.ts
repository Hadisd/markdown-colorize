// Moving an item of a list in its Markdown, and which item the cursor is in. Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Marked, type Token, type Tokens } from 'marked'
import { isSamePlace, itemAt, itemLineAt, moveItem, newItem, type Place } from '../editor/listText.ts'
import type { ListItem } from '../editor/vendor/render.js'

const itemWith = (raw: string, word: string) => itemAt(raw, raw.indexOf(word))!
/** Moves the item with `word` above the one with `next`, or to the end of the list that one is in. */
const move = (raw: string, word: string, next: string, toEnd = false) => {
  const from = itemWith(raw, word)
  const find = (list: ListItem[]): Place | undefined => {
    const at = raw.indexOf(next)
    const index = list.findIndex((item) => at >= item.from && at < item.to)
    return list[index]?.lists().map(find).find((place) => place) ?? (index < 0 ? undefined : { list, index })
  }
  const place = find(from.items)!
  return moveItem(raw, from, toEnd ? { ...place, index: place.list.length } : place)
}

test('an item moves with all that is under it', () => {
  const raw = '- a\n- b\n  more\n\n  ```\n  - code\n  ```\n  - c\n- d'
  const moved = move(raw, 'b', 'a')!
  assert.equal(moved.text, '- b\n  more\n\n  ```\n  - code\n  ```\n  - c\n- a\n- d')
  assert.equal(moved.at, 0)
  assert.equal(move(raw, 'a', 'd', true)!.text, '- b\n  more\n\n  ```\n  - code\n  ```\n  - c\n- d\n- a')
})

test('it takes the marker and the indentation of the list it goes to', () => {
  assert.equal(move('* a\n  1. b\n     - x\n  2. c\n* d', 'b', 'd')!.text, '* a\n  1. c\n* b\n  - x\n* d')
  assert.equal(move('1. a\n   - b\n2. c\n   - x\n     more', 'c', 'b')!.text, '1. a\n   - c\n     - x\n       more\n   - b')
  assert.equal(move('- a\n\t- b\n\t- c\n- d', 'd', 'c')!.text, '- a\n\t- b\n\t- d\n\t- c')
  assert.equal(move('- a\n  - b\n- c', 'b', 'c')!.text, '- a\n- b\n- c') // the list under a is gone
})

test('numbers stay in order, also where a longer one needs more room under it', () => {
  assert.equal(move('9. a\n   - x\n10. b\n11. c', 'a', 'c')!.text, '9. b\n10. a\n    - x\n11. c')
  assert.equal(move('9. a\n10. b\n    - x', 'b', 'a')!.text, '9. b\n   - x\n10. a')
  assert.equal(move('1. a\n1. b\n1. c', 'c', 'a')!.text, '1. c\n1. a\n1. b')
  assert.equal(move('1) a\n2) b\n2) c', 'c', 'a')!.text, '1) c\n2) a\n3) b')
  // A list that starts at 2 is no list right under a text, so the first one cannot just be taken out.
  assert.equal(move('- a\n  1. b\n  2. c\n  3. d', 'b', 'd', true)!.text, '- a\n  1. c\n  2. d\n  3. b')
})

test('blank lines between items stay between items', () => {
  assert.equal(move('- a\n\n- b\n\n- c', 'c', 'a')!.text, '- c\n\n- a\n\n- b')
  assert.equal(move('- a\n  - x\n  - y\n\n- b', 'b', 'y')!.text, '- a\n  - x\n  - b\n  - y')
  assert.equal(move('- a\n  - x\n\n  - y\n- b', 'b', 'y')!.text, '- a\n  - x\n\n  - b\n\n  - y')
  assert.equal(move('- a\n- b\n', 'a', 'b', true)!.text, '- b\n- a\n') // the end of the file
})

test('an empty item keeps the space after its marker, and leaves none behind', () => {
  const raw = '- a\n- \n- b'
  assert.equal(move(raw, 'b', 'a')!.text, '- b\n- a\n- ')
  assert.equal(move(raw, 'a', 'b', true)!.text, '- \n- b\n- a')
  assert.equal(move('- a\n- [ ]', 'a', '[ ]', true)!.text, '- [ ] \n- a')
})

test('a move that would read differently is refused', () => {
  const raw = '- a\n  - b\n-' // the empty one right under "a" would make a heading of it
  const empty = itemAt(raw, raw.length - 1)!
  const [under] = empty.items[0].lists()
  assert.equal(moveItem(raw, empty, { list: under, index: 0 }), null)
  assert.equal(moveItem(raw, empty, { list: under, index: 1 })?.text, '- a\n  - b\n  - ')
  assert.equal(move('- - a\n  - b\n- c', 'a', 'c'), null) // two markers on one line
})

test('lists indented with tabs', () => {
  const raw = '- a\n\t- b\n\t\t- c\n\t\t  more\n\t- d\n- e'
  assert.deepEqual(['b', 'c', 'more', 'd'].map((word) => itemWith(raw, word).item.from), [4, 9, 9, 24])
  assert.equal(move(raw, 'c', 'd')!.text, '- a\n\t- b\n\t- c\n\t  more\n\t- d\n- e')
  assert.equal(move(raw, 'b', 'a')!.text, '- b\n\t- c\n\t  more\n- a\n\t- d\n- e')
})

test('no item rather than the wrong one, where a list under it cannot be told apart', () => {
  const raw = '- a\n  - <!-- c\n  1. \n- ```'
  assert.equal(itemAt(raw, raw.indexOf('  1.')), undefined)
})

test('the item the cursor is in', () => {
  const raw = '- a\n  more\n- b\n  - c\n\n  text\n\n- d'
  const line = (word: string): number | undefined => itemLineAt(raw, raw.indexOf(word) + 1)
  assert.deepEqual(['a', 'more', 'b', 'c', 'text', 'd'].map(line), [0, 0, 11, 15, 11, 30])
  assert.equal(itemLineAt('- a\n\ntext', 6), undefined) // no item any more
  assert.equal(itemLineAt('- a\n\n', 5), undefined)
  assert.equal(itemLineAt('\ntext', 3), undefined)
  assert.equal(itemLineAt('- a\n- ', 6), 4)
})

test('the start of a new item', () => {
  const next = (raw: string, word: string, above = false) => newItem(raw, itemWith(raw, word), above)
  assert.deepEqual(next('- a\n- b', 'a'), { head: '- ', gap: '\n' })
  assert.deepEqual(next('- [x] a\n\n- [ ] b', 'b'), { head: '- [ ] ', gap: '\n\n' })
  assert.deepEqual(next('- a\n\n  9)  b', 'b'), { head: '  10)  ', gap: '\n' })
  assert.deepEqual(next('1. a\n1. b', 'b'), { head: '1. ', gap: '\n' })
  assert.deepEqual(next('4. a\n5. b', 'b', true), { head: '5. ', gap: '\n' })
})

test('every move in random lists reads as the same list with just that item moved', () => {
  let seed = 11
  const below = (n: number): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff, (seed >> 8) % n)
  const pick = <T>(from: T[]): T => from[below(from.length)]
  let words = 0
  const makeList = (indent: string, depth: number): string => {
    const kind = pick(['-', '*', '1.', '1.', '9.', '1)'])
    const isLoose = below(4) === 0
    const start = kind === '9.' && depth === 0 ? 8 : 1
    return Array.from({ length: below(4) + 1 }, (_, i) => {
      const marker = /\d/.test(kind) ? `${start + i}${kind.slice(-1)}` : kind
      const under = indent + ' '.repeat(marker.length + 1)
      const more = below(6) === 0 ? pick([`\n${under}more`, `\n\n${under}more`, `\n\n${under}\`\`\`\n${under}  code\n${under}- x\n${under}\`\`\``]) : ''
      const nested = depth < 2 && below(3) === 0 ? (isLoose ? '\n\n' : '\n') + makeList(under, depth + 1) : ''
      return `${indent}${marker} ${pick(['', '', '[ ] ', '[x] '])}w${words++}${more}${nested}`
    }).join(isLoose ? '\n\n' : '\n')
  }
  type Tree = [string, ...Tree[][]]
  const md = new Marked({ gfm: true })
  const treeOf = (list: Token): Tree[] => (list as Tokens.List).items.map(({ tokens }) => [
    tokens.filter((t) => t.type !== 'list').map((t) => (t.type === 'code' ? t.text : t.raw.replace(/\s+/g, ' ').trim())).filter(Boolean).join(' '),
    ...tokens.filter((t) => t.type === 'list').map(treeOf)
  ])
  const read = (raw: string): Tree[] => treeOf(new md.Lexer(md.defaults).blockTokens(raw)[0])
  const placesIn = (list: ListItem[], tree: Tree[], skip: ListItem): { list: ListItem[]; tree: Tree[] }[] =>
    [{ list, tree }, ...list.flatMap((item, i) => (item === skip ? [] : item.lists().flatMap((under, j) => placesIn(under, tree[i][j + 1] as Tree[], skip))))]
  const withoutEmpty = (tree: Tree[]): Tree[] => tree.map(([text, ...lists]) => [text, ...(lists as Tree[][]).filter((list) => list.length > 0).map(withoutEmpty)])

  let moves = 0
  for (let n = 0; n < 40; n++) {
    const raw = makeList('', 0)
    for (const [word] of raw.matchAll(/w\d+/g)) {
      const from = itemWith(raw, word)
      const count = placesIn(from.items, read(raw), from.item).length
      for (let nth = 0; nth < count; nth++) {
        const { length } = placesIn(from.items, read(raw), from.item)[nth].list
        for (let index = 0; index <= length; index++) {
          const want = read(raw)
          const places = placesIn(from.items, want, from.item)
          const to = { list: places[nth].list, index }
          if (isSamePlace(from, to)) continue
          const home = places.find(({ list }) => list === from.list)!.tree
          const moved = home[from.index]
          home.splice(from.index, 1)
          places[nth].tree.splice(index - (to.list === from.list && index > from.index ? 1 : 0), 0, moved)
          const got = moveItem(raw, from, to)
          assert.ok(got, `${word} to ${index} of\n${raw}`)
          assert.deepEqual(read(got.text), withoutEmpty(want), `${word} to ${index} of\n${raw}`)
          assert.equal(got.text.slice(got.at).trimStart().split('\n')[0].replace(/^\S+ /, ''), raw.slice(from.item.from).trimStart().split('\n')[0].replace(/^\S+ /, ''))
          moves++
        }
      }
    }
  }
  assert.ok(moves > 1000, `${moves} moves`)
})
