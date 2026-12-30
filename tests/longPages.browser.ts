// Regression tests for what keeps long files fast. Run `npm run test:browser`, then open the printed URL.
import { blockAt, blockNear, blocksInView, blocksOf, firstShownBlockBelow, insertBlock, nextBlock, previousBlock, spanOf, tidyParts } from '../editor/blocks'
import { mountFind } from '../editor/find'
import { mountFolding } from '../editor/fold'
import { jump, mountInView, resize } from '../editor/inView'
import { mountOutlineTree } from '../editor/outlineTree'
import { partAtSource } from '../editor/partialEdit'
import { trackPress } from '../editor/press'
import { trackHeading } from '../editor/readingHeading'
import { CSS as PAGE_CSS } from '../editor/styles'
import { renderBlocks } from '../src/render'
import { equal, page, pause, runAll } from './browserPage'

const lines = (count: number, line: (i: number) => string): string => Array.from({ length: count }, (_, i) => line(i)).join('\n')
const FENCE = '```'

/** The blocks are kept in parts. However they come and go, they are in the file's order and no part grows without end. */
function parts() {
  const { docEl, placer, close } = page()
  placer.place(renderBlocks(lines(200, (i) => `Paragraph ${i}\n`)).blocks)
  const names = () => blocksOf(docEl).map((b) => b.textContent!.trim().replace('Paragraph ', ''))
  equal([docEl.childElementCount, names().length, names()[199]], [5, 200, '199'], 'blocks in parts')
  const [edge, held] = [blocksOf(docEl)[39], blocksOf(docEl)[60]]
  equal([nextBlock(edge)?.textContent?.trim(), previousBlock(nextBlock(edge)!) === edge, previousBlock(blocksOf(docEl)[0])],
    ['Paragraph 40', true, null], 'the block beside one at the edge of its part')
  held.tabIndex = 0
  held.focus()
  let left = 0
  held.addEventListener('blur', () => { left++ })
  const want = names()
  const added = Array.from({ length: 100 }, (_, i) => `new ${i}`)
  for (const name of added) {
    const blk = document.createElement('div')
    blk.className = 'blk'
    blk.textContent = name
    insertBlock(docEl, blk, held)
  }
  want.splice(60, 0, ...added)
  const sizes = () => Array.from(docEl.children, (part) => part.childElementCount)
  tidyParts(docEl, held)
  equal([names(), document.activeElement === held, left], [want, true, 0], 'after a part grew')
  equal(sizes().every((n) => n <= 80), true, 'no part is too large')
  for (const blk of blocksOf(docEl).slice(0, 40)) blk.remove()
  tidyParts(docEl)
  equal([names(), sizes().every((n) => n > 0)], [want.slice(40), true], 'after a part was emptied')
  close()
}

/** The places of blocks are found part by part. */
function places() {
  const { docEl, placer, close } = page()
  placer.place(renderBlocks(lines(400, (i) => `Paragraph ${i}\n`)).blocks)
  const all = blocksOf(docEl)
  for (const at of [0, 39, 40, 120, 399]) {
    const { from, to } = spanOf(all[at])
    equal(blockAt(docEl, from) === all[at], true, `blockAt(${at})`)
    equal(blockAt(docEl, to, true) === all[at], true, `blockAt end(${at})`)
  }
  const mid = all[150].getBoundingClientRect()
  equal(firstShownBlockBelow(docEl, mid.top - 1) === all[150], true, 'firstShownBlockBelow')
  equal(blockNear(docEl, mid.left + 2, mid.top + 2)?.blk === all[150], true, 'blockNear')
  close()
}

/** Waits until some frames were painted: within a frame, the browser may not have put the page back in its place yet. */
const frames = async (count: number) => { for (let i = 0; i < count; i++) await new Promise((done) => requestAnimationFrame(() => setTimeout(done))) }
/** A page that looks as it does in Orca, in a window 400 px high. The browser leaves out what is far from it. */
const longPage = (text: string) => {
  const { scroll, docEl, placer, close } = page()
  const style = document.head.appendChild(document.createElement('style'))
  style.textContent = PAGE_CSS
  scroll.style.cssText = 'height: 400px; overflow: auto; position: relative'
  mountInView({ scroll, docEl })
  placer.place(renderBlocks(text).blocks)
  const isLaidOut = (el: Element) => el.checkVisibility({ contentVisibilityAuto: true })
  return {
    scroll, docEl, isLaidOut,
    /** How far below the top of the view `el` is. */
    below: (el: Element) => Math.round(el.getBoundingClientRect().top - scroll.getBoundingClientRect().top) || 0,
    blank: () => blocksInView(docEl, scroll.getBoundingClientRect()).filter((blk) => !isLaidOut(blk)).length,
    /** Waits until the heights of all the parts are known. */
    settle: async () => {
      for (let was = 0, same = 0, end = Date.now() + 8000; same < 25 && Date.now() < end; was = scroll.scrollHeight) {
        await pause(20)
        same = scroll.scrollHeight === was ? same + 1 : 0
      }
    },
    close: () => { style.remove(); close() }
  }
}
const uneven = lines(600, (i) => `Paragraph ${i} ${'and more words '.repeat(i % 40)}\n`)

