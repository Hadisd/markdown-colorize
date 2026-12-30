// Cutting and pasting with nothing open, and pasting in an open block.
import { DOC, edit, LIST } from './document.mjs'

const TWO = 'One\n\nTwo\n'

export default function clipboard(test) {
  test('cut a word', DOC, async (t) => {
    await t.drag('First')
    await t.cut()
    await t.expectClipboard('First')
  }, edit('First', ''))
  test('cut a bold word', DOC, async (t) => {
    await t.drag('bold')
    await t.cut()
    await t.expectClipboard('**bold**')
  }, edit('**bold**', ''))
  test('cut half of it', DOC, async (t) => {
    await t.select('bold', 2, 'bold', 4)
    await t.cut()
    await t.expectClipboard('ld')
    await t.paste()
  }, DOC)
  test('cut a bold word, paste it back', DOC, async (t) => {
    await t.drag('bold')
    await t.cut()
    await t.paste()
  }, DOC)
  test('cut into a link', DOC, async (t) => {
    await t.select('bold', 2, 'link', 2)
    await t.cut()
    await t.expectClipboard('**ld** [li](u.md)')
  }, edit('**bold** [link](u.md)', '**bo**[nk](u.md)'))
  test('cut an item, paste it back', DOC, async (t) => {
    await t.evaluate(`(() => { const t = document.querySelectorAll('li'); t[0].closest('.blk').focus(); getSelection().setBaseAndExtent(t[0].firstChild, 3, t[1].firstChild, 3) })()`)
    await t.cut()
    await t.expectClipboard('- two')
    await t.paste()
    await t.press('Escape')
  }, DOC)
  test('paste an item after an item', DOC, async (t) => {
    await t.clickEnd('one')
    await t.paste('- new\n')
  }, edit('- one', '- one\n- new'))
  test('paste a heading after a text in an open block', TWO, async (t) => {
    await t.clickEnd('One')
    await t.paste('## H')
  }, 'One\n\n## H\n\nTwo\n')
  test('paste words that start like none', TWO, async (t) => {
    await t.clickEnd('One')
    await t.paste('#1 -x')
  }, 'One#1 -x\n\nTwo\n')
  test('cut through bold, paste back', DOC, async (t) => {
    await t.select('bold', 2, 'link', 2)
    await t.cut()
    await t.paste()
  }, DOC)
  test('paste bold after bold', 'x **a**\n', async (t) => {
    await t.click('a')
    await t.press('Escape')
    await t.press('Enter')
    await t.press('End')
    await t.press('Escape')
    await t.paste('**b** y')
  }, 'x **ab** y\n')
  test('paste over a bold word', DOC, async (t) => {
    await t.drag('bold')
    await t.paste('New')
  }, edit('**bold**', '**New**'))
  test('paste bold over a bold word', DOC, async (t) => {
    await t.drag('bold')
    await t.paste('**New** x')
  }, edit('**bold**', '**New** x'))
  test('cut a list', DOC, async (t) => {
    await t.select('one', 0, 'sub', 3)
    await t.cut()
    await t.expectClipboard(LIST)
  }, edit(LIST + '\n\n', ''))
  test('cut over blocks', DOC, async (t) => {
    await t.select('First', 2, 'one', 1)
    await t.cut()
    await t.expectClipboard('rst para.\n\n- o')
  }, edit('First para.\n\n- one', 'Fine'))
  test('cut code', DOC, async (t) => {
    await t.select('const', 0, '1', 1)
    await t.cut()
    await t.expectClipboard('const a = 1')
  }, edit('const a = 1', ''))
  test('cut a cell', DOC, async (t) => {
    await t.drag('c1')
    await t.cut()
    await t.expectClipboard('c1')
    await t.press('Enter')
  }, edit('| c1 |', '|  |'))
  test('cut refused', DOC, async (t) => {
    await t.copy('keep')
    await t.select('First', 2, 'const', 3)
    await t.cut()
    await t.expectMessage('Not changed')
    await t.expectClipboard('keep')
  }, DOC)
  test('cut in an open block', DOC, async (t) => {
    await t.click('First')
    await t.press('a', 'ctrl')
    await t.cut()
    await t.expectClipboard('First para.')
  }, edit('First para.', ''))
  test('cut, undo', DOC, async (t) => {
    await t.select('one', 0, 'sub', 3)
    await t.cut()
    await t.press('z', 'ctrl')
  }, DOC)
  test('cut a list, paste it elsewhere', DOC, async (t) => {
    await t.select('one', 0, 'sub', 3)
    await t.cut()
    await t.press('Escape')
    await t.focusBlock(-1)
    await t.paste()
  }, edit(LIST + '\n\n', '').trimEnd() + '\n\n' + LIST + '\n')
  test('cut a list, paste it back', DOC, async (t) => {
    await t.select('one', 0, 'sub', 3)
    await t.cut()
    await t.paste()
    await t.press('Escape')
    await t.wait(450)
  }, DOC)
  test('cut all, paste', DOC, async (t) => {
    await t.press('a', 'ctrl')
    await t.cut()
    await t.paste()
    await t.press('Escape')
  }, DOC.trimEnd())
  test('nothing selected: no cut', DOC, async (t) => {
    await t.click('First')
    await t.copy('keep')
    await t.press('Escape')
    await t.cut()
    await t.expectClipboard('keep')
  }, DOC)
  test('paste words where left', DOC, async (t) => {
    await t.click('First')
    await t.press('Escape')
    await t.paste(' two')
  }, edit('First', 'First two'))
  test('paste blocks after a block', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.press('Escape')
    await t.paste('- x\n- y\n')
  }, edit('First para.\n\n', 'First para.\n\n- x\n- y\n\n'))
  test('paste blocks twice', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.press('Escape')
    await t.paste('One.\n\nTwo.')
    await t.paste('Three.\n\nFour.')
  }, edit('First para.', 'First para.\n\nOne.\n\nTwo.\n\nThree.\n\nFour.'))
  test('paste a heading', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.press('Escape')
    await t.paste('## New')
  }, edit('First para.', 'First para.\n\n## New'))
  test('paste lines in the middle of a text', DOC, async (t) => {
    await t.click('First')
    await t.press('Escape')
    await t.paste('a\nb')
  }, edit('First', 'Firsta\nb'))
  test('paste into code', DOC, async (t) => {
    await t.clickEnd('const')
    await t.press('Escape')
    await t.paste('\nlet c')
  }, edit('a = 1', 'a = 1\nlet c'))
  test('paste into a cell', DOC, async (t) => {
    await t.click('c1')
    await t.press('Enter')
    await t.paste('zz')
    await t.press('Enter')
  }, edit('| c1 |', '| c1zz |'))
  test('paste over a word', DOC, async (t) => {
    await t.drag('First')
    await t.paste('Best')
  }, edit('First', 'Best'))
  test('paste over blocks', DOC, async (t) => {
    await t.select('First', 0, 'sub', 3)
    await t.paste('# A\n\nB')
  }, edit(`First para.\n\n${LIST}`, '# A\n\nB'))
  test('paste an address over words', DOC, async (t) => {
    await t.drag('First')
    await t.paste('https://x.y/z')
  }, edit('First', '[First](https://x.y/z)'))
  test('paste an address, nothing selected', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.press('Escape')
    await t.paste('https://x.y/z')
  }, edit('para.', 'para.https://x.y/z'))
  test('paste over code refused with other text', DOC, async (t) => {
    await t.select('First', 2, 'const', 3)
    await t.paste('Z')
    await t.expectMessage('Not changed')
  }, DOC)
  test('paste nowhere', DOC, async (t) => {
    await t.paste('zz')
    await t.expectMessage('Click where')
  }, DOC)
  test('paste in an empty file', '', async (t) => {
    await t.paste('# A\n\nB\n')
    await t.press('Escape')
  }, '# A\n\nB\n')
  test('paste under a rule', 'A\n\n---\n\nB\n', async (t) => {
    await t.focusBlock(1)
    await t.paste('zz')
    await t.press('Escape')
  }, 'A\n\n---\n\nzz\n\nB\n')
  test('paste CRLF text', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.press('Escape')
    await t.paste('a\r\n\r\nb\r\n')
  }, edit('para.', 'para.\n\na\n\nb'))
  test('paste, undo', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.press('Escape')
    await t.paste('a\n\nb')
    await t.press('z', 'ctrl')
  }, DOC)
  test('paste in the find field', DOC, async (t) => {
    await t.press('f', 'ctrl')
    await t.paste('one')
    if (await t.evaluate(`document.querySelector('#find input').value`) !== 'one') throw new Error('field')
  }, DOC)
  test('paste in an open block', DOC, async (t) => {
    await t.click('First')
    await t.paste('Z')
  }, edit('First', 'FirstZ'))
}
