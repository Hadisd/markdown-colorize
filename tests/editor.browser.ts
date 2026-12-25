// Regression tests that need a real DOM. Run `npm run test:browser`, then open the printed URL.
import { blockAt, blocksOf, spanOf } from '../editor/blocks'
import { mountFind } from '../editor/find'
import { mountFolding } from '../editor/fold'
import { createImageLoader } from '../editor/images'
import { openMenu } from '../editor/menu'
import { mountBlockMoving, moveRange, standsAlone } from '../editor/moveBlock'
import { mountOutlineTree } from '../editor/outlineTree'
import { mountPage } from '../editor/page'
import { mountTableEditing } from '../editor/tableEdit'
import { renderBlocks } from '../src/render'
import { equal, page, pause, runAll } from './browserPage'

/** Raw HTML that is not balanced stays inside its own block, and a redraw shows nothing twice. */
function unbalancedHtml() {
  for (const html of ['<div align="center">', '<table>', '</div><p>x</p>', '</div>', '</div></div><div>', '<!--x--><td>']) {
    const { docEl, placer, close } = page()
    for (const word of ['One', 'Two', 'Three']) {
      const { blocks } = renderBlocks(`# Title\n\n${html}\n\nInside\n\n${word}\n`)
      placer.place(blocks)
      equal(docEl.querySelectorAll('.blk').length, blocks.length, `${html}: blocks on the page`)
      equal(blocksOf(docEl).map((b) => spanOf(b).from), blocks.map((b) => b.from), `${html}: their order`)
      equal(blocksOf(docEl).at(-1)?.textContent?.trim(), word, `${html}: the last block`)
    }
    close()
  }
}

/** Folds and collapsed entries made before the file was located are kept once it is. */
async function earlyFolds() {
  const { docEl, placer, close } = page()
  placer.place(renderBlocks('# A\n\ntext\n\n## B\n\ntext\n').blocks)
  const kept: Record<string, string[]> = {}
  const store = { get: async () => undefined, set: async (key: string, value: { ids: string[] }) => { kept[key] = value.ids } }
  let located: (key: string) => void = () => {}
  const where = new Promise<string>((resolve) => (located = resolve))
  const folds = mountFolding({ docEl, storage: where.then(() => ({ store, key: 'folds' })) })
  folds.refresh()
  folds.fold(blocksOf(docEl)[2])
  const nav = document.createElement('nav')
  mountOutlineTree(nav, { storage: where.then(() => ({ store, key: 'outline' })) })
    .show([{ depth: 1, text: 'A', id: 'a' }, { depth: 2, text: 'B', id: 'b' }])
  nav.querySelector<HTMLElement>('button.ofold')!.click()
  equal(kept, {}, 'nothing kept before the file is located')
  located('')
  await pause(20)
  equal(kept.folds, ['user-content-b'], 'the early fold')
  equal(kept.outline, ['a'], 'the early collapsed entry')
  close()
}

/** Fold all reads the block list a fixed number of times, however many headings there are. */
async function foldAllReads() {
  const reads = async (n: number): Promise<number> => {
    const { docEl, placer, close } = page()
    placer.place(renderBlocks(Array.from({ length: n }, (_, i) => `## H${i}\n\ntext`).join('\n\n')).blocks)
    const folds = mountFolding({ docEl, storage: Promise.resolve({ store: { get: async () => undefined, set: async () => {} }, key: 'k' }) })
    folds.refresh()
    await pause(20)
    let count = 0
    const { children } = docEl
    Object.defineProperty(docEl, 'children', { get: () => (count++, children) })
    folds.setAll(true)
    close()
    return count
  }
  equal(await reads(200), await reads(20), 'reads of the block list')
}