/** Only what is near the view is laid out. A jump lands where it should all the same, with nothing blank, and what is
 *  read stays in place while the heights of the other parts become known. */
async function inView() {
  const { scroll, docEl, isLaidOut, below, blank, settle, close } = longPage(uneven)
  const all = blocksOf(docEl)
  await frames(3)
  const guessed = scroll.scrollHeight
  equal([isLaidOut(all[0]), isLaidOut(all[599])], [true, false], 'the first block and the last')
  for (const at of [400, 120, 590, 300]) {
    jump(all[at], () => all[at].scrollIntoView({ block: 'center' }))
    const place = below(all[at])
    equal([place > 50 && place < 200, blank()], [true, 0], `block ${at} in the middle, nothing blank`)
    for (let i = 0; i < 6; i++) {
      await frames(1)
      equal([Math.abs(below(all[at]) - place) <= 1, blank()], [true, 0], `block ${at} ${i + 1} frames later`)
    }
  }
  for (const at of [20000, 3000]) {
    scroll.scrollTop = at // as with the scrollbar
    await frames(1)
    equal(blank(), 0, `scrolled to ${at}`)
  }
  jump(all[300], () => all[300].scrollIntoView({ block: 'center' }))
  const place = below(all[300])
  await settle()
  equal([Math.abs(below(all[300]) - place) <= 1, isLaidOut(all[0])], [true, false], 'once the heights are known')
  const height = scroll.scrollHeight
  for (const part of docEl.children) (part as HTMLElement).style.contentVisibility = 'visible'
  equal([Math.abs(scroll.scrollHeight - height) <= 2, Math.abs(height - guessed) > 1000], [true, true], `the height of the page: guessed ${guessed}, then ${height}, really ${scroll.scrollHeight}`)
  close()
}

/** With another text size the line being read stays at the top, and only what is in view is laid out: at most three
 *  parts where the smaller or larger page leaves the view, and three where the line being read is. */
async function anotherSize() {
  const { scroll, docEl, isLaidOut, blank, close } = longPage(uneven)
  const reading = blocksOf(docEl)[315]
  const { top } = scroll.getBoundingClientRect()
  const above = () => {
    const box = reading.getBoundingClientRect()
    return Math.round(((top - box.top) / box.height) * 20) / 20
  }
  jump(reading, () => {
    const box = reading.getBoundingClientRect()
    scroll.scrollTop += box.top + box.height * 0.6 - top
  })
  equal(above(), 0.6, 'how much of the block is above the view')
  for (const size of ['30px', '8px', '22px']) {
    resize(docEl, () => { docEl.style.fontSize = size })
    equal([above(), blank(), Array.from(docEl.children).filter((part) => isLaidOut(part.firstElementChild!)).length <= 6], [0.6, 0, true], `at ${size}`)
    await frames(3)
    equal([above(), blank()], [0.6, 0], `at ${size}, some frames later`)
  }
  close()
}

/** Folded and opened, a long page stays at the heading being read, with no part left blank. */
async function foldsOfALongPage() {
  const { docEl, below, blank, close } = longPage(lines(40, (i) => `## Section ${i}\n\n${lines(30, (k) => `Paragraph ${k} of ${i}\n`)}`))
  const folds = mountFolding({ docEl, storage: Promise.resolve({ store: { get: async () => undefined, set: async () => {} }, key: 'k' }) })
  folds.refresh()
  await frames(3)
  const heading = blocksOf(docEl)[31 * 25]
  jump(heading, () => heading.scrollIntoView({ block: 'start' }))
  for (const fold of [true, false, true, false]) {
    resize(docEl, () => folds.setAll(fold))
    for (let i = 0; i < 8; i++) {
      equal([Math.abs(below(heading)) <= 1, blank()], [true, 0], `${fold ? 'folded' : 'opened'}, ${i} frames later`)
      await frames(1)
    }
  }
  close()
}

