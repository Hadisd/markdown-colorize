// Focus mode: which block is bright.
const WORDS = 'some words that say a little more. '.repeat(6)
const LONG = `# Title\n\nintro ${WORDS}\n\n${Array.from({ length: 16 }, (_, i) => `para${i} ${WORDS}`).join('\n\n')}\n\n## Late\n\nlast words\n`
const SHORT = 'one\n\n## Two\n\nthree\n\n- four\n- five\n\nsix\n'

export default function focusMode(test) {
  const say = (what) => { throw new Error(what) }
  const toggle = async (t) => {
    await t.evaluate(`document.querySelector('#bar [aria-label="Focus mode"]').click()`)
    await t.wait(20)
  }
  /** The first words of the blocks that are bright, or will be once they have faded in. */
  const bright = (t) => t.evaluate(`[...document.querySelectorAll('#doc .blk')].filter((blk) => { blk.getAnimations().forEach((a) => a.finish()); return getComputedStyle(blk).opacity === '1' }).map((blk) => blk.innerText.trim().split(/\\s/)[0]).join(' ')`)
  const expect = async (t, want, when) => {
    const got = await bright(t)
    if (got !== want) say(`${when}: ${got || 'nothing'}, not ${want}`)
  }
  const scrollTo = async (t, y) => {
    await t.wait(200) // later than a jump
    await t.evaluate(`document.querySelector('#scroll').scrollTop = ${y}`)
    await t.wait(60)
  }

  test('scrolling leads through the page, from the first block to the last', LONG, async (t) => {
    await toggle(t)
    await expect(t, 'Title intro', 'at the top')
    const seen = []
    await t.wait(200) // later than a jump
    const most = await t.evaluate(`(() => { const s = document.querySelector('#scroll'); return s.scrollHeight - s.clientHeight })()`)
    for (let y = 25; y < most; y += 25) {
      await t.evaluate(`document.querySelector('#scroll').scrollTop = ${y}`)
      await t.wait(25)
      const at = await bright(t)
      if (seen.at(-1) !== at) seen.push(at)
    }
    const want = Array.from({ length: 16 }, (_, i) => `para${i}`)
    const missing = want.filter((word) => !seen.includes(word))
    if (missing.length > 0) say(`passed over: ${missing.join(' ')}`)
    await scrollTo(t, most + 100)
    await expect(t, 'last', 'at the end')
  }, LONG)
  test('the wheel leads through a page that fits the window', `${Array.from({ length: 12 }, (_, i) => `short${i}`).join('\n\n')}\n`, async (t) => {
    await toggle(t)
    const seen = []
    for (let i = 0; i < 40; i++) {
      await t.evaluate(`document.querySelector('#scroll').scrollBy(0, 12)`)
      await t.wait(i === 0 ? 200 : 25)
      const at = await bright(t)
      if (seen.at(-1) !== at) seen.push(at)
    }
    if (seen.at(-1) !== 'short11') say(seen.join(' '))
  }, `${Array.from({ length: 12 }, (_, i) => `short${i}`).join('\n\n')}\n`)
  test('a click, typing, leaving the block and the arrow keys', SHORT, async (t) => {
    await toggle(t)
    await expect(t, 'one', 'at first')
    await t.click('three')
    await expect(t, 'three', 'clicked')
    await t.type('X')
    await t.press('Escape')
    await expect(t, 'threeX', 'left')
    await t.press('ArrowDown')
    await expect(t, 'four', 'arrow down')
    await t.press('ArrowUp')
    await t.press('ArrowUp')
    await expect(t, 'Two threeX', 'a heading, with its text')
    await toggle(t)
    await expect(t, 'one Two threeX four six', 'turned off')
    if (await t.evaluate(`document.querySelector('.lit, .pointed') !== null`)) say('a block is still marked')
  }, SHORT.replace('three', 'threeX'))
  for (const [what, change, want] of [
    ['when it is left', (t) => t.press('Escape'), SHORT.replace('six', 'sixX')],
    ['when its text is undone', async (t) => { await t.press('Escape'); await t.wait(500); await t.press('z', 'ctrl') }, SHORT],
    ['when another tool changes it', async (t) => { await t.press('Escape'); await t.wait(500); await t.evaluate(`writeOutside(fileText().replace('sixX', 'seven'))`) }, SHORT.replace('six', 'seven')]
  ]) {
    test(`a block drawn again does not flicker: ${what}`, SHORT, async (t) => {
      await toggle(t)
      await t.click('six')
      await t.type('X')
      await t.wait(250) // it has faded in
      await t.evaluate(`{
        window.seen = []
        const look = () => { window.seen.push(getComputedStyle([...document.querySelectorAll('#doc .blk')].at(-1)).opacity); if (window.seen.length < 60) requestAnimationFrame(look) }
        requestAnimationFrame(look)
      }`)
      await change(t)
      await t.wait(300)
      const seen = await t.evaluate('window.seen.join(" ")')
      if (!/^1( 1)*$/.test(seen)) say(seen)
    }, want)
  }
  test('a jump from the outline and a search light where they lead', LONG, async (t) => {
    await toggle(t)
    await t.evaluate(`document.querySelector('#bar [aria-label="Outline"]').click()`)
    await t.wait(50)
    await t.evaluate(`[...document.querySelectorAll('#outline a')].find((a) => a.textContent.includes('Late')).click()`)
    await t.wait(700)
    await expect(t, 'Late last', 'the outline')
    await t.press('f', 'ctrl')
    await t.type('para11')
    await t.wait(400)
    await expect(t, 'para11', 'a search')
    await scrollTo(t, 0)
    await expect(t, 'Title intro', 'scrolled on')
  }, LONG)
  test('a fold hides the bright block', '## One\n\nunder\n\n## Two\n\nmore\n', async (t) => {
    await toggle(t)
    await t.click('under')
    await t.press('Escape')
    await t.evaluate(`document.querySelector('.fold').click()`)
    await t.wait(30)
    if (await t.evaluate(`document.querySelector('.blk.lit:not(.fold-hidden)') === null`)) say('nothing bright is seen')
  }, '## One\n\nunder\n\n## Two\n\nmore\n')
}
