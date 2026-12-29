// Draws the file: its blocks, and what is worked out from the whole of it (the outline, the word
// count and the link definitions).
import { ANCHOR_PREFIX, renderBlocks, type Block, type BlockRender, type RenderOptions } from './vendor/render.js'
import { blocksOf, setSpan } from './blocks'
import { renderDiagrams } from './diagrams'
import { el } from './dom'
import { showImages } from './images'
import { createBlockPlacer } from './placeBlocks'

const EMPTY = '<div class="part"><div class="blk blk-empty" tabindex="0"><p class="empty">This file is empty. Click to start writing.</p></div></div>'
const NOTHING: BlockRender = { blocks: [], toc: [], words: 0, definitions: '' }
const MESSAGE_MS = 4000
const WORDS_PER_MINUTE = 220

export function mountPage(o: {
  mdx: boolean
  scroll: HTMLElement
  docEl: HTMLElement
  /** Where the word count and short messages are shown. */
  info: HTMLElement
  images: Parameters<typeof showImages>[1]
  showOutline: (toc: BlockRender['toc']) => void
  /** Blocks came or went: folds them again. */
  refreshFolds: () => void
  refreshFind: () => void
}) {
  const { mdx, scroll, docEl, info, images } = o
  // The file's link reference definitions ([id]: url), for a block drawn again on its own.
  let definitions = ''
  // Blocks already on the page are kept by a redraw when their HTML is the same (see placeBlocks).
  const placer = createBlockPlacer(docEl)

  /** The text that the outline, the word count and the definitions are of. */
  let metaText: string | null = null
  let shownToc = ''
  const showOutline = (toc: BlockRender['toc']): void => {
    // Most edits leave the headings as they were: keep the links (a long outline has many).
    const key = toc.map((h) => `${h.depth}\u0001${h.id}\u0001${h.text}`).join('\u0002')
    if (key === shownToc) {
      return
    }
    shownToc = key
    o.showOutline(toc)
  }
  let shownWords = 0
  const showWords = (words: number): void => {
    if (shownWords === words) return
    shownWords = words
    info.textContent = words === 0 ? '' : `${words.toLocaleString()} words · ${Math.max(1, Math.round(words / WORDS_PER_MINUTE))} min read`
  }
  let sayTimer: ReturnType<typeof setTimeout> | undefined
  /** A short message in place of the word count. */
  const say = (message: string): void => {
    clearTimeout(sayTimer)
    info.textContent = message
    sayTimer = setTimeout(() => {
      const words = shownWords
      shownWords = -1
      showWords(words)
    }, MESSAGE_MS)
  }

  /** Tab reaches the page through one block. */
  const ensureTabStop = (): void => {
    if (!docEl.querySelector('.blk[tabindex="0"]')) {
      docEl.querySelector<HTMLElement>('.blk:not(.fold-hidden)')?.setAttribute('tabindex', '0')
    }
  }
  const showEmpty = (): void => {
    docEl.innerHTML = EMPTY
    setSpan(blocksOf(docEl)[0], 0, 0)
  }
  // KaTeX's stylesheet (361 KB with inlined fonts) is loaded dynamically only when a file has math,
  // cutting startup JS parse time on ordinary Markdown files.
  let mathStyleLoading: Promise<void> | null = null
  const ensureMathStyle = (): void => {
    if (mathStyleLoading) return
    mathStyleLoading = import('./vendor/katex-css.js')
      .then(({ default: css }) => {
        document.head.prepend(el('style', {}, css))
      })
      .catch(() => {
        mathStyleLoading = null
      })
  }
  /** KaTeX numbers equations with CSS counters, which would start again in each part of the page (styles.ts). */
  const numberEquations = (): void => {
    if (!mathStyleLoading) return // no formulas
    const count: Record<string, number> = {} // one for what is seen, one for screen readers
    for (const mark of docEl.querySelectorAll('.eqn-num, .mml-eqn-num')) {
      const n = `${(count[mark.className] = (count[mark.className] ?? 0) + 1)}`
      if (mark.getAttribute('data-n') !== n) mark.setAttribute('data-n', n)
    }
  }
  const render = (text: string, options: RenderOptions = {}): BlockRender => {
    const drawn = renderBlocks(text, { mdx, ...options })
    if (!mathStyleLoading && !options.metaOnly && drawn.blocks.some((b) => b.html.includes('class="katex'))) {
      ensureMathStyle()
    }
    return drawn
  }
  /** Fills in what was drawn with its place kept: pictures, diagrams, the numbers of equations. */
  const fillIn = (recheck = false): void => {
    void renderDiagrams(docEl)
    showImages(docEl, images, recheck)
    numberEquations()
    o.refreshFind()
  }

  return {
    say,
    showWords,
    preloadMathCss: ensureMathStyle,
    /** The whole file, for `draw`. */
    renderPage: (text: string): BlockRender => render(text),
    /** Code that changes a block's content in place says so first, so it is drawn again and not reused. */
    changedInPlace: placer.changedInPlace,
    /** Creates a block element tracked by the placer so subsequent redraws can reuse it. */
    makeBlock: placer.makeBlock,
    /** Re-registers an unchanged restored block so subsequent redraws can still reuse it. */
    trackBlock: placer.trackBlock,
    /** The HTML a block was drawn from, if tracked. */
    htmlOf: placer.htmlOf,

    /** Draws a piece of the file on its own, with the file's link definitions. */
    renderPart: (text: string): Block[] => render(text, { definitions }).blocks,

    /** Shows the whole page; `rendered` is `text` already rendered, if it is, and `held` the block
     *  being typed in, which stays as it is. */
    draw(text: string, rendered?: BlockRender, held?: { at: number; el: HTMLElement }): void {
      const keep = scroll.scrollTop
      let page = NOTHING
      if (text.trim() === '') {
        showEmpty()
      } else {
        try {
          page = rendered ?? render(text)
        } catch {
          // Extremely nested input can overflow the parser; show a note instead of a blank page.
        }
        if (page === NOTHING) docEl.replaceChildren(el('p', { class: 'empty' }, 'This file is too complex to draw here. Open the Source view.'))
        else placer.place(page.blocks, held) // raw HTML in it is already cleaned
      }
      o.refreshFolds() // before the scroll position is put back: folded sections take no room
      definitions = page.definitions
      showOutline(page.toc)
      showWords(page.words)
      metaText = rendered ? null : text // `rendered` may be put together from two texts
      ensureTabStop()
      if (scroll.scrollTop !== keep) scroll.scrollTop = keep // setting it stops a glide
      fillIn(true) // kept blocks' images are checked again too
    },

    /** Some blocks were drawn again: fills in what they hold. With `inCell`, only a table cell was. */
    partsDrawn(inCell = false): void {
      if (!inCell) {
        if (!docEl.querySelector('.blk')) showEmpty()
        o.refreshFolds()
      }
      fillIn()
      if (!inCell) ensureTabStop()
    },

    /** The outline, word count, link definitions and source ranges from the whole file. */
    refreshMeta(text: string): (BlockRender & { definitionsChanged: boolean }) | null {
      try {
        const page = renderBlocks(text, { mdx, metaOnly: true })
        showOutline(page.toc)
        showWords(page.words)
        const definitionsChanged = page.definitions !== definitions
        definitions = page.definitions
        metaText = text
        return { ...page, definitionsChanged }
      } catch {
        return null
      }
    },

    /** Brings the outline, the word count and the link definitions up to `text`; true when definitions changed. */
    catchUp(text: string): boolean {
      return text !== metaText && (this.refreshMeta(text)?.definitionsChanged ?? false)
    },

    /** Whether the headings on the page have the ids the whole file gives them. */
    headingIdsMatch(toc: BlockRender['toc']): boolean {
      const shown = docEl.querySelectorAll(':is(h1, h2, h3, h4, h5, h6) > a.anchor')
      return shown.length === toc.length && toc.every((h, i) => shown[i].parentElement?.id === ANCHOR_PREFIX + h.id)
    }
  }
}
