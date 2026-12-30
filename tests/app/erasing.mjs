// Backspace and Delete with nothing open, and typing over text selected on the page.
import { DOC, edit, LIST, TABLE } from './document.mjs'

export default function erasing(test) {
  for (const key of ['Delete', 'Backspace']) {
    test(`a word, ${key}`, DOC, async (t) => {
      await t.drag('First')
      await t.press(key)
      await t.type('X')
    }, edit('First', 'X'))
  }
  test('last word, then type', DOC, async (t) => {
    await t.drag('para.')
    await t.press('Delete')
    await t.type('X')
  }, edit('para.', 'X'))
  test('word, Esc', DOC, async (t) => {
    await t.drag('para.')
    await t.press('Delete')
    await t.press('Escape')
    await t.wait(450)
  }, edit('para.', ''))
  test('Esc, Backspace twice', DOC, async (t) => {
    await t.click('First')
    await t.press('Escape')
    await t.press('Backspace')
    await t.press('Backspace')
  }, edit('First', 'Fir'))
  test('Esc, Delete twice', DOC, async (t) => {
    await t.click('First')
    await t.press('Escape')
    await t.press('Delete')
    await t.press('Delete')
  }, edit('First pa', 'Firsta'))
  test('away, Backspace', DOC, async (t) => {
    await t.click('First')
    await t.clickAway()
    await t.press('Backspace')
  }, edit('First', 'Firs'))
  test('Ctrl+Backspace', DOC, async (t) => {
    await t.click('First')
    await t.press('Escape')
    await t.press('Backspace', 'ctrl')
  }, edit('First', ''))
  test('nothing in focus', DOC, async (t) => {
    await t.press('Backspace')
    await t.press('Delete')
  }, DOC)
  test('arrows, Backspace', DOC, async (t) => {
    await t.click('First')
    await t.press('Escape')
    await t.press('ArrowUp')
    await t.press('Backspace')
  }, edit('Title', 'Titl'))
  test('line of code, Backspace', DOC, async (t) => {
    await t.clickEnd('const')
    await t.press('Escape')
    await t.press('Backspace')
  }, edit('a = 1', 'a = '))
  test('item, Backspace', DOC, async (t) => {
    await t.clickEnd('two')
    await t.press('Escape')
    await t.press('Backspace')
  }, edit('two', 'tw'))
  test('cell, Enter, Backspace', DOC, async (t) => {
    await t.click('c1')
    await t.press('Enter')
    await t.press('Backspace')
  }, edit('| c1 |', '| c |'))
  test('start of a block: nothing', DOC, async (t) => {
    await t.clickHome('First')
    await t.press('Escape')
    await t.press('Backspace')
  }, DOC)
  test('bold word', DOC, async (t) => {
    await t.drag('bold')
    await t.press('Delete')
  }, edit('**bold**', ''))
  test('link', DOC, async (t) => {
    await t.select('link', 0, 'link', 4)
    await t.press('Delete')
  }, edit('[link](u.md)', ''))
  test('part of a bold word', DOC, async (t) => {
    await t.select('bold', 0, 'bold', 2)
    await t.press('Delete')
  }, edit('bold', 'ld'))
  test('item text', DOC, async (t) => {
    await t.drag('one')
    await t.press('Delete')
    await t.type('X')
  }, edit('- one', '- X'))
  test('sub item text', DOC, async (t) => {
    await t.drag('sub')
    await t.press('Delete')
    await t.type('X')
  }, edit('sub', 'X'))
  test('word with its space', DOC, async (t) => {
    await t.select('First', 0, 'para', 0)
    await t.press('Delete')
  }, edit('First ', ''))
  test('space with its word', DOC, async (t) => {
    await t.select('First', 5, 'para', 5)
    await t.press('Backspace')
    await t.type('X')
  }, edit('First para.', 'FirstX'))
  test('only a space', DOC, async (t) => {
    await t.select('First', 5, 'para', 0)
    await t.press('Delete')
  }, edit('First para', 'Firstpara'))
  test('a space between items is left alone', DOC, async (t) => {
    await t.select('one', 0, 'one', 3)
    await t.press('Delete')
  }, edit('- one', '- '))
  test('half of a bold word and more', DOC, async (t) => {
    await t.select('bold', 2, 'one.', 0)
    await t.press('Delete')
    await t.type('X')
  }, edit('**bold** [link](u.md) one.', '**bo**Xone.'))
  test('into a link', DOC, async (t) => {
    await t.select('bold', 2, 'link', 2)
    await t.press('Delete')
  }, edit('**bold** [link](u.md)', '**bo**[nk](u.md)'))
  test('bold cut in a cell', '| a |\n| --- |\n| x **yy** zz |\n', async (t) => {
    await t.select('yy', 1, 'zz', 1)
    await t.press('Delete')
    await t.type('N')
    await t.press('Enter')
  }, '| a |\n| --- |\n| x **y**Nz |\n')
  test('two items', DOC, async (t) => {
    await t.select('one', 1, 'two', 1)
    await t.press('Delete')
  }, edit('- one\n- two', '- owo'))
  test('whole paragraph', DOC, async (t) => {
    await t.drag('First para.')
    await t.press('Delete')
    await t.press('Escape')
    await t.wait(450)
  }, edit('First para.\n\n', ''))
  test('whole paragraph, type', DOC, async (t) => {
    await t.drag('First para.')
    await t.press('Delete')
    await t.type('N')
  }, edit('First para.', 'N'))
  test('paragraph typed over', DOC, async (t) => {
    await t.drag('First para.')
    await t.type('New')
  }, edit('First para.', 'New'))
  test('last paragraph typed over', 'A\n\nLast one.\n', async (t) => {
    await t.drag('Last one.')
    await t.type('New')
  }, 'A\n\nNew\n')
  test('only paragraph typed over', 'Last one.\n', async (t) => {
    await t.drag('Last one.')
    await t.type('New')
  }, 'New')
  test('list typed over', DOC, async (t) => {
    await t.select('one', 0, 'sub', 3)
    await t.type('New')
  }, edit('- one\n- two\n  - sub', '- New'))
  test('whole heading', DOC, async (t) => {
    await t.drag('Title')
    await t.press('Delete')
    await t.type('N')
  }, edit('# Title', 'N'))
  test('typed over a heading', DOC, async (t) => {
    await t.drag('Title')
    await t.type('New')
  }, edit('Title', 'New'))
  test('three clicks', DOC, async (t) => {
    await t.evaluate(`(() => { const p = document.querySelectorAll('#doc .blk'); p[1].focus(); getSelection().setBaseAndExtent(p[1].querySelector('p').firstChild, 0, p[2].querySelector('li'), 0) })()`)
    await t.press('Delete')
    await t.press('Escape')
  }, edit('First para.\n\n', ''))
  test('paragraph into list', DOC, async (t) => {
    await t.select('First', 2, 'one', 1)
    await t.press('Delete')
    await t.type('X')
  }, edit('First para.\n\n- one', 'FiXne'))
  test('paragraph into list, typed over', DOC, async (t) => {
    await t.select('First', 2, 'one', 1)
    await t.type('XY')
  }, edit('First para.\n\n- one', 'FiXYne'))
  test('whole blocks', DOC, async (t) => {
    await t.select('First', 0, 'sub', 3)
    await t.press('Delete')
  }, edit(`First para.\n\n${LIST}\n\n`, ''))
  test('whole blocks, typed over', DOC, async (t) => {
    await t.select('First', 0, 'sub', 3)
    await t.type('NN')
  }, edit(`First para.\n\n${LIST}`, 'NN'))
  test('whole blocks to the end', DOC, async (t) => {
    await t.select('const', 0, 'one.', 4)
    await t.press('Delete')
    await t.press('Escape')
  }, DOC.slice(0, DOC.indexOf('\n\n```')) + '\n')
  test('code taken along whole', DOC, async (t) => {
    await t.select('two', 1, 'Last', 2)
    await t.press('Delete')
  }, DOC.replace(/two[\s\S]*Last/, 'tst'))
  test('part of code with other text', DOC, async (t) => {
    await t.select('First', 2, 'const', 3)
    await t.press('Delete')
    await t.expectMessage('Not changed: select all')
  }, DOC)
  test('part of a table with other text', DOC, async (t) => {
    await t.select('c3', 0, 'Last', 2)
    await t.type('x')
    await t.expectMessage('Not changed: select all')
  }, DOC)
  test('everything', DOC, async (t) => {
    await t.press('a', 'ctrl')
    await t.press('Delete')
  }, '')
  test('everything, then type', DOC, async (t) => {
    await t.press('a', 'ctrl')
    await t.press('Delete')
    await t.type('hi')
  }, 'hi')
  test('everything, undo', DOC, async (t) => {
    await t.press('a', 'ctrl')
    await t.press('Delete')
    await t.press('z', 'ctrl')
  }, DOC)
  test('everything, undo, redo', DOC, async (t) => {
    await t.press('a', 'ctrl')
    await t.press('Backspace')
    await t.press('Escape')
    await t.press('z', 'ctrl')
    await t.press('y', 'ctrl')
  }, '')
  test('undo in the open block', DOC, async (t) => {
    await t.drag('First')
    await t.press('Delete')
    await t.press('z', 'ctrl')
  }, DOC)
  test('undo what replaced it', DOC, async (t) => {
    await t.drag('First')
    await t.type('N')
    await t.press('z', 'ctrl')
    await t.press('z', 'ctrl')
  }, DOC)
  test('in a line of code', DOC, async (t) => {
    await t.drag('const')
    await t.press('Delete')
    await t.type('X')
  }, edit('const a', 'X a'))
  test('over lines of code', DOC, async (t) => {
    await t.select(' a = ', 1, ' b = ', 2)
    await t.press('Delete')
    await t.type('X')
  }, edit('const a = 1\nconst b = 2', 'const X = 2'))
  test('all of the code', DOC, async (t) => {
    await t.select('const', 0, '2', 1)
    await t.press('Delete')
    await t.type('X')
  }, edit('const a = 1\nconst b = 2', 'X'))
  test('typed over code', DOC, async (t) => {
    await t.drag('const')
    await t.type('let')
  }, edit('const a', 'let a'))
  test('cell text', DOC, async (t) => {
    await t.drag('c1')
    await t.press('Delete')
    await t.type('X')
  }, edit('| c1 |', '| X |'))
  test('part of a cell', DOC, async (t) => {
    await t.select('c2', 1, 'c2', 2)
    await t.press('Backspace')
  }, edit('| c2 |', '| c |'))
  test('bold in a cell', '| a |\n| --- |\n| x **y** z |\n', async (t) => {
    await t.drag('y')
    await t.press('Delete')
    await t.press('Enter')
  }, '| a |\n| --- |\n| x  z |\n')
  test('two cells', DOC, async (t) => {
    await t.select('c1', 0, 'c2', 1)
    await t.press('Delete')
    await t.expectMessage('Not changed: open')
  }, DOC)
  test('whole table', DOC, async (t) => {
    await t.selectIn('table')
    await t.press('Delete')
    await t.press('Escape')
  }, edit(TABLE + '\n\n', ''))
  test('a rule in focus', 'A\n\n---\n\nB\n', async (t) => {
    await t.focusBlock(1)
    await t.press('Delete')
    await t.press('Escape')
  }, 'A\n\nB\n')
  test('folded text', '# A\n\nhid\n\n# B\n\nC\n', async (t) => {
    await t.evaluate(`document.querySelector('button.fold').click()`)
    await t.wait(50)
    await t.select('A', 0, 'B', 1)
    await t.press('Delete')
    await t.expectMessage('Not changed: some')
  }, '# A\n\nhid\n\n# B\n\nC\n')
  test('tasks', 'X\n\n- [ ] a\n- [x] b\n\nY\n', async (t) => {
    await t.select('a', 0, 'b', 1)
    await t.press('Delete')
    await t.press('Escape')
  }, 'X\n\nY\n')
  test('one task', 'X\n\n- [ ] aa\n- [x] bb\n\nY\n', async (t) => {
    await t.drag('aa')
    await t.press('Delete')
    await t.type('N')
  }, 'X\n\n- [ ] N\n- [x] bb\n\nY\n')
  test('CRLF', DOC.replace(/\n/g, '\r\n'), async (t) => {
    await t.select('First', 2, 'one', 1)
    await t.press('Delete')
  }, edit('First para.\n\n- one', 'Fine').replace(/\n/g, '\r\n'))
  test('formula taken along', 'A b\n\n$$\nx\n$$\n\nC d\n', async (t) => {
    await t.select('A b', 1, 'C d', 1)
    await t.press('Delete')
  }, 'A d\n')
  test('only a formula', 'A\n\n$$\nx\n$$\n\nC\n', async (t) => {
    await t.selectIn('.math-block')
    await t.press('Delete')
    await t.press('Escape')
  }, 'A\n\nC\n')
  test('first block of the file', '---\nt: 1\n---\n\nA\n\nB\n', async (t) => {
    await t.drag('A')
    await t.press('Delete')
    await t.press('Escape')
  }, '---\nt: 1\n---\n\nB\n')
  test('quote text', '> one two\n\nB\n', async (t) => {
    await t.drag('two')
    await t.press('Delete')
    await t.type('X')
  }, '> one X\n\nB\n')
  test('open block still erases', DOC, async (t) => {
    await t.click('First')
    await t.press('Backspace')
    await t.press('Delete')
  }, edit('First para', 'Firspara'))
  test('no last line end', 'A\n\nB', async (t) => {
    await t.drag('B')
    await t.press('Delete')
    await t.press('Escape')
  }, 'A')
}
