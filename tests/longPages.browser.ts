// Regression tests for what keeps long files fast. Run `npm run test:browser`, then open the printed URL.
import { blockAt, blockNear, blocksInView, blocksOf, firstShownBlockBelow, insertBlock, nextBlock, previousBlock, spanOf, tidyParts } from '../editor/blocks'
import { mountFind } from '../editor/find'
import { layOutLater, recolor } from '../editor/layOutLater'
import { partAtSource } from '../editor/partialEdit'
import { trackPress } from '../editor/press'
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

/** Most of a long page is laid out after the first frame: by itself, or at once when the reader does something. */
async function restOfThePage() {
  const { docEl, placer, close } = page()
  const waiting = () => docEl.querySelectorAll('.later').length
  const draw = () => {
    placer.place(renderBlocks(lines(400, (i) => `Paragraph ${i} ${Math.random()}\n`)).blocks)
    layOutLater(docEl)
  }
  draw()
  equal(waiting(), 9, 'parts that wait')
  // A second layOutLater cancels the first cleanly without leaving stale parts.
  draw()
  equal(waiting(), 9, 'parts after redraw')
  window.dispatchEvent(new Event('pointerdown'))
  equal(waiting(), 0, 'after a press')
  draw()
  window.dispatchEvent(new Event('wheel'))
  equal(waiting(), 9, 'a turn of the wheel does not lay out the rest at once')
  draw()
  const deadline = Date.now() + 5000
  while (waiting() > 0 && Date.now() < deadline) await pause(20)
  equal(waiting(), 0, 'after a while')
  // Part-aware blockAt / firstShownBlockBelow / blockNear agree on a multi-part page.
  const all = blocksOf(docEl)
  for (const idx of [0, 39, 40, 120, 399]) {
    const { from, to } = spanOf(all[idx])
    equal(blockAt(docEl, from) === all[idx], true, `blockAt(${idx})`)
    equal(blockAt(docEl, to, true) === all[idx], true, `blockAt end(${idx})`)
  }
  const mid = all[150].getBoundingClientRect()
  equal(firstShownBlockBelow(docEl, mid.top - 1) === all[150], true, 'firstShownBlockBelow')
  equal(blockNear(docEl, mid.left + 2, mid.top + 2)?.blk === all[150], true, 'blockNear')
  close()
}

/** New colors reach the parts in sight at once and the others soon after, and nothing moves. */
async function newColors() {
  const { scroll, docEl, placer, close } = page()
  scroll.style.cssText = 'height:300px;overflow:auto'
  const style = document.head.appendChild(document.createElement('style'))
  style.textContent = '.part.later { content-visibility: auto; contain-intrinsic-size: auto 2400px } .tint .blk { color: rgb(1, 2, 3) }'
  placer.place(renderBlocks(lines(400, (i) => `Paragraph ${i}\n`)).blocks)
  const reading = blocksOf(docEl)[200]
  scroll.scrollTop = 0
  scroll.scrollTop = reading.getBoundingClientRect().top - scroll.getBoundingClientRect().top
  const place = () => [Math.round(reading.getBoundingClientRect().top), scroll.scrollHeight]
  const before = place()
  let changed = 0
  recolor(scroll, docEl, () => { changed++; docEl.classList.add('tint') })
  const waiting = () => docEl.querySelectorAll('.later').length
  equal([changed, waiting() > 4, reading.closest('.later')], [1, true, null], 'parts out of sight wait')
  equal([place()[0], Math.abs(place()[1] - before[1]) < 40], [before[0], true], 'right after the change')
  const deadline = Date.now() + 5000
  while (waiting() > 0 && Date.now() < deadline) await pause(20)
  equal([waiting(), place(), docEl.querySelectorAll('.part[style*="contain"]').length], [0, before, 0], 'after a while')
  equal(getComputedStyle(blocksOf(docEl)[399]).color, 'rgb(1, 2, 3)', 'the last block')
  style.remove()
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

void runAll({ parts, 'the rest of the page': restOfThePage, 'new colors': newColors, 'find in long code': findInLongCode, 'lines in boxes': linesInBoxes, 'reading on': readingOn })
