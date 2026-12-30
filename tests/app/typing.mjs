// Typing with nothing open: which block the text goes in, and where.
const DOC = `# Title

First para.

- one
- two
  - sub

\`\`\`js
const a = 1
const b = 2
\`\`\`

| a | b |
| --- | --- |
| 1 | 2 |
| 3 | 4 |

Last **bold** one.
`

export default function typing(test) {
  /** Types `keys` with the block `nth` in focus. */
  const typeInBlock = (name, nth, text, keys, want) => test(`in focus: ${name}`, text, async (t) => {
    await t.focusBlock(nth)
    await t.type(keys)
  }, want)

  test('open, type: first text', DOC, (t) => t.type('xy z'), DOC.replace('# Title', '# Titlexy z'))
  test('front matter is skipped', '---\nt: 1\n---\n\nHi\n', (t) => t.type('x'), '---\nt: 1\n---\n\nHix\n')
  test('html banner is skipped', '<p align="center"><img src="a.png"></p>\n\nHi\n', (t) => t.type('x'), (file) => file.endsWith('Hix\n'))
  test('empty file', '', (t) => t.type('hello'), 'hello')
  test('Esc, then on', DOC, async (t) => {
    await t.click('First')
    await t.type('X')
    await t.press('Escape')
    await t.type('YZ')
  }, DOC.replace('First', 'FirstXYZ'))
  test('Esc after a space', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.type('hi ')
    await t.press('Escape')
    await t.type('you')
  }, DOC.replace('para.', 'para.hi you'))
  test('click away, then on', DOC, async (t) => {
    await t.click('First')
    await t.type('X')
    await t.clickAway()
    await t.wait(500)
    await t.type('YZ')
  }, DOC.replace('First', 'FirstXYZ'))
  test('looked at only, click away', DOC, async (t) => {
    await t.click('First')
    await t.clickAway()
    await t.type('Y')
  }, DOC.replace('First', 'FirstY'))
  test('list item, Esc', DOC, async (t) => {
    await t.click('one')
    await t.type('X')
    await t.press('Escape')
    await t.type('Y')
  }, DOC.replace('- one', '- oneXY'))
  test('sub item, away', DOC, async (t) => {
    await t.clickEnd('two')
    await t.type('X')
    await t.clickAway()
    await t.type('Y')
  }, DOC.replace('- two', '- twoXY'))
  test('code line, Esc', DOC, async (t) => {
    await t.clickEnd('const')
    await t.type(';')
    await t.press('Escape')
    await t.type('Y')
  }, DOC.replace('a = 1', 'a = 1;Y'))
  test('cell, Enter', DOC, async (t) => {
    await t.click('1', 1)
    await t.type('5')
    await t.press('Enter')
    await t.type('6')
  }, DOC.replace('| 1 |', '| 156 |'))
  test('cell, away', DOC, async (t) => {
    await t.click('2', 1)
    await t.type('5')
    await t.clickAway()
    await t.type('6')
  }, DOC.replace('| 2 |', '| 256 |'))
  typeInBlock('list', 2, DOC, 'x', DOC.replace('sub', 'subx'))
  typeInBlock('code', 3, DOC, 'x', DOC.replace('b = 2', 'b = 2x'))
  typeInBlock('table', 4, DOC, 'x', DOC.replace('| 4 |', '| 4x |'))
  typeInBlock('last', 5, DOC, ' x', DOC.replace('one.\n', 'one. x\n'))
  typeInBlock('empty fence', 0, '```js\n```\n\nEnd\n', 'x', '```js\nx\n```\n\nEnd\n')
  typeInBlock('blank fence', 0, '```js\n\n```\n\nEnd\n', 'x', '```js\nx\n```\n\nEnd\n')
  typeInBlock('math', 0, '$$\na\n$$\n\nEnd\n', '+b', '$$\na+b\n$$\n\nEnd\n')
  typeInBlock('math in one line', 0, '$$a$$\n\nEnd\n', '+b', '$$a+b$$\n\nEnd\n')
  typeInBlock('mermaid', 0, '```mermaid\ngraph TD\nA-->B\n```\n\nEnd\n', 'x', '```mermaid\ngraph TD\nA-->Bx\n```\n\nEnd\n')
  typeInBlock('setext', 0, 'Title\n===\n\nEnd\n', 'x', 'Titlex\n===\n\nEnd\n')
  typeInBlock('rule', 1, 'A\n\n---\n\nEnd\n', 'xy', 'A\n\n---\n\nxy\n\nEnd\n')
  typeInBlock('front matter', 0, '---\nt: 1\n---\n\nEnd\n', '2', '---\nt: 12\n---\n\nEnd\n')
  typeInBlock('callout', 0, '> [!NOTE]\n> hey\n\nEnd\n', 'x', '> [!NOTE]\n> heyx\n\nEnd\n')
  typeInBlock('one-item list', 0, '- a\n\nEnd\n', 'x', '- ax\n\nEnd\n')
  typeInBlock('list ending in code', 0, '- a\n- b\n\n  ```\n  c\n  ```\n\nEnd\n', 'x', '- a\n- b\n\n  ```\n  cx\n  ```\n\nEnd\n')
  test('selection replaced', DOC, async (t) => {
    await t.drag('First')
    await t.type('New')
  }, DOC.replace('First', 'New'))
  test('bold selection', DOC, async (t) => {
    await t.drag('bold')
    await t.type('New')
  }, DOC.replace('bold', 'New'))
  test('selection in code', DOC, async (t) => {
    await t.drag('const')
    await t.type('New')
  }, DOC.replace('const', 'New'))
  test('selection, Space: nothing', DOC, async (t) => {
    await t.drag('First')
    await t.press(' ')
  }, DOC)
  test('all selected, typed over', DOC, async (t) => {
    await t.press('a', 'ctrl')
    await t.type('x')
  }, 'x')
  test('Space with nothing in focus', DOC, (t) => t.press(' '), DOC)
  test('Ctrl/Alt letters', DOC, async (t) => {
    await t.press('k', 'ctrl')
    await t.press('k', 'alt')
  }, DOC)
  test('find field', DOC, async (t) => {
    await t.press('f', 'ctrl')
    await t.type('xyz')
  }, DOC)
  test('after Find is closed', DOC, async (t) => {
    await t.press('f', 'ctrl')
    await t.type('one')
    await t.press('Escape')
    await t.type('x')
  }, DOC.replace('sub', 'subx'))
  test('toolbar button, then type', DOC, async (t) => {
    await t.click('First')
    await t.type('X')
    await t.evaluate(`document.querySelector('[aria-label=Dim]').focus()`)
    await t.wait(30)
    await t.type('Y')
  }, DOC.replace('First', 'FirstXY'))
  test('Shift+Enter menu', DOC, async (t) => {
    await t.click('First')
    await t.press('Escape')
    await t.press('Enter', 'shift')
    await t.type('x')
  }, DOC)
  test('undo page after typing', DOC, async (t) => {
    await t.click('First')
    await t.press('Escape')
    await t.type('XY')
    await t.press('Escape')
    await t.press('z', 'ctrl')
  }, DOC)
  test('undo, then type', DOC, async (t) => {
    await t.click('Last')
    await t.type('X')
    await t.clickAway()
    await t.press('z', 'ctrl')
    await t.type('Y')
  }, (file) => /Last.*Y|L.*Y/.test(file.split('\n').at(-2)))
  test('arrows move, then type', DOC, async (t) => {
    await t.click('First')
    await t.press('Escape')
    await t.press('ArrowUp')
    await t.type('x')
  }, DOC.replace('Title', 'Titlex'))
  test('two paragraphs, Esc', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.press('Enter')
    await t.press('Enter')
    await t.type('Q')
    await t.press('Escape')
    await t.type('R')
  }, DOC.replace('para.', 'para.\n\nQR'))
  test('CRLF', DOC.replace(/\n/g, '\r\n'), async (t) => {
    await t.click('First')
    await t.press('Escape')
    await t.type('x')
  }, DOC.replace('First', 'Firstx').replace(/\n/g, '\r\n'))
  test('picture first', '![cover](a.png)\n\nHi\n', (t) => t.type('x'), '![cover](a.png)\n\nHix\n')
  test('only code in view: nothing', '```js\na\n```\n', (t) => t.type('x'), '```js\na\n```\n')
  test('Find, then Space', DOC, async (t) => {
    await t.press('f', 'ctrl')
    await t.type('First')
    await t.press('Escape')
    await t.type('x')
  }, DOC.replace('para.', 'para.x'))
  test('code: middle of a line, Esc', DOC, async (t) => {
    await t.clickHome('const')
    await t.type('ab')
    await t.press('Escape')
    await t.type('c')
  }, DOC.replace('const a', 'abcconst a'))
  test('code: new line, Esc', DOC, async (t) => {
    await t.clickEnd('const')
    await t.press('Enter')
    await t.type('ab')
    await t.press('Escape')
    await t.type('c')
  }, DOC.replace('a = 1', 'a = 1\nabc'))
  test('list: new item, Esc', DOC, async (t) => {
    await t.clickEnd('one')
    await t.press('Enter')
    await t.type('ab')
    await t.press('Escape')
    await t.type('c')
  }, DOC.replace('- one', '- one\n- abc'))
  test('list: parent text, Esc', DOC, async (t) => {
    await t.click('two')
    await t.type('ab')
    await t.press('Escape')
    await t.type('c')
  }, (file) => /- tw?o?abco?\n  - sub/.test(file))
  test('whole list by Enter, Esc', DOC, async (t) => {
    await t.click('one')
    await t.press('Escape')
    await t.press('Enter')
    await t.press('End')
    await t.type('ab')
    await t.press('Escape')
    await t.type('c')
  }, DOC.replace('- one', '- oneabc'))
  test('space last in a list item, Esc', '- a\n- b\n\nEnd\n', async (t) => {
    await t.clickEnd('b')
    await t.type(' c ')
    await t.press('Escape')
    await t.type('d')
  }, '- a\n- b c d\n\nEnd\n')
  test('ticked, then type: nothing', '- [ ] a\n- [ ] b\n', async (t) => {
    await t.evaluate(`document.querySelectorAll('button.task')[0].focus()`)
    await t.type('x')
  }, '- [ ] a\n- [ ] b\n')
  test('new block left empty, away', DOC, async (t) => {
    await t.clickBelow()
    await t.clickAway()
    await t.type('x')
  }, DOC.replace('# Title', '# Titlex'))
  test('new block, Esc, on', DOC, async (t) => {
    await t.clickBelow()
    await t.type('N')
    await t.press('Escape')
    await t.type('M')
  }, DOC + '\nNM')
  test('emptied block', DOC, async (t) => {
    await t.click('First')
    await t.press('a', 'ctrl')
    await t.press('Backspace')
    await t.press('Escape')
    await t.type('x')
  }, (file) => file.startsWith('# Titlex\n'))
  test('another tool wrote, then type', DOC, async (t) => {
    await t.click('First')
    await t.press('Escape')
    await t.writeOutside((text) => 'New top\n\n' + text)
    await t.wait(30)
    await t.type('x')
  }, (file) => file === 'New top\n\n' + DOC.replace('para.', 'para.x') || file === 'New topx\n\n' + DOC)
  test('moved with Alt+Down, then type', DOC, async (t) => {
    await t.click('First')
    await t.press('Escape')
    await t.press('ArrowDown', 'alt')
    await t.wait(300)
    await t.type('x')
  }, (file) => file.includes('para.x') && file.indexOf('para.x') > file.indexOf('- sub'))
}