/** Another size tried out, or everything folded, and back again: the line being read is where it was, also when the page
 *  ended before it meanwhile. Once the reader has gone on from there, that line is forgotten. */
async function thereAndBack() {
  const { scroll, docEl, below, close } = longPage(lines(40, (i) => `## Section ${i}\n\n${lines(6, (k) => `Paragraph ${k} of ${i}\n`)}`))
  const folds = mountFolding({ docEl, storage: Promise.resolve({ store: { get: async () => undefined, set: async () => {} }, key: 'k' }) })
  folds.refresh()
  await frames(3)
  const first = () => firstShownBlockBelow(docEl, scroll.getBoundingClientRect().top)!
  const [small, normal, large] = [4, 15, 30].map((px) => () => { docEl.style.fontSize = `${px}px` })
  const [fold, open] = [true, false].map((all) => () => folds.setAll(all))
  for (const at of [1, 0.52]) {
    scroll.scrollTop = (scroll.scrollHeight - scroll.clientHeight) * at
    await frames(2)
    const reading = first()
    const place = below(reading)
    for (const [there, back] of [[small, normal], [large, normal], [fold, open]]) {
      resize(docEl, there)
      await frames(3)
      if (at === 1 && there === small) equal(first() === reading, false, 'whether the end of the page is far enough down')
      resize(docEl, back)
      equal(Math.abs(below(reading) - place) <= 1, true, `"${reading.textContent!.trim()}", moved by ${below(reading) - place}`)
      await frames(3)
    }
  }
  const reading = first()
  resize(docEl, fold)
  const heading = first()
  heading.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  resize(docEl, open)
  equal([heading === reading, Math.abs(below(heading)) <= 1], [false, true], 'at the heading, once the page was clicked')
  close()
}

/** A page of 40 sections, taller and taller, and jumps to their headings. */
const sections = () => {
  const it = longPage(lines(40, (i) => `## Section ${i}\n\n${lines(20, (k) => `Paragraph ${k} ${'words '.repeat(i * 5)}\n`)}`))
  let marked = ''
  const { goTo } = trackHeading({ ...it, outline: document.createElement('nav'), mark: (id) => { marked = id }, reveal() {}, beforeJump() {} })
  const heading = (i: number) => it.docEl.querySelector(`[id$="section-${i}"]`)!
  return { ...it, heading, marked: () => marked, goTo: (i: number) => goTo(`section-${i}`), isThere: (i: number) => Math.abs(it.below(heading(i))) <= 1 }
}

/** A link to a heading lands on it, near or far, though the heights on the way are guesses and frames can be slow.
 *  Nothing is blank meanwhile, and the text never moves back. */
async function glides() {
  for (const { to, busy = 0 } of [{ to: [38, 4] }, { to: [30, 29, 31] }, { to: [22, 39], busy: 130 }]) {
    const { scroll, docEl, below, blank, heading, marked, goTo, isThere, close } = sections()
    const firstInView = () => blocksInView(docEl, scroll.getBoundingClientRect())[0]
    for (const i of to) {
      const from = scroll.scrollTop
      const down = below(heading(i)) > 0
      goTo(i)
      equal(scroll.scrollTop, from, `section ${i} is not there at once`)
      let seen = firstInView()
      let was = below(seen)
      for (const end = Date.now() + 900; Date.now() < end; await frames(1)) {
        const moved = below(seen) - was
        equal([blank(), scroll.scrollTop !== from || Date.now() < end - 700, down ? moved <= 1 : moved >= -1], [0, true, true],
          `on the way to section ${i}, with frames of ${busy} ms, where the text moved by ${moved}`)
        seen = firstInView()
        was = below(seen)
        for (const next = Date.now() + busy; Date.now() < next;);
      }
      equal([marked(), isThere(i)], [`section-${i}`, true], `section ${i}`)
    }
    close()
  }
}

/** On the way to a heading, a key goes there at once and the wheel stops the page. */
async function takingOver() {
  const { scroll, marked, goTo, isThere, close } = sections()
  goTo(20)
  await frames(3)
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }))
  equal(isThere(20), true, 'there at once, with a key')
  goTo(35)
  await frames(8)
  equal(marked(), 'section-35', 'marked on the way')
  scroll.dispatchEvent(new WheelEvent('wheel'))
  const stopped = scroll.scrollTop
  await frames(8)
  equal([scroll.scrollTop, marked()], [stopped, 'section-20'], 'where the wheel stopped it')
  close()
}