/** A block refused everywhere is given up on quickly; one that fits still moves. */
function steps() {
  const { scroll, docEl, placer, close } = page()
  let text = Array.from({ length: 50 }, (_, i) => `Paragraph ${i}`).join('\n\n') + '\n\n```js\nnever closed\n'
  let drops = 0
  let refused = 0
  const draw = () => placer.place(renderBlocks(text).blocks)
  draw()
  const moving = mountBlockMoving({
    scroll, docEl, active: () => null, add: document.createElement('button'), topIsFixed: () => false,
    begin: (blk) => ({ ...spanOf(blk) }),
    refused: () => { refused++ },
    drop: (range, at, apart) => {
      drops++
      const moved = moveRange(text, range.from, range.to, Math.min(at, text.length))
      if (!moved || !standsAlone(moved.text, renderBlocks(moved.text).blocks, moved, apart)) return null
      text = moved.text
      draw()
      return blockAt(docEl, moved.from) ?? null
    }
  })
  const before = text
  equal(moving.step(blocksOf(docEl).at(-1)!, 'up'), null, 'an open fence')
  equal([text === before, drops <= 6, refused], [true, true, 1], 'left alone, few tries, said once')
  const placed = moving.step(blocksOf(docEl)[3], 'up')
  equal([placed?.textContent?.trim(), blocksOf(docEl)[2] === placed, refused], ['Paragraph 3', true, 1], 'a paragraph moves up')
  close()
}

/** After a move, the grip is beside the block: not where the block was when it started to slide into place. */
async function gripAfterMove() {
  const { scroll, docEl, placer, close } = page()
  let text = Array.from({ length: 9 }, (_, i) => `Paragraph ${i}`).join('\n\n')
  const draw = () => placer.place(renderBlocks(text).blocks)
  draw()
  let active: HTMLElement | null = blocksOf(docEl)[2]
  const moving = mountBlockMoving({
    scroll, docEl, active: () => active, add: document.createElement('button'), topIsFixed: () => false,
    begin: (blk) => ({ ...spanOf(blk) }), refused() {},
    drop: (range, at) => {
      text = moveRange(text, range.from, range.to, Math.min(at, text.length))!.text
      draw()
      return blocksOf(docEl).find((b) => b.textContent!.trim() === 'Paragraph 2') ?? null
    }
  })
  active = moving.step(active, 'down')
  await pause(400)
  const range = document.createRange()
  range.selectNodeContents(active!.querySelector('p')!)
  const line = range.getBoundingClientRect()
  const grip = parseFloat(document.querySelector<HTMLElement>('#grip')!.style.top) + scroll.getBoundingClientRect().top - scroll.scrollTop
  equal([blocksOf(docEl).indexOf(active!), Math.round(grip + 12 - line.top - line.height / 2) || 0], [3, 0], 'the block, and how far the grip is from it')
  close()
}

/** A redraw around the block being typed in never moves that block, so it keeps the focus. */
function heldBlock() {
  const { docEl, placer, close } = page()
  const blocks = (text: string) => renderBlocks(text).blocks
  placer.place(blocks('A\n\nMine\n\nB\n\nC\n'))
  const el = blocksOf(docEl)[1]
  placer.changedInPlace(el)
  el.innerHTML = '<textarea>typing</textarea>'
  const field = el.firstElementChild as HTMLElement
  field.focus()
  let left = 0
  field.addEventListener('blur', () => { left++ })
  // Blocks from below it go above, new ones come, and then no other block is kept at all.
  for (const [text, at] of [['B\n\nC\n\nNew\n\nMine\n\nA\n', 3], ['x\n\nMine\n\ny\n', 1]] as const) {
    placer.place(blocks(text), { at, el })
    equal([blocksOf(docEl)[at] === el, document.activeElement === field, left], [true, true, 0], 'the block being typed in')
    equal(blocksOf(docEl).length, blocks(text).length, 'the blocks around it')
  }
  close()
}

/** Find counts again when the page is drawn, also when the file became empty. */
function findAfterDraw() {
  const { scroll, docEl, close } = page()
  const bar = document.createElement('div')
  const before = bar.appendChild(document.createElement('i'))
  scroll.before(bar)
  const find = mountFind({ bar, before, scroll, docEl })
  const view = mountPage({
    mdx: false, scroll, docEl, info: document.createElement('span'), showOutline() {}, refreshFolds() {}, refreshFind: find.refresh,
    images: createImageLoader({ request: async () => null, text: () => '' })
  })
  view.draw('one word, two word\n')
  bar.querySelector('button')!.click()
  const row = document.querySelector('#find')!
  const input = row.querySelector('input')!
  input.value = 'word'
  input.dispatchEvent(new Event('input'))
  const count = () => row.querySelector('.count')!.textContent
  equal(count(), '1 / 2', 'matches')
  // Hidden heading anchor "#" must not match Find.
  view.draw('# Heading\n\nBody text\n')
  input.value = '#'
  input.dispatchEvent(new Event('input'))
  equal(count(), 'No results', 'hidden heading anchor does not match #')
  input.value = 'Heading'
  input.dispatchEvent(new Event('input'))
  equal(count(), '1 / 1', 'heading text still matches')
  view.draw('')
  equal([count(), docEl.querySelectorAll('.blk-empty').length], ['No results', 1], 'an emptied file')
  row.remove()
  bar.remove()
  close()
}

