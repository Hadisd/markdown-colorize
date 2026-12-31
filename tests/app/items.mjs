// Moving and adding items while a list is edited: with Alt and the arrows, the grip and the +.
const FRUIT = 'Top\n\n- apple\n- banana\n  - bread\n  - butter\n- cherry\n\nEnd\n'
const NUMBERS = '8. eight\n9. nine\n   - under nine\n10. ten\n'
const TASKS = '- [ ] first\n- [x] second\n- [ ] third\n'

export default function listItems(test) {
  const say = (what) => { throw new Error(what) }

  for (const [what, word, key, want] of [
    ['down', 'apple', 'ArrowDown', '- banana\n  - bread\n  - butter\n- apple\n- cherry'],
    ['up, over an item with others under it', 'cherry', 'ArrowUp', '- apple\n- cherry\n- banana\n  - bread\n  - butter'],
    ['up, with those under it', 'banana', 'ArrowUp', '- banana\n  - bread\n  - butter\n- apple\n- cherry'],
    ['under another item', 'bread', 'ArrowDown', '- apple\n- banana\n  - butter\n  - bread\n- cherry'],
    ['the first one stays', 'apple', 'ArrowUp', '- apple\n- banana\n  - bread\n  - butter\n- cherry'],
    ['the last one under an item stays there', 'butter', 'ArrowDown', '- apple\n- banana\n  - bread\n  - butter\n- cherry']
  ]) {
    test(`Alt+${key.slice(5)}: ${what}`, FRUIT, async (t) => {
      await t.click(word)
      await t.press(key, 'alt')
    }, `Top\n\n${want}\n\nEnd\n`)
  }
  test('Alt+Down twice, then typing goes on in the item', FRUIT, async (t) => {
    await t.click('apple')
    await t.type('X')
    await t.press('ArrowDown', 'alt')
    await t.press('ArrowDown', 'alt')
    await t.type('Y')
  }, 'Top\n\n- banana\n  - bread\n  - butter\n- cherry\n- appleXY\n\nEnd\n')
  test('each move is one undo step, and so is the typing before it', FRUIT, async (t) => {
    await t.click('apple')
    await t.type('X')
    await t.press('ArrowDown', 'alt')
    await t.press('ArrowDown', 'alt')
    const files = []
    for (let i = 0; i < 3; i++) {
      await t.press('z', 'ctrl')
      files.push((await t.file()).split('\n').slice(2, 7).join('|'))
    }
    const want = ['- banana|  - bread|  - butter|- appleX|- cherry', '- appleX|- banana|  - bread|  - butter|- cherry', '- apple|- banana|  - bread|  - butter|- cherry']
    if (files.join('\n') !== want.join('\n')) say(files.join('\n'))
  }, FRUIT)
  test('an item just typed with Enter', FRUIT, async (t) => {
    await t.click('apple')
    await t.press('Enter')
    await t.type('new')
    await t.press('ArrowUp', 'alt')
    await t.type('er')
  }, FRUIT.replace('- apple', '- newer\n- apple'))
  test('Alt+Up: the last item, still empty, then typing', FRUIT, async (t) => {
    await t.click('cherry')
    await t.press('Enter')
    await t.press('ArrowUp', 'alt')
    await t.type('X')
  }, FRUIT.replace('- cherry', '- X\n- cherry'))
  test('Alt+Down: an item still empty, to the end, then typing', FRUIT, async (t) => {
    await t.click('butter')
    await t.press('Enter')
    await t.press('Tab', 'shift')
    await t.press('ArrowDown', 'alt')
    await t.type('X')
  }, FRUIT.replace('- cherry', '- cherry\n- X'))
  for (const [what, text, nth, want] of [
    ['the last', '- a\n- \n\nEnd\n', 1, '- a\n- X\n\nEnd\n'],
    ['one between others', '- a\n- \n- b\n', 1, '- a\n- X\n- b\n'],
    ['a task', '- [ ] a\n- [ ] \n- [ ] b\n', 1, '- [ ] a\n- [ ] X\n- [ ] b\n'],
    ['the only one', '1. \n', 0, '1. X\n']
  ]) {
    test(`an empty item clicked: ${what}`, text, async (t) => {
      await t.clickItem(nth)
      if ((await t.file()) !== text) say('the click changed the file')
      await t.type('X')
    }, want)
  }
  test('an item clicked that has an empty one under it', '- a\n  - b\n  - \n- c\n', async (t) => {
    await t.click('a')
    await t.type('X')
  }, '- aX\n  - b\n  - \n- c\n')
  test('numbers stay in order, and what is under an item stays under it', NUMBERS, async (t) => {
    await t.click('eight')
    await t.press('ArrowDown', 'alt')
    await t.press('ArrowDown', 'alt')
  }, '8. nine\n   - under nine\n9. ten\n10. eight\n')
  test('a longer number moves in what is under the item', NUMBERS, async (t) => {
    await t.clickEnd('nine')
    await t.press('ArrowDown', 'alt')
  }, '8. eight\n9. ten\n10. nine\n    - under nine\n')
  test('a task keeps its box', TASKS, async (t) => {
    await t.click('second')
    await t.press('ArrowUp', 'alt')
    await t.press('Escape')
    const done = await t.evaluate(`[...document.querySelectorAll('button.task')].map((box) => box.classList.contains('done')).join(' ')`)
    if (done !== 'true false false') say(done)
  }, '- [x] second\n- [ ] first\n- [ ] third\n')
  test('all of the list open: items move in the text', FRUIT, async (t) => {
    await t.focusBlock(1)
    await t.press('Enter')
    await t.press('ArrowDown')
    await t.press('End')
    await t.press('ArrowUp', 'alt')
    await t.type('X')
    await t.press('ArrowUp', 'alt') // it is the first one: all of the list goes up
  }, '- bananaX\n  - bread\n  - butter\n- apple\n- cherry\n\nTop\n\nEnd\n')
  test('all of the list open: the last one under an item stays there', FRUIT, async (t) => {
    await t.focusBlock(1)
    await t.press('Enter')
    for (let i = 0; i < 3; i++) await t.press('ArrowDown')
    await t.press('ArrowDown', 'alt')
  }, FRUIT)
  test('a move that would take in the text under the list is refused', '- a\n-\nEnd\n', async (t) => {
    await t.click('a')
    await t.press('ArrowDown', 'alt')
    await t.expectMessage('Not moved')
    await t.type('X') // it is still open
  }, '- aX\n-\nEnd\n')
  test('Esc, then Alt+Up: the whole list', FRUIT, async (t) => {
    await t.click('banana')
    await t.press('Escape')
    await t.press('ArrowUp', 'alt')
  }, '- apple\n- banana\n  - bread\n  - butter\n- cherry\n\nTop\n\nEnd\n')

  for (const [what, word, to, want] of [
    ['to the top', 'cherry', ['apple', -1], '- cherry\n- apple\n- banana\n  - bread\n  - butter'],
    ['to the end', 'apple', ['cherry', 1], '- banana\n  - bread\n  - butter\n- cherry\n- apple'],
    ['with those under it', 'banana', ['cherry', 1], '- apple\n- cherry\n- banana\n  - bread\n  - butter'],
    ['in under another item', 'cherry', ['bread', -1], '- apple\n- banana\n  - cherry\n  - bread\n  - butter'],
    ['out from under one', 'butter', ['apple', -1], '- butter\n- apple\n- banana\n  - bread\n- cherry'],
    ['to the last place under an item, straight down', 'bread', ['butter', 1], '- apple\n- banana\n  - butter\n  - bread\n- cherry'],
    ['the same place, but to the left: out', 'bread', ['butter', 1, -30], '- apple\n- banana\n  - butter\n- bread\n- cherry'],
    ['to the left only: out', 'butter', ['butter', 0, -30], '- apple\n- banana\n  - bread\n- butter\n- cherry'],
    ['to the left, where a list goes on: its next place', 'cherry', ['bread', 1, -30], '- apple\n- banana\n  - bread\n  - cherry\n  - butter'],
    ['back where it was', 'apple', ['apple', 1], '- apple\n- banana\n  - bread\n  - butter\n- cherry'],
    ['past the end of the list: its last place', 'apple', ['End', 1], '- banana\n  - bread\n  - butter\n- cherry\n- apple']
  ]) {
    test(`drag ${what}`, FRUIT, async (t) => {
      await t.click(word)
      await t.dragGrip(...to)
      await t.type('X') // it is open again, with the cursor where it was
    }, `Top\n\n${want.replace(word, `${word}X`)}\n\nEnd\n`)
  }
  test('drag the only one under an item, and back', '- one\n  - under\n- two\n', async (t) => {
    await t.click('under')
    await t.dragGrip('under', 0)
  }, '- one\n  - under\n- two\n')
  // The page draws the two lines of "apple" as one: what is under them moves up when the editor closes.
  test('drag when all of the list is open: the item is where the mouse is', FRUIT.replace('- apple', '- apple\n  pie'), async (t) => {
    await t.focusBlock(1)
    await t.press('Enter')
    for (let i = 0; i < 5; i++) await t.press('ArrowDown')
    const held = await t.holdGrip('apple', -1)
    const [, top, , bottom] = await t.boxOf('cherry')
    const grip = await t.evaluate(`document.querySelector('#grip').getBoundingClientRect().y + 12`)
    if (Math.abs(grip - (top + bottom) / 2) > 2) say(`${grip - (top + bottom) / 2} px away`)
    await held.release()
  }, 'Top\n\n- cherry\n- apple\n  pie\n- banana\n  - bread\n  - butter\n\nEnd\n')
  test('drag in a list indented with tabs', '- one\n\t- under\n\t- last\n- two\n', async (t) => {
    await t.click('two')
    await t.dragGrip('last', -1)
    await t.type('X')
  }, '- one\n\t- under\n\t- twoX\n\t- last\n')
  for (const [what, word, selector] of [['an item', 'cherry', '#doc li'], ['a block', 'End', '#doc .blk']]) {
    test(`${what} slides to its place from where the mouse let it go`, FRUIT, async (t) => {
      await t.click(word)
      const held = await t.holdGrip('Top', -1, 0)
      const [, top] = await t.boxOf(word)
      await held.release()
      const [slide, place] = await t.evaluate(`(() => {
        const el = [...document.querySelectorAll('${selector}')].find((el) => el.textContent.includes('${word}') && el.getAnimations().some((a) => a.effect.getKeyframes()[0].translate))
        const slide = el?.getAnimations().find((a) => a.effect.getKeyframes()[0].translate)
        const from = parseFloat(slide?.effect.getKeyframes()[0].translate.split(' ')[1])
        slide?.finish()
        return [from, el?.getBoundingClientRect().top]
      })()`)
      if (!(Math.abs(slide + place - top) < 12)) say(`it was let go at ${top}, and slides from ${slide + place}`)
      await t.press('Escape')
      await t.press('z', 'ctrl')
    }, FRUIT)
  }
  test('drag, then undo', FRUIT, async (t) => {
    await t.click('cherry')
    await t.dragGrip('apple', -1)
    if ((await t.file()) === FRUIT) say('nothing moved')
    await t.press('z', 'ctrl')
  }, FRUIT)
  test('drag, then Esc', FRUIT, async (t) => {
    await t.click('cherry')
    const held = await t.holdGrip('apple', -1)
    const shown = await t.evaluate(`document.querySelector('.drop-line.on') !== null && document.querySelector('li.moving')?.textContent`)
    if (shown !== 'cherry') say(`dragging ${shown}`)
    await t.press('Escape')
    await held.release()
    await t.wait(20)
    if (await t.evaluate(`document.querySelector('.drop-line.on, .moving, .held')`)) say('still dragging')
    await t.type('X')
  }, FRUIT.replace('cherry', 'cherryX'))
  test('drag an item just typed with Enter', FRUIT, async (t) => {
    await t.click('cherry')
    await t.press('Enter')
    await t.type('new')
    await t.dragGrip('apple', -1)
  }, 'Top\n\n- new\n- apple\n- banana\n  - bread\n  - butter\n- cherry\n\nEnd\n')
  test('drag in under a numbered item, and the numbers', NUMBERS, async (t) => {
    await t.click('eight')
    await t.dragGrip('under', 1, 20)
  }, '8. nine\n   - under nine\n   - eight\n9. ten\n')
  test('Esc, then the grip: the whole list', FRUIT, async (t) => {
    await t.click('banana')
    await t.press('Escape')
    await t.dragGrip('Top', -1)
  }, '- apple\n- banana\n  - bread\n  - butter\n- cherry\n\nTop\n\nEnd\n')
  test('a list of one item: all of it', 'Top\n\n- apple\n\nEnd\n', async (t) => {
    await t.click('apple')
    await t.dragGrip('Top', -1)
  }, '- apple\n\nTop\n\nEnd\n')
  test('the grip is beside the item with the cursor', FRUIT, async (t) => {
    const far = async (word) => {
      await t.wait(250)
      const [, top, , bottom] = await t.boxOf(word)
      const grip = await t.evaluate(`document.querySelector('#grip').getBoundingClientRect().y + 12`)
      if (Math.abs(grip - (top + bottom) / 2) > 3) say(`${word}: the grip is ${grip - (top + bottom) / 2} px away`)
    }
    await t.click('banana')
    await far('banana')
    await t.press('ArrowDown')
    await far('bread')
    await t.press('ArrowUp')
    await t.press('ArrowUp', 'alt')
    await far('banana')
    await t.press('Escape')
    await far('banana') // the first line of the list now
    await t.click('cherry')
    await t.dragGrip('apple', 1)
    await far('cherry')
  }, 'Top\n\n- banana\n  - bread\n  - butter\n- apple\n- cherry\n\nEnd\n')

  for (const [what, text, words] of [
    ['a bullet', '- one\n- two\n- end\n', ['two', 'end']],
    ['items under it', '- one\n- two\n  - under\n    - deep\n  - more\n- end\n', ['two', 'under', 'deep', 'more', 'end']],
    ['an item under another', '- one\n  - two\n    - deep\n- end\n', ['two', 'deep', 'end']],
    ['tabs', '- one\n\t- two\n\t\t- deep\n- end\n', ['two', 'deep', 'end']],
    ['numbers', '99. one\n100. two\n     - under\n101. end\n', ['two', 'under', 'end']],
    ['tasks', '- [ ] one\n- [x] two\n  - [ ] under\n- [ ] end\n', ['two', 'under', 'end']],
    ['blank lines', '- one\n\n- two\n\n- end\n', ['two', 'end']],
    ['all of the list', '- two\n  - under\n\nend\n', ['two', 'under', 'end']]
  ]) {
    test(`a click moves no text: ${what}`, text, async (t) => {
      const places = () => Promise.all(words.map((word) => t.boxOf(word)))
      const before = await places()
      await t.click('two')
      if ((await t.opened()) === null) say('nothing is open')
      const after = await places()
      const far = words.filter((_, i) => Math.abs(after[i][0] - before[i][0]) > 1.5 || Math.abs(after[i][1] - before[i][1]) > 3.5)
      if (far.length > 0) say(`moved: ${far.join(', ')}`)
      const over = await t.evaluate(`[...document.querySelectorAll('.cm-li-mark')].filter((mark) => { const r = document.createRange(); r.selectNodeContents(mark); return r.getBoundingClientRect().right > mark.getBoundingClientRect().right + 1 }).length`)
      if (over > 0) say(`${over} markers are over the text`)
    }, text)
  }
  test('+: an item under this one', FRUIT, async (t) => {
    await t.click('apple')
    await t.clickAdd()
    await t.type('new')
  }, FRUIT.replace('- apple', '- apple\n- new'))
  test('+: under those that are under it', FRUIT, async (t) => {
    await t.click('banana')
    await t.clickAdd()
    await t.type('new')
  }, FRUIT.replace('  - butter', '  - butter\n- new'))
  test('+ with Alt: above', FRUIT, async (t) => {
    await t.click('bread')
    await t.clickAdd(true)
    await t.type('new')
  }, FRUIT.replace('  - bread', '  - new\n  - bread'))
  test('+ for a task, a number and a list with blank lines', '- [x] done\n- [ ] more\n\nText\n\n1. one\n\n2. two\n', async (t) => {
    await t.click('done')
    await t.clickAdd()
    await t.type('new')
    await t.click('two')
    await t.clickAdd()
    await t.type('three')
  }, '- [x] done\n- [ ] new\n- [ ] more\n\nText\n\n1. one\n\n2. two\n\n3. three\n')
  test('+ for a list of one item', 'Top\n\n- apple\n\nEnd\n', async (t) => {
    await t.click('apple')
    await t.clickAdd()
    await t.type('new')
  }, 'Top\n\n- apple\n- new\n\nEnd\n')
  for (const [what, leave] of [
    ['Esc', (t) => t.press('Escape')],
    ['a click beside the page', (t) => t.clickAway()],
    ['a click on another item', (t) => t.click('cherry')],
    ['a click on another block', (t) => t.click('End')],
    ['+ again, then Esc', async (t) => { await t.clickAdd(); await t.press('Escape') }],
    ['a drag back to its place', (t) => t.dragGrip('apple', 0)]
  ]) {
    test(`+ and nothing typed, then ${what}`, FRUIT, async (t) => {
      await t.click('apple')
      await t.clickAdd()
      if ((await t.file()) !== FRUIT) say('an empty item is in the file')
      await leave(t)
    }, FRUIT)
  }
  test('+ and nothing typed, then typing elsewhere', FRUIT, async (t) => {
    await t.click('apple')
    await t.clickAdd()
    await t.click('cherry')
    await t.type('X')
    await t.click('apple')
    await t.clickAdd()
    await t.press('Escape')
    await t.type('Y') // where the cursor was: the item the + was for
  }, FRUIT.replace('cherry', 'cherryX').replace('apple', 'appleY'))
  test('+ and nothing typed, then Alt+Down moves the item it was for', FRUIT, async (t) => {
    await t.click('apple')
    await t.clickAdd()
    await t.press('ArrowDown', 'alt')
  }, 'Top\n\n- banana\n  - bread\n  - butter\n- apple\n- cherry\n\nEnd\n')
  test('+ and nothing typed, then Delete: the next item goes on there', FRUIT, async (t) => {
    await t.click('apple')
    await t.clickAdd()
    await t.press('Delete')
    await t.type('X')
  }, FRUIT.replace('- banana', '- Xbanana'))
  test('Esc, then +: the menu of blocks', FRUIT, async (t) => {
    await t.click('apple')
    await t.press('Escape')
    await t.clickAdd()
    const menu = await t.evaluate(`document.querySelectorAll('[role=menuitem]').length`)
    if (menu !== 8) say(`${menu} in the menu`)
    await t.press('Escape')
  }, FRUIT)

  test('another tool writes while an item is dragged', FRUIT, async (t) => {
    await t.click('cherry')
    const held = await t.holdGrip('apple', -1)
    await t.writeOutside(`(text) => text.replace('Top', 'Changed')`)
    await held.release()
    await t.wait(20)
    await t.type('X')
    if (await t.evaluate(`document.querySelector('.moving, .held') !== null || document.querySelectorAll('#doc li').length !== 5`)) say('the page is wrong')
  }, FRUIT.replace('Top', 'Changed').replace('cherry', 'cherryX'))
}
