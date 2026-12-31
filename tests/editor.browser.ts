// Regression tests that need a real DOM. Run `npm run test:browser`, then open the printed URL.
import { mountAppearance } from '../editor/appearance'
import { mountFocusMode } from '../editor/focusMode'
import { blockAt, blocksOf, spanOf } from '../editor/blocks'
import { mountFind } from '../editor/find'
import { mountFolding } from '../editor/fold'
import { createImageLoader } from '../editor/images'
import { openMenu } from '../editor/menu'
import { mountBlockMoving, moveRange, standsAlone } from '../editor/moveBlock'
import { mountOutlineTree } from '../editor/outlineTree'
import { mountPage } from '../editor/page'
import type { Prefs } from '../editor/prefs'
import { mountShell } from '../editor/shell'
import { CSS } from '../editor/styles'
import { mountTableEditing } from '../editor/tableEdit'
import { partWith } from '../editor/partialEdit'
import { placeIn, selectedText } from '../editor/selectedText'
import { mountTyping } from '../editor/typing'
import { renderBlocks } from '../src/render'
import { createBlockPlacer } from '../editor/placeBlocks'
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

/** No list is being edited. */
const NO_ITEMS = { beside: () => null, step: () => undefined, lift: () => null }

/** A block refused everywhere is given up on quickly; one that fits still moves. */
function steps() {
  const { scroll, docEl, placer, close } = page()
  let text = Array.from({ length: 50 }, (_, i) => `Paragraph ${i}`).join('\n\n') + '\n\n```js\nnever closed\n'
  let drops = 0
  let refused = 0
  const draw = () => placer.place(renderBlocks(text).blocks)
  draw()
  const moving = mountBlockMoving({
    scroll, docEl, active: () => null, items: NO_ITEMS, add: document.createElement('button'), topIsFixed: () => false,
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
    scroll, docEl, active: () => active, items: NO_ITEMS, add: document.createElement('button'), topIsFixed: () => false,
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

/** Equations are numbered through the whole page, and again when one comes or goes. */
function equations() {
  const { scroll, docEl, close } = page()
  const view = mountPage({
    mdx: false, scroll, docEl, info: document.createElement('span'), showOutline() {}, refreshFolds() {}, refreshFind() {},
    images: createImageLoader({ request: async () => null, text: () => '' })
  })
  const text = (names: number[]) => names.map((i) => `Text ${i}\n\n$$\n\\begin{equation}\na_{${i}}\n\\end{equation}\n$$\n`).join('\n')
  const names = Array.from({ length: 50 }, (_, i) => i)
  for (const shown of [names, names.slice(3), [7, 9, ...names]]) {
    view.draw(text(shown))
    for (const mark of ['.eqn-num', '.mml-eqn-num']) {
      equal(Array.from(docEl.querySelectorAll(mark), (el) => el.getAttribute('data-n')), shown.map((_, i) => `${i + 1}`), `${shown.length} equations, ${mark}`)
    }
  }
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
    rendered() {}, editMarkdown() {}, left() {}, undoPage() {}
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

/** The slider goes from 0.5× to 2×, saves the size once, and keeps the line being read in place. */
async function textSize() {
  const style = document.head.appendChild(document.createElement('style'))
  style.textContent = CSS
  const saved: unknown[] = []
  Object.assign(window, { orca: { on: () => {}, settings: { set: async (...args: unknown[]) => { saved.push(args) }, onDidChange: () => {} } } })
  const shell = mountShell()
  const { scroll, docEl, sizeBtn } = shell
  const prefs: Prefs = { outline: false, vivid: true, wide: true, focus: false, mode: 'dark', textFont: '', codeFont: '', fontSize: 16, textScale: 100, remoteImages: true }
  createBlockPlacer(docEl).place(renderBlocks(Array.from({ length: 60 }, (_, i) => `Paragraph ${i} ${'with some words '.repeat(20)}`).join('\n\n')).blocks)
  mountAppearance({ prefs, orcaFont: '', shell, focusMode: mountFocusMode(shell), outlineShown: () => {}, remoteImagesChanged: () => {} })
  const reading = blocksOf(docEl)[30]
  const top = () => reading.getBoundingClientRect().top - scroll.getBoundingClientRect().top
  scroll.scrollTop += top() + 10
  await pause(50)
  sizeBtn.click()
  const slider = document.querySelector<HTMLInputElement>('#text-size input')!
  const drag = async (to: number) => {
    slider.value = String(to)
    slider.dispatchEvent(new Event('input'))
    await pause(40)
    return [prefs.textScale, getComputedStyle(docEl).fontSize, document.querySelector('#text-size output')!.textContent]
  }
  equal([slider.value, document.activeElement === slider], ['0', true], 'opened at 1×')
  equal(await drag(10), [200, '32px', '2×'], 'the right end')
  equal(await drag(5), [150, '24px', '1.5×'], 'halfway to it')
  slider.value = '-4'
  slider.dispatchEvent(new Event('input'))
  shell.widthBtn.click() // draws the toolbar again, before the next frame
  await pause(40)
  equal([prefs.textScale, slider.value], [80, '-4'], 'moved just before the toolbar was drawn again')
  equal(await drag(-10), [50, '8px', '0.5×'], 'the left end')
  await pause(400)
  equal(saved, [['contentWidth', 'narrow'], ['textScale', 50]], 'the size is saved once')
  equal(top() <= 0 && top() > -30, true, `the block being read is still at the top (${top()})`)
  document.querySelector<HTMLElement>('#text-size button:nth-of-type(2)')!.click()
  equal([prefs.textScale, slider.value], [100, '0'], 'back to 1×')
  slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  equal([document.querySelector('#text-size'), document.activeElement === sizeBtn], [null, true], 'closed with Esc')
  await pause(400)
  shell.bar.parentElement!.remove()
  document.documentElement.removeAttribute('style')
  document.documentElement.className = ''
  style.remove()
}

/** The line of code or list item that typing goes on in. */
function partsWith() {
  const at = (raw: string, mark: string) => {
    const { docEl, placer, close } = page()
    placer.place(renderBlocks(raw).blocks)
    const hit = partWith(blocksOf(docEl)[0], raw, raw.indexOf(mark) + mark.length)
    close()
    return hit && [hit.kind, raw.slice(hit.from, hit.from + (hit.kind === 'list' ? hit.length : hit.cursor))]
  }
  equal(at('```js\none\ntwo\n```', 'one'), ['code', 'one'], 'a line of code')
  equal(at('```js\none\ntwo\n```', '```js'), undefined, 'the fence')
  equal(at('- one\n- two\n  - sub', 'one'), ['list', '- one'], 'an item')
  equal(at('- one\n- two\n  - sub', 'two'), ['list', '- two\n  - sub'], 'an item with a list in it')
  equal(at('- one\n- two\n  - sub', 'sub'), ['list', '  - sub'], 'an item of that list')
  equal(at('- one', 'one'), undefined, 'a list of one item')
  equal(at('Text', 'Text'), undefined, 'a paragraph')
}

/** What of the file a selection on the page stands for, and when it is refused. */
function selections() {
  const text = '# Title\n\nSome **bold** text\n\n- one\n- two\n\n```js\nlet a\nlet b\n```\n\n| h |\n| - |\n| c |\n\nEnd here\n'
  const { docEl, placer, close } = page()
  placer.place(renderBlocks(text).blocks)
  const place = (word: string): [Text, number] => {
    const walker = document.createTreeWalker(docEl, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) if (n.data.includes(word)) return [n, n.data.indexOf(word)]
    throw new Error(`no ${word}`)
  }
  /** From the start of the word `a` to the end of the word `b`. */
  const range = (a: string, b: string) => {
    const r = document.createRange()
    r.setStart(...place(a))
    const [node, at] = place(b)
    r.setEnd(node, at + b.length)
    return r
  }
  const taken = (a: string, b: string, erase = true) => {
    const found = selectedText(docEl, range(a, b), text, erase)
    if (!found || typeof found === 'string') return found
    if ('cell' in found) return ['cell', found.drawn]
    // What is there now, with | for the cursor.
    const { change } = found
    return change.blocks ? ['whole', found.taken] : `${change.text.slice(0, change.at)}|${change.text.slice(change.at)}`
  }
  equal(taken('Some', 'Some'), '| **bold** text', 'a word')
  equal(taken('bold', 'bold'), 'Some | text', 'a bold word, erased')
  equal(taken('bold', 'bold', false), 'Some **|** text', 'a bold word, typed over')
  equal(taken('Title', 'Title'), ['whole', '# Title'], 'a heading, erased')
  equal(taken('Title', 'Title', false), '# |', 'a heading, typed over')
  equal(taken('Some', 'text', false), ['whole', 'Some **bold** text'], 'a paragraph, typed over')
  equal(taken('ld', 'one'), 'Some **bo**|\n- two', 'over two blocks')
  equal(taken('Some', 'two'), ['whole', 'Some **bold** text\n\n- one\n- two'], 'two whole blocks')
  equal(taken('two', 'End'), '- one| here', 'an item with its mark, code and a table')
  equal(taken(' a', ' a'), '```js\nlet|\nlet b\n```', 'in a line of code')
  equal(taken('c', 'c'), ['cell', 'c'], 'in a cell')
  equal([taken('one', ' a'), taken('c', 'End')].map((x) => typeof x), ['string', 'string'], 'part of code or a table with other text')
  blocksOf(docEl)[2].classList.add('fold-hidden')
  equal(typeof taken('Some', 'End'), 'string', 'folded text')
  close()
  const cut = (raw: string, before: string, drawn: string) => {
    const at = placeIn(raw, before, drawn)
    return at && raw.slice(at.from, at.to)
  }
  equal([cut('a b c', 'a ', 'b '), cut('a b c', 'a', ' b'), cut('a b c', 'a', ' '), cut('**a** b', 'a', ' ')], ['b ', ' b', ' ', null], 'spaces')
}

/** Which block typing opens, and which keys leave the page alone. */
function typing() {
  const { scroll, docEl, placer, close } = page()
  placer.place(renderBlocks('```js\ncode\n```\n\nOne\n\nTwo [link](#x)\n').blocks)
  const [code, one, two] = blocksOf(docEl)
  let last: HTMLElement | undefined
  let busy = false
  let opened: (HTMLElement | string)[] = []
  mountTyping({
    scroll, docEl, busy: () => busy, last: () => last, isText: (blk) => blk !== code,
    open: (blk) => { opened.push(blk) },
    takeOut: (erase) => { opened.push(erase ? 'erase' : 'selection'); return 'Markdown' },
    paste: (text, blk) => { opened.push(blk ?? 'selection', text) }, nowhere: () => { opened.push('nowhere') }
  })
  const focusOn = (on: Element): void => {
    ;(document.activeElement as HTMLElement | null)?.blur()
    if (on !== document.body) (on as HTMLElement).focus()
  }
  const press = (on: Element, key: string, init: KeyboardEventInit = {}) => {
    opened = []
    focusOn(on)
    on.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))
    return opened.map((x) => (typeof x === 'string' ? x : ['code', 'one', 'two'][[code, one, two].indexOf(x)]))
  }
  equal(press(document.body, 'a'), ['one'], 'nothing in focus: the first text')
  equal([press(document.body, 'Delete'), press(two, 'Backspace')], [[], ['two']], 'erasing needs a block in focus')
  last = two
  equal(press(document.body, 'a'), ['two'], 'nothing in focus: the block left last')
  equal(press(code, 'a'), ['code'], 'the block in focus')
  equal([press(document.body, ' '), press(one, ' ')], [[], ['one']], 'Space')
  equal([press(one, 'Enter'), press(one, 'a', { ctrlKey: true }), press(one, 'a', { altKey: true })], [[], [], []], 'other keys')
  equal(press(two.querySelector('a')!, 'a'), [], 'on a link')
  busy = true
  equal(press(one, 'a'), [], 'while something is open')
  busy = false
  getSelection()!.selectAllChildren(one)
  equal([press(one, 'a'), press(one, ' '), press(one, 'Delete')], [['selection'], [], ['erase']], 'over selected text')
  const clip = (on: Element, name: 'cut' | 'paste') => {
    opened = []
    focusOn(on)
    const data = new DataTransfer()
    if (name === 'paste') data.setData('text/plain', 'words')
    // As the browser sends it: to the text the selection is in.
    ;(on.firstElementChild ?? on).dispatchEvent(new ClipboardEvent(name, { bubbles: true, cancelable: true, clipboardData: data }))
    return [...opened.map((x) => (typeof x === 'string' ? x : 'blk')), data.getData('text/plain')]
  }
  equal([clip(one, 'cut'), clip(one, 'paste')], [['erase', 'Markdown'], ['selection', 'words', 'words']], 'cut and paste over selected text')
  getSelection()!.removeAllRanges()
  equal([clip(one, 'cut'), clip(one, 'paste')], [[''], ['blk', 'words', 'words']], 'with nothing selected')
  last = undefined
  equal(clip(document.body, 'paste'), ['nowhere', 'words'], 'where no cursor has been')
  close()
}

/** Text is in the font named in Settings, else in Orca's, also when that changes, else in the system's. */
function textFonts() {
  const { style } = document.documentElement
  const on: Record<string, () => void> = {}
  Object.assign(window, { orca: { on: (name: string, run: () => void) => { on[name] = run }, settings: { onDidChange: () => {} } } })
  const prefs: Prefs = { outline: false, vivid: true, wide: true, focus: false, mode: 'dark', textFont: '', codeFont: '', fontSize: 16, textScale: 100, remoteImages: true }
  const first = () => style.getPropertyValue('--md-text-font').split(', ').slice(0, 2)
  const mount = () => {
    const shell = mountShell()
    mountAppearance({ prefs, orcaFont: '', shell, focusMode: mountFocusMode(shell), outlineShown: () => {}, remoteImagesChanged: () => {} })
    return () => shell.bar.parentElement!.remove()
  }
  mount()()
  equal(first(), ['ui-sans-serif', 'system-ui'], 'an Orca that does not tell')
  style.setProperty('--orca-font-sans', '"Maple Mono", "Geist", sans-serif')
  const close = mount()
  equal(first(), ['"Maple Mono"', 'ui-sans-serif'], "Orca's font, then the system's")
  style.setProperty('--orca-font-sans', '"Inter", "Geist", sans-serif')
  on.theme()
  equal(first(), ['"Inter"', 'ui-sans-serif'], 'Orca has another font now')
  prefs.textFont = 'Mine'
  on.theme()
  equal(first(), ['"Mine"', '"Inter"'], 'the font named in Settings')
  close()
  document.documentElement.removeAttribute('style')
  document.documentElement.className = ''
}

/** Select all takes the text of the file, not the toolbar, the outline or the heads of code blocks. */
function selectAll() {
  const style = document.head.appendChild(document.createElement('style'))
  style.textContent = CSS
  const { bar, info, docEl, outline } = mountShell()
  info.textContent = '3 words'
  outline.hidden = false
  outline.textContent = 'Sections'
  createBlockPlacer(docEl).place(renderBlocks('One\n\n```js\ncode\n```\n\nTwo\n').blocks)
  getSelection()!.selectAllChildren(document.body)
  equal(getSelection()!.toString().match(/\S+/g), ['One', 'code', 'Two'], 'what is selected')
  getSelection()!.removeAllRanges()
  bar.parentElement!.remove()
  style.remove()
}

void runAll({
  'unbalanced HTML': unbalancedHtml, 'early folds': earlyFolds, 'fold all': foldAllReads, steps, 'the grip after a move': gripAfterMove, 'held block': heldBlock,
  'find after a draw': findAfterDraw, equations, 'menu keys': menuKeys, 'table cells': tableCells, 'text size': textSize, 'text fonts': textFonts, 'select all': selectAll, 'parts typing goes on in': partsWith, selections, typing
})
