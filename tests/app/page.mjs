// The editor on a page of its own, with a stand-in for Orca, and what the tests do there.
import { wait } from './chrome.mjs'

/** Runs in the page, before the editor: `window.orca` for a file that holds `text`. */
function standIn({ text, readOnly }) {
  const replaced = []
  const kept = {}
  const nothing = { dispose() {} }
  let value = text
  window.fileText = () => value
  /** Another tool writes the file. */
  window.writeOutside = (next) => {
    value = next
    replaced.forEach((run) => run(next))
  }
  window.orca = {
    locale: 'en',
    document: {
      session: async () => ({
        get value() { return value },
        readOnly,
        change(next) { value = next },
        onReplace(run) { replaced.push(run) }
      })
    },
    settings: { get: async () => ({}), set: async () => {}, onDidChange: () => nothing },
    storage: { get: async (key) => kept[key], set: async (key, item) => { kept[key] = item } },
    host: { has: () => false, call: async () => null },
    plugin: { request: async () => ({ files: [], root: null }), on: () => nothing },
    shell: { openExternal: async () => {} },
    on: () => nothing
  }
}

export const pageFor = (text, readOnly) => {
  const file = JSON.stringify({ text, readOnly }).replace(/</g, '\\u003c')
  // Without Orca's colors nothing that has a color would be drawn, not even a border.
  return `<!doctype html><meta charset="utf-8"><style>:root { --orca-background: #fff; --orca-foreground: #222 }</style><body><script>(${standIn})(${file})</script><script type="module">import '/main.js'; window.isReady = true</script>`
}

const OPEN_MS = 5000
const POLL_MS = 10
/** Runs in the page: whether it is drawn, and the block editor, which is loaded after that, has put its styles in. */
const isLoaded = (readOnly) => `window.isReady === true && (${readOnly} || document.head.textContent.includes('.ͼ'))` // how CodeMirror names its styles

/** Runs in the page: the drawn text, node by node, without what is not the file's. */
const TEXT_NODES = `const walker = document.createTreeWalker(document.querySelector('#doc'), NodeFilter.SHOW_TEXT), nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode)`
const PLACE_OF = `const placeOf = (word, nth = 0) => { for (const node of nodes) { const at = node.data.indexOf(word); if (at >= 0 && nth-- === 0) return [node, at] } throw new Error('no text: ' + word) }`

