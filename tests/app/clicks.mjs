// Where a click puts the cursor while another block is open, and task boxes. Leaving a block can change the place of
// what was clicked, or draw all of the page again.
import { DOC, edit } from './document.mjs'

const REDRAW_MS = 450
const TASKS = 'One\n\n- [ ] a1\n- [ ] a2\n\nMid text\n\n- [ ] c1\n- [x] c2\n'
const CODE = `\`\`\`js\n${'const a = 1\n'.repeat(40)}\`\`\`\n`
const boxes = `[...document.querySelectorAll('button.task')].map((box) => (box.classList.contains('done') ? 'x' : '-') + (box.getAttribute('aria-pressed') === 'true' ? 'x' : '-')).join(' ')`

export default function clicks(test) {
  /** Makes the open text and the list under it one list: all of the page is drawn again when it is left. */
  const joinFirstList = async (t) => {
    await t.press('End')
    await t.press('Enter')
    await t.type('- new')
  }
  const JOINED = TASKS.replace('One', 'One\n- new')

  test('a text below the open one', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.type(' and some more')
    await t.click('Last')
    await t.type('X')
  }, edit('para.', 'para. and some more').replace('Last', 'LastX'))
  test('a text above the open one', DOC, async (t) => {
    await t.clickEnd('one.')
    await t.type(' and some more')
    await t.click('First')
    await t.type('X')
  }, edit('one.', 'one. and some more').replace('First', 'FirstX'))
  test('another item of the open list', DOC, async (t) => {
    await t.clickEnd('one')
    await t.type(' and some more')
    await t.click('two')
    await t.type('X')
  }, edit('- one\n- two', '- one and some more\n- twoX'))
  test('another line of the open code', DOC, async (t) => {
    await t.clickEnd('const')
    await t.type(' // some more')
    await t.clickEnd('const', 1)
    await t.type('X')
  }, edit('a = 1\nconst b = 2', 'a = 1 // some more\nconst b = 2X'))
  test('a cell below the open text', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.type(' and some more')
    await t.click('c3')
    await t.type('X')
    await t.press('Enter')
  }, edit('para.', 'para. and some more').replace('| c3 |', '| c3X |'))
  test('a text below, when all is drawn again', TASKS, async (t) => {
    await t.click('One')
    await joinFirstList(t)
    await t.click('Mid')
    await t.type('X')
  }, JOINED.replace('Mid', 'MidX'))
  test('a cell of a table that is made again', 'One\n\n- a\n\n| h1 | h2 |\n| --- | --- |\n| [r] | c2 |\n', async (t) => {
    await t.clickHome('One')
    await t.type('[r]: u')
    await t.press('Enter')
    await joinFirstList(t)
    await t.click('c2')
    await t.type('X')
    await t.press('Enter')
  }, '[r]: u\nOne\n- new\n\n- a\n\n| h1 | h2 |\n| --- | --- |\n| [r] | c2X |\n')
  test('a drag over empty space opens nothing', DOC, async (t) => {
    await t.dragOver([300, 700, 600, 780])
    if ((await t.opened()) !== null) throw new Error('something is open')
  }, DOC)
  test('a click under the page, nothing typed', DOC, async (t) => {
    await t.clickBelow()
    await t.press('Escape')
  }, DOC)
  test('a done task is dim with what is under it, but not the tasks there', '- [ ] top\n\n  under\n\n  - plain\n  - [ ] sub\n', async (t) => {
    const dim = () => t.evaluate(`[...document.querySelectorAll('.task-text, li > p:not(.task-line), li li')].filter((e) => getComputedStyle(e).opacity !== '1').map((e) => e.textContent.trim()).join(' ')`)
    const seen = [await dim()]
    for (let i = 0; i < 2; i++) {
      await t.clickBox(0)
      seen.push(await dim())
    }
    if (seen.join('|') !== '|top under plain|') throw new Error(seen.join('|'))
  }, '- [ ] top\n\n  under\n\n  - plain\n  - [ ] sub\n')
  test('Alt+Down and Alt+Up over long code: the short text is moved, as moving the code is slow', `Short\n\n${CODE}\nEnd\n`, async (t) => {
    await t.focusBlock(0)
    await t.evaluate(`{
      window.moved = []
      const seen = new MutationObserver((all) => { for (const one of all) for (const node of one.removedNodes) if (node.classList?.contains('blk')) window.moved.push(node.textContent.trim().slice(0, 5)) })
      seen.observe(document.querySelector('#doc'), { childList: true, subtree: true })
    }`)
    for (const key of ['ArrowDown', 'ArrowUp']) {
      await t.press(key, 'alt')
      await t.wait(100)
    }
    const moved = await t.evaluate('window.moved.join(" ")')
    if (moved !== 'Short Short') throw new Error(moved)
  }, `Short\n\n${CODE}\nEnd\n`)
  test('no rule makes the browser style a whole list or text again when it gets the focus', DOC, async (t) => {
    await t.click('First')
    const slow = await t.evaluate(`[...document.styleSheets, ...document.adoptedStyleSheets].flatMap((s) => [...s.cssRules]).map((r) => r.cssText).filter((r) => /:focus [^{,]*::selection/.test(r)).join(' ')`)
    if (slow) throw new Error(slow)
  }, DOC)
  test('a new block, then Backspace', DOC, async (t) => {
    await t.clickBelow()
    await t.press('Backspace')
    await t.type('X')
  }, edit('one.', 'one.X'))
  for (const [key, want] of [['Backspace', edit('para.', 'para.X')], ['Delete', edit('- one', '- Xone')]]) {
    test(`a new block between two, then ${key}`, DOC, async (t) => {
      await t.focusBlock(1)
      await t.press('Enter', 'shift')
      await t.press('Enter')
      await t.press(key)
      await t.type('X')
    }, want)
  }

  test('a task box ticked and cleared', TASKS, async (t) => {
    await t.clickBox(1)
    await t.clickBox(3)
    if ((await t.evaluate(boxes)) !== '-- xx -- --') throw new Error(`the page shows ${await t.evaluate(boxes)}`)
  }, TASKS.replace('[ ] a2', '[x] a2').replace('[x] c2', '[ ] c2'))
  test('a task box, then undo and redo', TASKS, async (t) => {
    await t.clickBox(2)
    await t.press('z', 'ctrl')
    if ((await t.file()) !== TASKS) throw new Error('not undone')
    await t.press('y', 'ctrl')
  }, TASKS.replace('[ ] c1', '[x] c1'))
  test('a task box below the open text', TASKS, async (t) => {
    await t.clickEnd('One')
    await t.type(' and some more')
    await t.clickBox(2)
  }, TASKS.replace('One', 'One and some more').replace('[ ] c1', '[x] c1'))
  test('a task box below, when all is drawn again', TASKS, async (t) => {
    await t.click('One')
    await joinFirstList(t)
    await t.clickBox(3)
  }, JOINED.replace('[x] c2', '[ ] c2'))
  test('a task box in the list that grew', TASKS, async (t) => {
    await t.clickEnd('One')
    await t.type(' and a lot more than there was')
    await joinFirstList(t)
    await t.clickBox(1)
  }, JOINED.replace('One', 'One and a lot more than there was').replace('[ ] a2', '[x] a2'))
  test('a task box of a read-only file', TASKS, async (t) => {
    await t.open(TASKS, { readOnly: true })
    await t.clickBox(0)
  }, TASKS)

  test('a text that takes in the blocks below', DOC, async (t) => {
    await t.clickEnd('para.')
    await t.press('Enter')
    await t.type('~~~')
    await t.press('Escape')
    const blocks = await t.evaluate(`document.querySelectorAll('.blk').length`)
    if (blocks !== 3) throw new Error(`${blocks} blocks`)
  }, edit('para.', 'para.\n~~~'))
  test('a heading renamed: the ids of the others follow', '# A\n\nText\n\n# A\n', async (t) => {
    await t.clickEnd('A')
    await t.type('B')
    await t.press('Escape')
    await t.wait(REDRAW_MS)
    const ids = await t.evaluate(`[...document.querySelectorAll('h1')].map((h) => h.id).join(' ')`)
    if (ids !== 'user-content-ab user-content-a') throw new Error(`the ids are ${ids}`)
  }, '# AB\n\nText\n\n# A\n')
}