/** The entries of a long outline are in parts too, however they come and go. The marked one can always be seen. */
async function longOutline() {
  const style = document.head.appendChild(document.createElement('style'))
  style.textContent = PAGE_CSS
  const nav = document.body.appendChild(document.createElement('nav'))
  nav.id = 'outline'
  nav.style.cssText = 'display: block; height: 400px'
  const { show, mark } = mountOutlineTree(nav, { storage: Promise.resolve({ store: { get: async () => undefined, set: async () => {} }, key: 'k' }) })
  const toc = (names: number[]) => names.map((i) => ({ depth: i % 10 ? 3 : 2, text: `Heading ${i}`, id: `h${i}` }))
  const names = Array.from({ length: 900 }, (_, i) => i)
  const rows = () => Array.from(nav.querySelectorAll<HTMLElement>('.orow'))
  const isLaidOut = (el: Element) => el.firstElementChild!.checkVisibility({ contentVisibilityAuto: true })
  const inView = () => {
    const [top, { bottom }] = [nav.querySelector('.outline-head')!.getBoundingClientRect().bottom, nav.getBoundingClientRect()]
    return rows().filter((row) => row.getBoundingClientRect().top >= top - 1 && row.getBoundingClientRect().bottom <= bottom + 1)
  }
  show(toc(names))
  await frames(3)
  equal([isLaidOut(rows()[0]), isLaidOut(rows()[899])], [true, false], 'the first entry and the last')
  for (const at of [720, 30, 899, 455, 440]) {
    mark(`h${at}`)
    equal([inView().includes(rows()[at]), inView().every(isLaidOut)], [true, true], `entry ${at}, marked`)
  }
  rows()[440].querySelector('button')!.click()
  equal([rows().filter((row) => row.checkVisibility()).length, inView().every(isLaidOut)], [891, true], 'with one entry collapsed')
  const changed = [...names.slice(0, 455), 2000, 2001, ...names.slice(457, 800)]
  show(toc(changed))
  equal(rows().map((row) => row.querySelector('a')!.dataset.href), changed.map((i) => `#h${i}`), 'after some headings changed')
  show([])
  await frames(2)
  equal([rows().length, nav.textContent], [0, 'SectionsNo headings'], 'without headings')
  nav.remove()
  style.remove()
}

/** What is wider than the page can be scrolled to; the frame of a block being edited, a little wider, changes nothing. */
async function widerThanThePage() {
  const cells = Array.from({ length: 60 }, (_, i) => `<td>column number ${i}</td>`).join('')
  const { scroll, docEl, settle, close } = longPage(`${uneven}\n## Wide\n\n<table><tr>${cells}</tr></table>\n`)
  blocksOf(docEl)[0].classList.add('editing')
  await settle()
  equal([docEl.firstElementChild!.className, docEl.lastElementChild!.className], ['part', 'part wide'], 'the first part and the last')
  const last = Array.from(docEl.querySelectorAll('td')).at(-1)!
  last.scrollIntoView()
  await frames(2)
  const { left, top } = last.getBoundingClientRect()
  equal([scroll.scrollLeft > 0, document.elementFromPoint(left + 5, top + 5) === last], [true, true], 'the last column')
  const wide = docEl.lastElementChild!
  const place = () => [wide.getBoundingClientRect().top - docEl.getBoundingClientRect().top, wide.getBoundingClientRect().height].map(Math.round)
  const was = place()
  wide.classList.remove('wide')
  equal(place(), was, 'the place of the part once its table is folded')
  wide.classList.add('wide')
  resize(docEl, () => {}) // all parts are to be measured again
  scroll.style.display = 'none' // a hidden tab: nothing has a size
  await pause(400)
  scroll.style.display = ''
  await frames(1)
  equal(docEl.lastElementChild!.className, 'part wide', 'the last part, once it was hidden for a while')
  scroll.scrollTo(0, 0)
  await frames(3)
  resize(docEl, () => { docEl.style.fontSize = '14px' })
  equal(scroll.scrollWidth > scroll.clientWidth, true, 'as wide with another size, though out of view')
  close()
}

