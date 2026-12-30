// Another tool (an agent, another editor) writes to the file while something is open, and what undo does after that.
import { DOC, edit } from './document.mjs'

const LEFT_MS = 450 // the page is drawn again a little after a block is left

export default function outside(test) {
  const undo = async (t, times) => {
    await t.press('Escape')
    await t.wait(LEFT_MS)
    for (let i = 0; i < times; i++) await t.press('z', 'ctrl')
  }
  const above = (text) => `Top\n\n${text}`
  const below = (text) => `${text}\nMore\n`

  for (const [where, write] of Object.entries({ above, below })) {
    test(`${where} an open text`, DOC, async (t) => {
      await t.clickEnd('para.')
      await t.type('X')
      await t.writeOutside(write)
      await t.type('Y')
    }, write(edit('para.', 'para.XY')))
    test(`${where} an open text, then undo`, DOC, async (t) => {
      await t.clickEnd('para.')
      await t.type('X')
      await t.writeOutside(write)
      await t.type('Y')
      await undo(t, 1)
    }, write(DOC))
    test(`${where} an open item`, DOC, async (t) => {
      await t.clickEnd('two')
      await t.type('X')
      await t.writeOutside(write)
      await t.type('Y')
    }, write(edit('two', 'twoXY')))
    test(`${where} an open cell`, DOC, async (t) => {
      await t.click('c1')
      await t.type('X')
      await t.writeOutside(write)
      await t.type('Y')
      await t.press('Enter')
    }, write(edit('| c1 |', '| c1XY |')))
    test(`${where} an open cell, then undo`, DOC, async (t) => {
      await t.click('c1')
      await t.type('X')
      await t.writeOutside(write)
      await t.press('Enter')
      await undo(t, 1)
    }, write(DOC))
    test(`${where} with nothing open, then undo`, DOC, async (t) => {
      await t.clickEnd('para.')
      await t.type('X')
      await t.press('Escape')
      await t.writeOutside(write)
      await undo(t, 1)
    }, write(DOC))
    test(`${where} a new block with no text yet`, DOC, async (t) => {
      await t.clickEnd('para.')
      await t.type('X')
      await t.clickAway()
      await t.clickBelow()
      await t.writeOutside(write)
      await t.type('N')
      await undo(t, 2)
    }, write(DOC))
  }
  // Undo steps are places in the file as it was before the open block was typed in: the other tool's are moved to match.
  for (const [what, word] of [['text', 'para.'], ['cell', 'c1']]) {
    test(`beside an earlier change below an open ${what}, then undo`, DOC, async (t) => {
      await t.clickEnd('one.')
      await t.type('A')
      await t.clickEnd(word)
      await t.type('XXXX')
      await t.writeOutside((text) => text.replace(' one.A', ' end.A'))
      await undo(t, 1)
      if ((await t.file()) !== edit(' one.', ' end.A')) throw new Error('the first undo went wrong')
      await undo(t, 1)
    }, edit(' one.', ' end.'))
  }
  test('in the open text', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.type('X')
    await t.writeOutside((text) => text.replace('First', '1st'))
    await t.type('Y')
  }, edit('First para.', '1st para.XY'))
  test('in the open text, then undo', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.type('X')
    await t.writeOutside((text) => text.replace('First', '1st'))
    await t.type('Y')
    await undo(t, 2)
  }, edit('First', '1st'))
  test('the open text is taken out', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.type('X')
    await t.writeOutside((text) => text.replace('First para.X\n\n', ''))
    await t.expectMessage('Another tool changed the text')
    if ((await t.opened()) !== null) throw new Error('something is still open')
  }, edit('First para.\n\n', ''))
  test('the open table is changed', DOC, async (t) => {
    await t.click('c1')
    await t.type('X')
    await t.writeOutside((text) => text.replace('c4', 'c5'))
    await t.expectMessage('Another tool changed the table')
  }, edit('| c1 | c2 |\n| c3 | c4 |', '| c1X | c2 |\n| c3 | c5 |'))
  test('the text of a new block moves up', 'One\n', async (t) => {
    await t.clickBelow()
    await t.type('N')
    await t.writeOutside(() => 'N\n')
    await t.type('M')
    await undo(t, 1)
  }, (file) => !file.includes('NM'))
  test('the blank line above a new block goes, then undo', '# One', async (t) => {
    await t.clickBelow()
    await t.type('N')
    await t.writeOutside(() => '# One\nN')
    await undo(t, 1)
  }, '# One\n')
  test('other line endings', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.type('X')
    await t.writeOutside((text) => text.replace(/\n/g, '\r\n'))
    await t.type('Y')
  }, edit('para.', 'para.XY').replace(/\n/g, '\r\n'))
  test('all of the file goes', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.writeOutside(() => '')
    await t.type('new')
  }, 'new')
}
