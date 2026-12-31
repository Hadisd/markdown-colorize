// Focus mode: all blocks are dim but the one you are reading. That is the one you went to last (a click, the arrow
// keys, a jump from the outline or a search), and once the page scrolls the one at reading height. A block the mouse
// is moved to is less dim.
import { blockAt, blocksInView, firstShownBlockBelow, shownBeside, spanOf } from './blocks'

/** How far down the window one reads, as a part of its height. The page has room under it for the rest (styles.ts). */
const READING_LINE = 0.35
/** The line starts at the top of the page, and is there after a scroll this many times as long. */
const SLOWLY = 2.5
/** A jump scrolls the page itself: only a scroll that comes later than this after it, or after the last one, is the reader's. */
const SETTLED_MS = 150

export type FocusMode = ReturnType<typeof mountFocusMode>

/** How far below the top of the window the reading line is: at the top at first, or the first blocks would never be on
 *  it. The page is scrolled by `top`, of `most`. */
export function readingLine(top: number, height: number, most: number): number {
  const line = height * READING_LINE
  return most > 0 ? line * Math.min(1, top / Math.min(line * SLOWLY, most)) : 0
}

const isHeading = (blk: Element): boolean => /^H[1-6]$/.test(blk.firstElementChild?.tagName ?? '')
/** A heading says little on its own: what is under it is read with it. */
const withText = (blk: HTMLElement): HTMLElement[] => {
  const blocks = [blk]
  for (let next: HTMLElement | null = blk; next && isHeading(next); ) {
    next = shownBeside(next, 'down')
    if (next) blocks.push(next)
  }
  return blocks
}

export function mountFocusMode({ main, scroll, docEl }: { main: HTMLElement; scroll: HTMLElement; docEl: HTMLElement }) {
  let isOn = false
  let lit: HTMLElement[] = []
  /** The block the reader went to, until the page is scrolled on. */
  let picked: HTMLElement | null = null
  let settledAt = 0
  let frame = 0

  const show = (blk: HTMLElement | undefined): void => {
    const next = blk ? withText(blk) : []
    for (const was of lit) if (!next.includes(was)) was.classList.remove('lit')
    for (const now of next) now.classList.add('lit', 'fading')
    lit = next
  }
  const isSeen = (blk: HTMLElement): boolean => {
    const { top, bottom } = blk.getBoundingClientRect()
    const view = scroll.getBoundingClientRect()
    return bottom > view.top && top < view.bottom
  }
  /** The block with the text being typed in, while it can be seen. */
  const typedIn = (): HTMLElement | null => {
    const blk = document.activeElement?.closest('.cm-editor, [contenteditable="true"]')?.closest<HTMLElement>('#doc .blk')
    return blk && isSeen(blk) ? blk : null
  }
  const atReadingLine = (): HTMLElement | undefined => {
    const { scrollTop, clientHeight, scrollHeight } = scroll
    return firstShownBlockBelow(docEl, scroll.getBoundingClientRect().top + readingLine(scrollTop, clientHeight, scrollHeight - clientHeight))
  }
  const isThere = (blk: HTMLElement | null | undefined): blk is HTMLElement => blk?.isConnected === true && !blk.classList.contains('fold-hidden')
  const update = (): void => {
    if (!isOn) return
    const [first] = lit
    if (first?.isConnected === false && (picked === null || picked === first)) picked = blockAt(docEl, spanOf(first).from) ?? null // drawn again
    if (!isThere(picked)) picked = null
    show(typedIn() ?? picked ?? atReadingLine())
  }
  const pick = (blk: HTMLElement | null | undefined): void => {
    if (!blk) return
    picked = blk
    settledAt = performance.now() + SETTLED_MS
    update()
  }

  // Not :hover: a mouse at rest over a page that scrolls would lead through it too.
  let pointed: HTMLElement | null = null
  let mouse = ''
  const point = (blk: HTMLElement | null): void => {
    if (blk === pointed) return
    pointed?.classList.remove('pointed')
    blk?.classList.add('pointed', 'fading')
    pointed = blk
  }
  docEl.addEventListener('pointermove', ({ target, clientX, clientY }) => {
    const at = `${clientX} ${clientY}`
    if (!isOn || at === mouse) return // the browser sends one after a scroll, too
    mouse = at
    point((target as Element).closest<HTMLElement>('.blk'))
  }, { passive: true })
  docEl.addEventListener('pointerleave', () => point(null))

  scroll.addEventListener('scroll', () => {
    if (!isOn) return
    point(null)
    const now = performance.now()
    if (now > settledAt) picked = null
    else settledAt = now + SETTLED_MS
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(update)
  }, { passive: true })
  for (const name of ['wheel', 'touchmove']) {
    scroll.addEventListener(name, () => { settledAt = 0 }, { capture: true, passive: true })
  }
  docEl.addEventListener('focusin', (event) => pick((event.target as Element).closest<HTMLElement>('.blk')))
  // Runs before the page is painted.
  const redrawn = new MutationObserver(() => {
    if (lit.length === 0 || lit.some((blk) => !blk.isConnected)) update()
  })

  return {
    set(on: boolean): void {
      if (on === isOn) return
      isOn = on
      for (const blk of blocksInView(docEl, scroll.getBoundingClientRect())) blk.classList.add('fading')
      main.classList.toggle('focusing', on)
      if (!on) {
        redrawn.disconnect()
        point(null)
        show(undefined)
        return
      }
      if (picked && isThere(picked) && !isSeen(picked)) picked = null // the page was scrolled on since
      redrawn.observe(docEl, { childList: true, subtree: true })
      update()
    },
    /** The reader is taken to `node`. */
    goTo: (node: Node): void => pick((node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.blk')),
    /** Folds changed: what is lit may be hidden now. */
    update
  }
}
