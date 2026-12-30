// Code blocks with no line in them yet: the first letter gets a line of its own between the fences.
import { DOC } from './document.mjs'

const EMPTY = '```js\n```\n\nEnd\n'

export default function emptyCode(test) {
  test('click in an empty fence', EMPTY, async (t) => {
    await t.clickIn('pre')
    await t.type('xy')
  }, '```js\nxy\n```\n\nEnd\n')
  test('empty fence: only looked at', EMPTY, async (t) => {
    await t.clickIn('pre')
    await t.press('Escape')
    await t.wait(500)
  }, EMPTY)
  test('empty fence: page after', EMPTY, async (t) => {
    await t.clickIn('pre')
    await t.type('x')
    await t.press('Escape')
    await t.wait(500)
    const page = await t.evaluate(`[...document.querySelectorAll('.blk')].map((blk) => (blk.querySelector('code') ?? blk).textContent.trim())`)
    if (page.join('|') !== 'x|End') throw new Error(`the page shows ${page.join('|')}`)
    await t.type('y')
  }, '```js\nxy\n```\n\nEnd\n')
  test('empty fence: next block still right', EMPTY, async (t) => {
    await t.clickIn('pre')
    await t.type('x')
    await t.clickEnd('End')
    await t.type('Z')
  }, '```js\nx\n```\n\nEndZ\n')
  test('empty fence: Enter opens it as it is', EMPTY, async (t) => {
    await t.focusBlock(0)
    await t.press('Enter')
    if ((await t.opened()) !== '```js```') throw new Error('open')
    await t.press('Escape')
  }, EMPTY)
  test('empty fence: typed and taken back', EMPTY, async (t) => {
    await t.clickIn('pre')
    await t.type('x')
    await t.press('Backspace')
    await t.press('Escape')
  }, EMPTY)
  test('empty fence: Ctrl+Z inside', EMPTY, async (t) => {
    await t.clickIn('pre')
    await t.type('x')
    await t.press('z', 'ctrl')
    await t.press('z', 'ctrl')
    await t.press('Escape')
  }, EMPTY)
  test('+ code block, left as it is', DOC, async (t) => {
    await t.click('First')
    await t.press('Escape')
    await t.press('Enter', 'shift')
    for (let i = 0; i < 5; i++) await t.press('ArrowDown')
    await t.press('Enter')
    if (!(await t.opened())?.startsWith('```')) throw new Error('menu')
    await t.press('Escape')
  }, DOC)
  test('empty fence: undo and redo', EMPTY, async (t) => {
    await t.clickIn('pre')
    await t.type('x')
    await t.press('Escape')
    await t.press('z', 'ctrl')
    if (await t.file() !== EMPTY) throw new Error('undo ' + await t.file())
    await t.press('y', 'ctrl')
  }, '```js\nx\n```\n\nEnd\n')
  test('empty fence: two lines', EMPTY, async (t) => {
    await t.clickIn('pre')
    await t.type('a')
    await t.press('Enter')
    await t.type('b')
  }, '```js\na\nb\n```\n\nEnd\n')
  test('empty fence: paste', EMPTY, async (t) => {
    await t.clickIn('pre')
    await t.send('Input.insertText', { text: 'p\nq' })
  }, '```js\np\nq\n```\n\nEnd\n')
  test('empty fence: another tool writes above', EMPTY, async (t) => {
    await t.clickIn('pre')
    await t.type('x')
    await t.writeOutside((text) => 'Top\n\n' + text)
    await t.wait(30)
    await t.type('y')
    await t.press('Escape')
    await t.wait(500)
    await t.press('z', 'ctrl')
    await t.press('z', 'ctrl')
  }, 'Top\n\n' + EMPTY)
  test('empty fence: another tool writes below', EMPTY, async (t) => {
    await t.clickIn('pre')
    await t.type('x')
    await t.writeOutside((text) => text + '\nMore\n')
    await t.wait(30)
    await t.type('y')
    await t.clickEnd('More')
    await t.type('Z')
  }, '```js\nxy\n```\n\nEnd\n\nMoreZ\n')
  test('empty fence: another tool fills it', EMPTY, async (t) => {
    await t.clickIn('pre')
    await t.writeOutside((text) => text.replace('js\n', 'js\nfill\n'))
    await t.wait(500)
    await t.evaluate(`document.querySelector('.cm-content')?.focus()`)
    await t.type('y')
  }, (file) => /^```js\ny?filly?\n```\n\nEndy?\n$/.test(file))
  test('empty fence: another tool renames it', EMPTY, async (t) => {
    await t.clickIn('pre')
    await t.writeOutside((text) => text.replace('js', 'ts'))
    await t.wait(500)
    await t.focusBlock(0)
    await t.type('y')
  }, '```ts\ny\n```\n\nEnd\n')
  test('empty fence, tildes, CRLF', EMPTY.replace(/```/g, '~~~').replace(/\n/g, '\r\n'), async (t) => {
    await t.clickIn('pre')
    await t.type('x')
  }, '~~~js\r\nx\r\n~~~\r\n\r\nEnd\r\n')
  test('empty fence: moved with Alt+Down', EMPTY, async (t) => {
    await t.clickIn('pre')
    await t.type('x')
    await t.press('Escape')
    await t.press('ArrowDown', 'alt')
    await t.wait(300)
  }, 'End\n\n```js\nx\n```\n')
  for (const lang of ['mermaid', 'math', 'tree', '']) {
    test('empty ' + (lang || 'plain') + ' fence: focus and type', '```' + lang + '\n```\n\nEnd\n', async (t) => {
      await t.focusBlock(0)
      await t.type('xy')
    }, '```' + lang + '\nxy\n```\n\nEnd\n')
  }
  for (const lang of ['mermaid', 'math']) {
    test('empty ' + lang + ' fence: click and type', '```' + lang + '\n```\n\nEnd\n', async (t) => {
      await t.clickIn('.blk')
      await t.type('xy')
    }, '```' + lang + '\nxy\n```\n\nEnd\n')
  }
}