const code = lines(330, (i) => (i % 40 === 0 ? '' : i % 95 === 0 ? `text = """${i}\nmore\n"""` : `value_${i} = compute(${i}, "s")  # step ${i}`))
/** A page with a long block of code, in a window it does not fit in. */
const codePage = () => {
  const text = `# Code\n\n${FENCE}python\n${code}\n${FENCE}\n\nEnd\n`
  const it = page()
  it.scroll.style.cssText = 'height:300px;overflow:auto;white-space:pre'
  const style = document.head.appendChild(document.createElement('style'))
  style.textContent = '.lines { display: block }'
  it.placer.place(renderBlocks(text).blocks)
  return { ...it, text, close: () => { style.remove(); it.close() } }
}

/** Find goes to the match itself, not to the middle of a long block of code. */
function findInLongCode() {
  const { scroll, docEl, close } = codePage()
  const bar = document.createElement('div')
  scroll.before(bar)
  mountFind({ bar, before: bar.appendChild(document.createElement('i')), scroll, docEl })
  bar.querySelector('button')!.click()
  const row = document.querySelector('#find')!
  const input = row.querySelector('input')!
  for (const word of ['value_9 ', 'value_301', 'step 150', 'End']) {
    input.value = word
    input.dispatchEvent(new Event('input'))
    const [match] = (CSS as unknown as { highlights: Map<string, Set<StaticRange>> }).highlights.get('find-current')!
    const range = document.createRange()
    range.setStart(match.startContainer, match.startOffset)
    range.setEnd(match.endContainer, match.endOffset)
    const [at, box] = [range.getBoundingClientRect(), scroll.getBoundingClientRect()]
    equal([range.toString(), at.top >= box.top && at.bottom <= box.bottom], [word, true], 'the match, and whether it shows')
  }
  row.remove()
  bar.remove()
  close()
}

/** A line of a long block of code opens in the box it is drawn in, and closes as it was. */
function linesInBoxes() {
  const { docEl, text, close } = codePage()
  const blk = blocksOf(docEl)[1]
  const { from, to } = spanOf(blk)
  const raw = text.slice(from, to)
  const shown = blk.querySelector('code')!
  const boxes = Array.from(blk.querySelectorAll('.lines'))
  equal([boxes.length, shown.textContent === code], [4, true], 'boxes, with the text of the code')
  const ends = boxes.map((_, i) => boxes.slice(0, i + 1).reduce((sum, box) => sum + box.textContent!.length, 0))
  let at = 0
  for (const line of code.split('\n')) {
    const part = partAtSource(blk, raw, { kind: 'code', from: at + `${FENCE}python\n`.length, cursor: 0 })!
    equal(raw.slice(part.from, part.to), line, 'the line')
    const { host, restore } = part.mount()
    const before = document.createRange()
    before.setStart(shown, 0)
    before.setEndBefore(host)
    equal([boxes.indexOf(host.closest('.lines')!), before.toString() === code.slice(0, at)], [ends.findIndex((end) => at < end), true], `where line "${line}" opens`)
    restore()
    equal(shown.textContent === code, true, 'the code once the line is closed')
    at += line.length + 1
  }
  close()
}

/** Another tool changes the file above, or in, what is being read: the rest stays where it is. */
function readingOn() {
  const { scroll, docEl, placer, close } = page()
  scroll.style.cssText = 'height:300px;overflow:auto;overflow-anchor:none'
  const { holdStill } = trackPress({ main: scroll, scroll, docEl })
  const text = (from: number) => lines(60 - from, (i) => `Paragraph ${i + from}\n`)
  placer.place(renderBlocks(text(0)).blocks)
  scroll.scrollTop = 700
  const view = () => blocksInView(docEl, scroll.getBoundingClientRect())
  const [first, second] = view()
  const top = second.getBoundingClientRect().top
  const place = () => Math.round(second.getBoundingClientRect().top - top) || 0
  equal(first.getBoundingClientRect().bottom > scroll.getBoundingClientRect().top, true, 'the first block in view')
  for (const [what, next] of [['above', `New\n\nNew too\n\n${text(0)}`], ['away', text(9)], ['in view', text(0).replace(first.textContent!.trim(), 'Other words')]]) {
    holdStill(view(), () => placer.place(renderBlocks(next).blocks))
    equal([second.isConnected, place()], [true, 0], `text that changed ${what}`)
  }
  close()
}

void runAll({
  parts, places, 'what is in view': inView, 'another size': anotherSize, 'folds of a long page': foldsOfALongPage, 'there and back': thereAndBack, glides, 'taking over': takingOver,
  'long outline': longOutline, 'wider than the page': widerThanThePage, 'find in long code': findInLongCode, 'lines in boxes': linesInBoxes, 'reading on': readingOn
})
