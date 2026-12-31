// What a click does: the text stays where it was, and the cursor is where the click was.
const LINKS = 'see [a](u.md) then [b](v(1).md "t") **mid** ![pic](x.png) go <https://e.org> on [c][d] end\n\n[d]: /d\n'
const MIXED = `- first
- second [link](u.md) more

  \`\`\`js
  const three = 1
    let four
  \`\`\`

  done and six

  | seven | eight |
  | --- | --- |
  | nine \\| not | ten |

  $$
  x
  $$

  eleven
- last
`

export default function places(test) {
  const say = (what) => { throw new Error(what) }

  for (const [what, text, words] of [
    ['a bullet', '- one\n- two\n- end\n', ['two', 'end']],
    ['items under it', '- one\n- two\n  - under\n    - deep\n  - more\n- end\n', ['two', 'under', 'deep', 'more', 'end']],
    ['an item under another', '- one\n  - two\n    - deep\n- end\n', ['two', 'deep', 'end']],
    ['tabs', '- one\n\t- two\n\t\t- deep\n- end\n', ['two', 'deep', 'end']],
    ['numbers', '99. one\n100. two\n     - under\n101. end\n', ['two', 'under', 'end']],
    ['tasks', '- [ ] one\n- [x] two\n  - [ ] under\n- [ ] end\n', ['two', 'under', 'end']],
    ['blank lines', '- one\n\n- two\n\n- end\n', ['two', 'end']],
    ['blank lines, and items under others', '- one\n  - deep\n- two\n  - under\n\n- end\n', ['one', 'deep', 'two', 'under', 'end']],
    ['blank lines only under an item', '- one\n  - two\n\n  - under\n    - deep\n- end\n', ['one', 'two', 'under', 'deep', 'end']],
    ['an item that ends with a list with blank lines', '- one\n- two\n  - under\n\n  - deep\n- end\n', ['one', 'two', 'under', 'deep', 'end']],
    ['the last item with blank lines under another', '- one\n  - deep\n\n  - two\n    - under\n- end\n', ['one', 'deep', 'two', 'under', 'end']],
    ['all of a list, with blank lines in it', '- two\n  - under\n\n  - deep\n    - more\n\nend\n', ['two', 'under', 'deep', 'more', 'end']],
    ['a list with a blank line in a quote', '> - one\n>   - deep\n> - two\n>\n> - more\n\nend\n', ['one', 'deep', 'two', 'more', 'end']],
    ['more of a task', '- [ ] one\n- [x] two\n\n  more\n\n  - [ ] under\n- [ ] end\n', ['one', 'two', 'more', 'under', 'end']],
    ['a long task', `- [ ] two ${'word '.repeat(70)}last\n- [ ] end\n`, ['two', 'last', 'end']],
    ['a long number of a task', '99. [ ] one\n100. [ ] two\n101. [ ] end\n', ['one', 'two', 'end']],
    ['a long number', '99999. one\n100000. two\n\nend\n', ['one', 'two', 'end']],
    ['all of the list', '- two\n  - under\n\nend\n', ['two', 'under', 'end']],
    ['a paragraph', 'one\n\ntwo **bold**\n\nend\n', ['one', 'two', 'end']],
    ['long text', `two ${'word '.repeat(70)}last\n\nend\n`, ['two', 'last', 'end']],
    ['a quote', 'one\n\n> two\n>\n> next\n\nend\n', ['one', 'two', 'next', 'end']],
    ['a quote in a quote', 'one\n\n> two\n> > next\n\nend\n', ['one', 'two', 'next', 'end']],
    ['a list in a quote', 'one\n\n> two\n>\n> - next\n> - more\n\nend\n', ['one', 'two', 'next', 'more', 'end']],
    ['a callout', 'one\n\n> [!NOTE]\n> two\n\nend\n', ['one', 'two', 'end']],
    ['a line of code', '```js\none = 1\ntwo = 2\nnext = 3\n```\n\nend\n', ['one', 'two', 'next', 'end']]
  ]) {
    test(`a click moves no text: ${what}`, text, async (t) => {
      const places = () => Promise.all(words.map((word) => t.boxOf(word)))
      const before = await places()
      await t.click('two')
      if ((await t.opened()) === null) say('nothing is open')
      const after = await places()
      const far = words.filter((_, i) => Math.abs(after[i][0] - before[i][0]) > 1.5 || Math.abs(after[i][1] - before[i][1]) > 1)
      if (far.length > 0) say(`moved: ${far.join(', ')}`)
      const over = await t.evaluate(`[...document.querySelectorAll('.cm-li-mark')].filter((mark) => { const r = document.createRange(); r.selectNodeContents(mark); return r.getBoundingClientRect().right > mark.getBoundingClientRect().right + 1 }).length`)
      if (over > 0) say(`${over} markers are over the text`)
    }, text)
  }

  for (const [what, text, words] of [
    ['an item with code, a table and a formula', MIXED, ['second', 'more', 'three', 'four', 'done', 'six', 'nine', 'ten', 'eleven']],
    ['between links and pictures', LINKS, ['see', 'then', 'mid', 'go', 'on', 'end']],
    ['a quote with code', '> one\n>\n> ~~~\n> two\n> ~~~\n>\n> three\n', ['one', 'two', 'three']]
  ]) {
    for (const word of words) {
      test(`the cursor is where the click was: ${what}, ${word}`, text, async (t) => {
        const [left, top, right, bottom] = await t.boxOf(word)
        await t.clickAt(left + (right - left) / word.length + 1, (top + bottom) / 2) // after the first letter
        await t.type('X')
      }, text.replace(word, `${word[0]}X${word.slice(1)}`))
    }
  }

  const ODD = `a ![x](${'<1>'.repeat(60)}\nb ![x](e.png) word\n`
  test('the page does not freeze on a picture with odd brackets', ODD, async (t) => {
    await t.click('word')
    await t.type('X')
  }, (file) => file.replace('X', '') === ODD && file.includes('X'))

  // An inherited variable on the open block would make the browser style everything in it again.
  test('an open item sets no variable on its list', '- one\n- two\n', async (t) => {
    const names = `(() => { return [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules])
      .filter((rule) => rule.style && /^\\.blk\\.editing/.test(rule.selectorText) && !/[ >]/.test(rule.selectorText)).flatMap((rule) => [...rule.style]).filter((name) => name.startsWith('--')).join() })()`
    await t.click('two')
    const set = await t.evaluate(names)
    if (set) say(set)
  }, '- one\n- two\n')

  for (const [what, text] of [['heading', 'one\n\n## two\n'], ['big heading', 'one\n\n# two\n'], ['quote', 'one\n\n> two\n'], ['paragraph', 'one\n\ntwo\n']]) {
    test(`the grip is beside the text of an open ${what}`, text, async (t) => {
      await t.click('two')
      await t.wait(60)
      const [, top, , bottom] = await t.boxOf('two')
      const away = (await t.evaluate(`document.querySelector('#grip').getBoundingClientRect().y + 12`)) - (top + bottom) / 2
      if (Math.abs(away) > 3) say(`${away} px away`)
    }, text)
  }

  for (const level of [1, 2, 3, 4, 5, 6]) {
    const text = `one\n\n${'#'.repeat(level)} two\n\nend\n`
    test(`an open heading ${level}: its marks are beside its text, and no line goes up or down`, text, async (t) => {
      const placesOf = () => Promise.all(['one', 'two', 'end'].map((word) => t.boxOf(word)))
      const before = await placesOf()
      await t.click('two')
      await t.wait(40)
      const after = await placesOf()
      after.forEach(([, top], i) => {
        if (Math.abs(top - before[i][1]) > 1) say(`line ${i} went ${top - before[i][1]} px down`)
      })
      const [marksLeft, marksTop, , marksBottom] = await t.boxOf('#'.repeat(level))
      const [left, top, , bottom] = after[1]
      if (!(marksLeft < left && Math.abs(marksTop - top) < 1 && Math.abs(marksBottom - bottom) < 1)) say('the marks are not beside the text')
      if (Math.abs(marksLeft - before[1][0]) > 1) say('the marks do not start where the text did')
    }, text)
  }
  for (const [keys, want] of [[['X'], 'one\n\nX## two\n'], [['Backspace', 'X'], 'oneXtwo\n'], [['Enter', 'X'], 'one\n\n\nX## two\n']]) {
    test(`Home in a heading is in front of its marks, then ${keys.join(' ')}`, 'one\n\n## two\n', async (t) => {
      await t.clickHome('two')
      for (const key of keys) await t.press(key)
    }, want)
  }
}