/** The menu takes the focus only once its owner holds it; keys skip what is off. */
function menuKeys() {
  const did: string[] = []
  const item = (label: string, disabled = false) => ({ label, disabled, run: () => { did.push(label) } })
  const menu = openMenu({
    label: 'Test', items: [item('off', true), item('a'), item('b'), item('c')], at: () => ({ x: 9999, y: -50 }),
    cancelled: () => { did.push('cancelled') }, left: () => { did.push('left') }
  })
  equal(menu.node.contains(document.activeElement), false, 'focus before focus()')
  menu.focus()
  const press = (key: string) => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    return document.activeElement!.textContent
  }
  equal([press('ArrowUp'), press('ArrowDown'), press('End'), press('Home')], ['c', 'a', 'c', 'a'], 'keys')
  const box = menu.node.getBoundingClientRect()
  equal([box.right <= innerWidth, box.top >= 0], [true, true], 'inside the window')
  press('Escape')
  equal([did, menu.node.isConnected], [['cancelled'], false], 'Esc')
}

/** Only the cell that was edited is drawn again; a new row draws the whole table. */
function tableCells() {
  const { docEl, placer, close } = page()
  let text = 'Above\n\n| a | b |\n| --- | --- |\n| **1** | 2 |\n| 3 | `4` |\n\nBelow\n'
  let steps = 0
  placer.place(renderBlocks(text).blocks)
  const [, blk, below] = blocksOf(docEl)
  const tables = mountTableEditing({
    docEl, canEdit: () => true, whenReleased: (close) => close(), text: () => text, write: (next) => { text = next },
    record: (before, after) => { if (before !== after) steps++ },
    render: (markdown) => renderBlocks(markdown, { definitions: '' }).blocks.map((b) => b.html).join(''),
    rendered() {}, editMarkdown() {}, undoPage() {}
  })
  const cells = () => Array.from(blk.querySelectorAll<HTMLElement>('th, td'))
  const press = (key: string) => tables.cell()!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  const type = (value: string) => {
    tables.cell()!.textContent = value
    tables.cell()!.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const was = cells()
  equal(tables.start(was[2]), true, 'a cell opens')
  equal([was[2].textContent, cells().every((cell, i) => cell === was[i])], ['**1**', true], 'its Markdown, in the table that was there')
  type('*one* | two')
  press('Tab')
  equal([cells()[2].innerHTML, tables.cell() === was[3]], ['<em>one</em> | two', true], 'the cell that was left, and the next one')
  equal(cells().filter((cell, i) => cell === was[i]).length, 5, 'cells that stayed')
  press('Escape')
  equal([text.includes('| *one* \\| two | 2 |'), steps], [true, 1], 'the file, in one step')
  equal(text.slice(spanOf(below).from, spanOf(below).to), 'Below', 'the place of the block after it')
  tables.start(cells()[5])
  press('Tab') // out of the last cell
  equal([cells().length, tables.cell() === cells()[6]], [8, true], 'a new row')
  tables.start(cells()[1])
  type('**B**')
  press('Enter')
  equal([cells()[1].outerHTML, blk.querySelectorAll('.cell-editing').length], ['<th><strong>B</strong></th>', 0], 'a cell of the header')
  close()
}

void runAll({
  'unbalanced HTML': unbalancedHtml, 'early folds': earlyFolds, 'fold all': foldAllReads, steps, 'the grip after a move': gripAfterMove, 'held block': heldBlock,
  'find after a draw': findAfterDraw, 'menu keys': menuKeys, 'table cells': tableCells
})