/** What a test can do; `open` says which file is there. */
export function createActions(chrome, address) {
  const { evaluate, press } = chrome
  const inPage = (code) => evaluate(`(() => { ${TEXT_NODES}; ${PLACE_OF}; ${code} })()`)
  /** The box of the drawn text `word`, its `nth` time. */
  const boxOf = (word, nth = 0) => inPage(`const [node, at] = placeOf(${JSON.stringify(word)}, ${nth}); const r = document.createRange(); r.setStart(node, at); r.setEnd(node, at + ${word.length}); const b = r.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]`)
  const type = async (text) => {
    for (const char of text) await press(char)
  }
  const click = async (word, nth = 0) => {
    const [, top, right, bottom] = await boxOf(word, nth)
    await chrome.clickAt(right - 1, (top + bottom) / 2)
  }
  const opened = () => evaluate(`document.querySelector('.editing, .cell-editing')?.textContent ?? null`)
  const file = () => evaluate('fileText()')
  return {
    ...chrome,
    wait,
    boxOf,
    type,
    click,
    file,
    /** The text of what is open for editing, or null. */
    opened,
    async open(text, { readOnly = false } = {}) {
      address.page = pageFor(text, readOnly)
      await chrome.open(address.url())
      const end = Date.now() + OPEN_MS
      while (!(await evaluate(isLoaded(readOnly)).catch(() => false))) {
        if (Date.now() > end || chrome.errors.length > 0) throw new Error(`The page did not load: ${chrome.errors[0] ?? 'too slow'}`)
        await wait(POLL_MS)
      }
    },
    /** Clicks the end or the start of `word`, then goes to that end of its line. */
    async clickEnd(word, nth = 0) {
      await click(word, nth)
      await press('End')
    },
    async clickHome(word, nth = 0) {
      await click(word, nth)
      await press('Home')
    },
    /** Clicks the `nth` item of a list, right of its marker. */
    async clickItem(nth) {
      const [x, y] = await evaluate(`(() => { const b = document.querySelectorAll('#doc li')[${nth}].getBoundingClientRect(); return [b.x + 20, b.y + b.height / 2] })()`)
      await chrome.clickAt(x, y)
    },
    /** Clicks beside the page: leaves what is open. */
    async clickAway() {
      await chrome.clickAt(1090, 760)
      if ((await opened()) !== null) throw new Error('something is still open')
    },
    /** Clicks the space under the last block. */
    clickBelow: () => chrome.clickAt(500, 780),
    clickIn: async (selector) => {
      const [x, y] = await evaluate(`(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [b.x + 30, b.y + b.height / 2] })()`)
      await chrome.clickAt(x, y)
    },
    /** Clicks the `nth` task box. */
    async clickBox(nth) {
      const [x, y] = await evaluate(`(() => { const b = document.querySelectorAll('button.task')[${nth}].getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] })()`)
      await chrome.clickAt(x, y)
    },
    focusBlock: (nth) => evaluate(`[...document.querySelectorAll('.blk')].at(${nth}).focus()`),
    drag: async (word, nth = 0) => chrome.dragOver(await boxOf(word, nth)),
    /** Takes the grip and holds it at the height of `word`, `aside` pixels to the right; `down` is 1 for the lower
     *  half of its line and -1 for the upper one. */
    async holdGrip(word, down = 1, aside = 0) {
      await wait(40) // it is placed in the next frame
      const [x, y] = await evaluate(`(() => { const b = document.querySelector('#grip').getBoundingClientRect(); return [b.x + 6, b.y + 12] })()`)
      const held = await chrome.hold(x, y)
      await held.moveTo(x, y + 5) // the editor closes now, which moves the lines under it a little
      const [, top, , bottom] = await boxOf(word)
      await held.moveTo(x + aside, (top + bottom) / 2 + down * 7)
      return held
    },
    async dragGrip(word, down, aside) {
      await (await this.holdGrip(word, down, aside)).release()
      await wait(20)
    },
    /** Clicks the +, with Alt when `above`. */
    async clickAdd(above = false) {
      await wait(40)
      await evaluate(`document.querySelector('#add-block').dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: ${above} }))`)
      await wait(20)
    },
    /** Selects from `start` letters into `first` to `end` letters into `last`, as a drag does. */
    select: (first, start, last, end) => inPage(`const [a, i] = placeOf(${JSON.stringify(first)}), [b, j] = placeOf(${JSON.stringify(last)}); a.parentElement.closest('.blk').focus(); getSelection().setBaseAndExtent(a, i + ${start}, b, j + ${end})`),
    /** Selects all that is in the element `selector`. */
    selectIn: (selector) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.closest('.blk').focus(); getSelection().selectAllChildren(el) })()`),
    cut: () => press('x', 'ctrl'),
    async paste(text) {
      if (text !== undefined) await evaluate(`navigator.clipboard.writeText(${JSON.stringify(text)})`)
      await press('v', 'ctrl')
      await wait(20)
    },
    copy: (text) => evaluate(`navigator.clipboard.writeText(${JSON.stringify(text)})`),
    async expectClipboard(want) {
      const got = await evaluate('navigator.clipboard.readText()')
      if (got !== want) throw new Error(`the clipboard holds ${JSON.stringify(got)}`)
    },
    async expectMessage(want) {
      const got = await evaluate(`document.querySelector('#bar span').textContent`)
      if (!got.startsWith(want)) throw new Error(`the message is ${JSON.stringify(got)}`)
    },
    writeOutside: (change) => evaluate(`writeOutside((${change})(fileText()))`)
  }
}
