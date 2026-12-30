// Backspace at the start of an open block and Delete at its end.
import { DOC, edit } from './document.mjs'

const THREE = 'One\n\nTwo\n\nThree\n'

export default function joining(test) {
  test('Backspace joins', THREE, async (t) => {
    await t.clickHome('Two')
    await t.press('Backspace')
    await t.type('X')
  }, 'OneXTwo\n\nThree\n')
  test('Delete joins', THREE, async (t) => {
    await t.clickEnd('Two')
    await t.press('Delete')
    await t.type('X')
  }, 'One\n\nTwoXThree\n')
  test('Backspace, all of them', THREE, async (t) => {
    await t.clickHome('Three')
    await t.press('Backspace')
    await t.press('Backspace')
    await t.press('Backspace')
    await t.clickHome('One')
    await t.press('Backspace')
  }, 'One\n\nTThree\n')
  test('typed, then joined', THREE, async (t) => {
    await t.clickHome('Two')
    await t.type('a')
    await t.press('Home')
    await t.press('Backspace')
  }, 'OneaTwo\n\nThree\n')
  test('join, undo twice', THREE, async (t) => {
    await t.clickHome('Two')
    await t.type('a')
    await t.press('Home')
    await t.press('Backspace')
    await t.press('z', 'ctrl')
    await t.press('z', 'ctrl')
  }, THREE)
  test('first and last block', THREE, async (t) => {
    await t.clickHome('One')
    await t.press('Backspace')
    await t.clickEnd('Three')
    await t.press('Delete')
    await t.type('X')
  }, 'One\n\nTwo\n\nThreeX\n')
  test('onto a heading', '# T\n\nText\n', async (t) => {
    await t.clickHome('Text')
    await t.press('Backspace')
  }, '# TText\n')
  test('onto a list', '- a\n- b\n\nText\n', async (t) => {
    await t.clickHome('Text')
    await t.press('Backspace')
    await t.type('X')
  }, '- a\n- bXText\n')
  test('item onto item', '- a\n- b\n\nText\n', async (t) => {
    await t.clickHome('b')
    await t.press('Delete')
    await t.press('Delete')
    await t.press('Backspace')
  }, '- ab\n\nText\n')
  test('after code: goes there', '```js\na\n```\n\nText\n', async (t) => {
    await t.clickHome('Text')
    await t.press('Backspace')
    await t.type('X')
  }, '```js\naX\n```\n\nText\n')
  test('before code: goes there', 'Text\n\n```js\na\n```\n', async (t) => {
    await t.clickEnd('Text')
    await t.press('Delete')
    await t.type('X')
  }, 'Text\n\n```js\nXa\n```\n')
  test('after a table: goes there', '| a |\n| --- |\n| b |\n\nText\n', async (t) => {
    await t.clickHome('Text')
    await t.press('Backspace')
    await t.type('X')
  }, '| a |\n| --- |\n| bX |\n\nText\n')
  test('Backspace takes a rule out', 'A\n\n---\n\nB\n', async (t) => {
    await t.clickHome('B')
    await t.press('Backspace')
    await t.type('X')
  }, 'A\n\nXB\n')
  test('Delete takes a rule out', 'A\n\n---\n\nB\n', async (t) => {
    await t.clickEnd('A')
    await t.press('Delete')
    await t.type('X')
  }, 'AX\n\nB\n')
  test('lines of code', DOC, async (t) => {
    await t.clickHome('const', 1)
    await t.press('Backspace')
    await t.type('X')
  }, edit('1\nconst b', '1Xconst b'))
  test('lines of code, Delete', DOC, async (t) => {
    await t.clickEnd('const')
    await t.press('Delete')
    await t.type('X')
  }, edit('1\nconst b', '1Xconst b'))
  test('ends of the code', DOC, async (t) => {
    await t.clickHome('const')
    await t.press('Backspace')
    await t.press('Escape')
    await t.clickEnd('const', 1)
    await t.press('Delete')
  }, DOC)
  test('a new empty block', THREE, async (t) => {
    await t.click('Two')
    await t.press('Escape')
    await t.press('Enter', 'shift')
    await t.press('Enter')
    await t.press('Backspace')
    await t.type('X')
  }, 'One\n\nTwoX\n\nThree\n')
  test('an emptied block', THREE, async (t) => {
    await t.click('Two')
    await t.press('a', 'ctrl')
    await t.press('Backspace')
    await t.press('Backspace')
    await t.type('X')
  }, 'OneX\n\n\n\nThree\n')
  test('under a fold', '# A\n\nhid\n\n# B\n\nC\n', async (t) => {
    await t.evaluate(`document.querySelector('button.fold').click()`)
    await t.wait(50)
    await t.clickHome('B')
    await t.press('Backspace')
  }, '# A\n\nhid\n\n# B\n\nC\n')
  test('onto an underlined heading', 'T\n===\n\nText\n', async (t) => {
    await t.clickHome('Text')
    await t.press('Backspace')
  }, 'T\n===\n\nText\n')
  test('joined, CRLF', 'One\r\n\r\nTwo\r\n', async (t) => {
    await t.clickHome('Two')
    await t.press('Backspace')
  }, 'OneTwo\r\n')
  // The mark of the lower one goes: it is part of the text above now.
  for (const [what, below, joined] of [
    ['a heading', '# Two', 'OneXTwo'],
    ['a list', '- two\n- three', 'OneXtwo\n- three'],
    ['a list of tasks', '- [ ] two\n- [x] three', 'OneXtwo\n- [x] three'],
    ['a numbered list', '1. two\n2. three', 'OneXtwo\n\n2. three'],
    ['a quote', '> two', 'OneXtwo'],
    ['a text that starts like a task', '[x] two', 'OneX[x] two'],
    ['a bold text', '**two** x', 'OneX**two** x']
  ]) {
    test(`Delete before ${what}`, `One\n\n${below}\n`, async (t) => {
      await t.clickEnd('One')
      await t.press('Delete')
      await t.type('X')
    }, `${joined}\n`)
  }
  test('Backspace in a heading', 'One\n\n# Two\n', async (t) => {
    await t.clickHome('Two')
    await t.press('Home')
    await t.press('Backspace')
    await t.type('X')
  }, 'OneXTwo\n')
  test('Backspace in an item', '1. one\n2. two\n3. three\n', async (t) => {
    await t.clickHome('two')
    await t.press('Home')
    await t.press('Backspace')
    await t.type('X')
  }, '1. oneXtwo\n3. three\n')
  test('Delete before an item', '- one\n- two\n- three\n', async (t) => {
    await t.clickEnd('one')
    await t.press('Delete')
    await t.type('X')
  }, '- oneXtwo\n- three\n')
}
