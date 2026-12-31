// Formulas that depend on the rest of the file, LaTeX's brackets while editing, and color codes.
const COMMANDS = 'start\n\n$$\\newcommand{\\foo}{X}$$\n\nuses $\\foo$ here\n'
const EQUATIONS = `see \\eqref{b} here

$$a \\label{a}$$

$$\\frac{\\frac{b}{c}}{\\frac{d}{e}} \\label{b}$$

${'text\n\n'.repeat(40)}end
`

export default function science(test) {
  const say = (what) => { throw new Error(what) }
  const same = (got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) say(`${JSON.stringify(got)}, not ${JSON.stringify(want)}`) }
  /** The formulas on the page as they are seen. */
  const formulas = (t) => t.evaluate(`[...document.querySelectorAll('#doc .katex-html')].map((el) => el.innerText.replace(/[\\u200b\\s]/g, ''))`)
  const references = (t) => t.evaluate(`[...document.querySelectorAll('#doc .katex-html [data-eqref]')].map((el) => el.innerText)`)

  test('a command changed in one block changes the formulas after it', COMMANDS, async (t) => {
    same(await formulas(t), ['X'])
    await t.click('newcommand')
    await t.press('End')
    await t.press('ArrowLeft')
    await t.press('ArrowLeft')
    await t.press('ArrowLeft')
    await t.type('Y')
    await t.clickAway()
    await t.wait(900)
    same(await formulas(t), ['XY'])
  }, COMMANDS.replace('{X}', '{XY}'))

  test('a block that uses a command is drawn with it after an edit', COMMANDS, async (t) => {
    await t.click('uses')
    await t.type('A')
    await t.clickAway()
    same(await formulas(t), ['X'])
  }, (file) => file.replace('A', '') === COMMANDS && file.includes('A'))

  test('references have the numbers of their equations, and lead there', EQUATIONS, async (t) => {
    same(await references(t), ['2'])
    await t.clickAt(...await t.evaluate(`(() => { const b = document.querySelector('#doc .katex-html [data-eqref]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] })()`))
    await t.wait(700)
    same(await t.opened(), null)
    const top = await t.evaluate(`document.querySelectorAll('.math-block')[1].getBoundingClientRect().top - document.querySelector('#scroll').getBoundingClientRect().top`)
    if (top < 0 || top > 200) say(`the equation is ${top} px from the top`)
  }, EQUATIONS)

  test('without its equation a reference has no number', EQUATIONS, async (t) => {
    await t.focusBlock(2)
    await t.press('Enter')
    await t.press('a', 'ctrl')
    await t.press('Delete')
    await t.press('Escape')
    await t.wait(900)
    same(await references(t), ['??'])
  }, EQUATIONS.replace(/\$\$\\frac.*/, ''))

  for (const [what, text, want] of [
    ['on its lines', 'one\n\n\\[\nx = 1\n\\]\n\nend\n', 'one\n\n\\[\nx = 1X\n\\]\n\nend\n'],
    ['on one line', 'one\n\n\\[ x = 1 \\]\n\nend\n', 'one\n\n\\[ x = 1 X\\]\n\nend\n']
  ]) {
    test(`a formula in square brackets ${what}: typing goes on before its end`, text, async (t) => {
      await t.clickIn('.math-block')
      await t.type('X')
    }, want)
  }

  test('italic on a word between formulas in round brackets: their stars are no marks', 'the \\(a*b\\) word \\(c*d\\)\n', async (t) => {
    await t.drag('word')
    await t.press('i', 'ctrl')
  }, 'the \\(a*b\\) *word* \\(c*d\\)\n')

  test('a line of escaped brackets is text: it can be bold', '\\[1\\] some word\n', async (t) => {
    await t.drag('word')
    await t.press('b', 'ctrl')
  }, '\\[1\\] some **word**\n')
  test('the same while it is open', '\\[1\\] some word\n', async (t) => {
    await t.click('some')
    await t.drag('word')
    await t.wait(300)
    if (!(await t.evaluate(`document.querySelector('#format-bar')?.getBoundingClientRect().height > 0`))) say('no format bar')
    await t.press('b', 'ctrl')
  }, '\\[1\\] some **word**\n')

  const COLORS = 'one #a5e3eb two `#fff` three\n\n- a #ff0000 four\n\nend\n'
  for (const word of ['one', 'four']) {
    test(`a click moves no text beside a color code: ${word}`, COLORS, async (t) => {
      const words = ['one', 'four', 'end']
      const places = async () => Promise.all(words.map((w) => t.boxOf(w)))
      const before = await places()
      await t.click(word)
      await t.wait(40)
      const after = await places()
      words.forEach((w, i) => {
        const far = Math.max(Math.abs(after[i][0] - before[i][0]), Math.abs(after[i][1] - before[i][1]))
        if (far > 1) say(`${w} moved ${far} px`)
      })
      const codes = await t.evaluate(`[...document.querySelectorAll('#doc .swatch')].map((el) => getComputedStyle(el, '::after').backgroundColor)`)
      same(codes, ['rgb(165, 227, 235)', 'rgb(255, 255, 255)', 'rgb(255, 0, 0)'])
    }, COLORS)
  }

  test('a click after a color code: the cursor is there', 'a #a5e3eb then more\n', async (t) => {
    const [left, top, right, bottom] = await t.boxOf('then')
    await t.clickAt(left + (right - left) / 4 + 1, (top + bottom) / 2)
    await t.type('X')
  }, 'a #a5e3eb tXhen more\n')
}
