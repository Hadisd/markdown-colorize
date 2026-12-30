// The browser leaves out the parts of the page that are far out of sight (`.part` in styles.ts), with all they hold:
// that is what keeps a long page fast, and a long outline. It keeps their places by the heights they had. This does the rest:
// - A part in view is always laid out, in the same frame. Left to the browser, one that comes into view at once, by a
//   jump or a fold, is blank for some frames.
// - A new text size or width lays out what is in view only, however long the page is.
// - The height of a part never laid out is a guess, and after a change it is an old one. Such parts are laid out once,
//   a few at a time while the reader does nothing, so that the scrollbar is right.
import { countBefore, firstShownBlockBelow, previousBlock } from './blocks'

/** How long a step may take, and how long the reader must have done nothing before one. */
const STEP_MS = 8
const QUIET_MS = 250
/** A scroll this soon after a step comes from the step. */
const STEP_SCROLL_MS = 100
/** About how tall a block is. */
const BLOCK_PX = 60

const partsOf = (docEl: HTMLElement): HTMLCollectionOf<HTMLElement> => docEl.children as HTMLCollectionOf<HTMLElement>
const afterTwoFrames = (run: () => void): void => {
  requestAnimationFrame(() => requestAnimationFrame(run))
}

/** The parts that can be seen, or will be once the page has scrolled by `by`. */
const partsInView = (docEl: HTMLElement, by = 0): HTMLElement[] => {
  const parts = partsOf(docEl)
  const view = docEl.parentElement!.getBoundingClientRect()
  const seen: HTMLElement[] = []
  for (let i = countBefore(parts, (p) => p.getBoundingClientRect().bottom > view.top + by); parts[i]?.getBoundingClientRect().top < view.bottom + by; i++) seen.push(parts[i])
  return seen
}

const isShown = (part: HTMLElement): boolean => part.style.contentVisibility === 'visible'
/** Parts that `show` had drawn: the browser knows their heights now. */
const drawn = new Set<HTMLElement>()
/** Leaves the drawn parts that cannot be seen to the browser. */
const giveBack = (docEl: HTMLElement): void => {
  const seen = partsInView(docEl)
  for (const part of drawn) {
    if (seen.includes(part) || (part.isConnected && part.parentElement !== docEl)) continue
    drawn.delete(part)
    if (isShown(part)) part.style.contentVisibility = ''
  }
}
/** Lays out `parts` until they are out of view. */
const show = (docEl: HTMLElement, parts: HTMLElement[]): void => {
  for (const part of parts) {
    part.style.contentVisibility = 'visible'
    part.style.containIntrinsicHeight = ''
  }
  afterTwoFrames(() => {
    for (const part of parts) drawn.add(part)
    giveBack(docEl)
  })
}

/** Lays out what is in view; true when some of it may not have been. */
export const fillView = (docEl: HTMLElement): boolean => {
  const scroll = docEl.parentElement!
  const still = partsInView(docEl).find(isShown)
  const top = still?.getBoundingClientRect().top ?? 0
  for (let filled = false; ; filled = true) {
    // A part can be shorter than its place was, which lets the next one into view. When one above moves what was
    // there already, the browser scrolls by as much, if it can, before the page is drawn.
    const moved = still && scroll.scrollTop > 0 ? still.getBoundingClientRect().top - top : 0
    const by = Math.max(-scroll.scrollTop, Math.min(moved, scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop))
    const more = partsInView(docEl, by).filter((part) => !isShown(part))
    if (more.length === 0) return filled
    show(docEl, more)
  }
}

/** Scrolls to `target` with `scrollThere`, and again while something there had yet to be laid out: its height was a guess. */
export const jump = (target: Element, scrollThere: () => void): void => {
  const part = target.closest<HTMLElement>('.part')
  const docEl = part?.parentElement
  if (!part || !docEl) return scrollThere()
  if (!isShown(part)) show(docEl, [part]) // it can be taller than its place, with the target below that
  do scrollThere()
  while (fillView(docEl))
}

/** What sticks out of a part cannot be scrolled to: one that is wider than the page, with its padding, is never left out. */
const checkWidth = (docEl: HTMLElement, part: HTMLElement): void => {
  const padding = (docEl.clientWidth - part.clientWidth) / 2
  part.classList.toggle('wide', part.scrollWidth - part.clientWidth > padding)
}

/** Parts that may have another height now. */
const old = new Set<HTMLElement>()
let timer: ReturnType<typeof setTimeout> | undefined
let usedAt = 0
let steppedAt = 0
const step = (): void => {
  timer = undefined
  const wait = usedAt + QUIET_MS - performance.now()
  if (wait > 0) {
    timer = setTimeout(step, wait)
    return
  }
  const end = performance.now() + STEP_MS
  for (const part of old) {
    old.delete(part)
    const docEl = part.parentElement
    if (!docEl?.clientWidth) continue // taken out, or hidden
    if (isShown(part)) part.style.containIntrinsicHeight = ''
    else show(docEl, [part])
    checkWidth(docEl, part) // lays it out now, so that the time it takes counts
    if (performance.now() > end) break
  }
  steppedAt = performance.now()
  if (old.size > 0) requestAnimationFrame(() => { timer ??= setTimeout(step) })
}
const measure = (parts: Iterable<HTMLElement>): void => {
  for (const part of parts) old.add(part)
  usedAt = performance.now()
  timer ??= setTimeout(step, QUIET_MS)
}

/** Where `blk` stands: its top is `y` px below that of the view. */
type Place = { blk: HTMLElement; y: number; height: number }
const placeOf = (docEl: HTMLElement, blk: HTMLElement): Place => {
  const { top, height } = blk.getBoundingClientRect()
  return { blk, y: top - docEl.parentElement!.getBoundingClientRect().top, height }
}
/** The first block in view. */
const firstPlace = (docEl: HTMLElement): Place | undefined => {
  const blk = firstShownBlockBelow(docEl, docEl.parentElement!.getBoundingClientRect().top)
  return blk && placeOf(docEl, blk)
}
/** What `resize` was to keep at the top, and what stood there afterwards: something else where the page ended first, or
 *  was folded. Until the reader goes on from there, the next one still keeps the same: a size tried out loses no place. */
let kept: { reading: Place; left: Place } | undefined
const isWhereLeft = ({ reading, left }: { reading: Place; left: Place }, docEl: HTMLElement): boolean =>
  reading.blk.isConnected && left.blk.isConnected && Math.abs(placeOf(docEl, left.blk).y - left.y) < 2

/** A fold hid or showed blocks in `parts`, which are about `blockPx` tall. */
export const refolded = (docEl: HTMLElement, parts: Set<HTMLElement>, blockPx = BLOCK_PX): void => {
  for (const part of parts) {
    let blocks = 0
    for (const blk of part.children) if (!blk.classList.contains('fold-hidden')) blocks++
    part.style.containIntrinsicHeight = `${blocks * blockPx}px` // for one left out, whose place is as tall as it was
  }
  fillView(docEl)
  measure(parts)
}

let changes = 0
let hiding = false
const letGo = (docEl: HTMLElement): void => {
  if (!hiding) return
  hiding = false
  for (const { style } of partsOf(docEl)) if (style.contentVisibility === 'hidden') style.contentVisibility = ''
}
/** Runs `run`, which gives the blocks another size, or folds them. The line at the top of the view stays there. */
export const resize = (docEl: HTMLElement, run: () => void): void => {
  const scroll = docEl.parentElement!
  const reading = kept && isWhereLeft(kept, docEl) ? kept.reading : scroll.scrollTop > 0 ? firstPlace(docEl) : undefined
  // For now the parts out of view are `hidden`: the browser would lay out those near it too.
  const seen = new Set(partsInView(docEl))
  hiding = true
  for (const part of partsOf(docEl)) {
    const stays = seen.has(part) || part.classList.contains('wide') || part.contains(document.activeElement)
    if (!stays) part.style.contentVisibility = 'hidden'
  }
  run()
  fillView(docEl)
  let blk = reading?.blk ?? null
  while (blk?.classList.contains('fold-hidden')) blk = previousBlock(blk) // the heading it is folded under
  if (blk && reading) {
    const { y, height } = blk === reading.blk ? reading : { y: 0, height: 1 }
    jump(blk, () => {
      const now = placeOf(docEl, blk)
      const by = now.y - (y < 0 ? y * (now.height / height) : y)
      if (Math.abs(by) > 0.5) scroll.scrollTop += by // setting it stops a glide
    })
  }
  const left = firstPlace(docEl)
  kept = reading && left && { reading, left }
  measure(partsOf(docEl))
  requestAnimationFrame(() => fillView(docEl)) // what stands beside a block, such as its grip, has moved too by then
  const mine = ++changes
  afterTwoFrames(() => { if (mine === changes) letGo(docEl) })
}

/** Keeps what comes into view drawn, as `scroll` scrolls. */
export const followScroll = (scroll: HTMLElement, docEl: HTMLElement): void => {
  let filling = 0
  scroll.addEventListener('scroll', () => {
    cancelAnimationFrame(filling)
    filling = requestAnimationFrame(() => { // a glide can move the page on after the event, in the same frame
      fillView(docEl)
      giveBack(docEl)
    })
  }, { passive: true })
}

/** Keeps what is in view drawn, and the heights of the parts right. */
export function mountInView({ scroll, docEl }: { scroll: HTMLElement; docEl: HTMLElement }): void {
  for (const name of ['wheel', 'touchmove', 'pointerdown', 'keydown']) {
    window.addEventListener(name, ({ target }) => {
      usedAt = performance.now()
      letGo(docEl)
      if (scroll.contains(target as Node)) kept = undefined
    }, { capture: true, passive: true })
  }
  followScroll(scroll, docEl)
  scroll.addEventListener('scroll', () => {
    // A step gives the parts above the view another height, and the browser scrolls to keep the place: nobody did.
    if (performance.now() - steppedAt > STEP_SCROLL_MS) usedAt = performance.now()
  }, { passive: true })

  /** Something in `nodes` changed: the parts that hold them may have another height. */
  const changed = (nodes: Iterable<Node>): void => {
    const parts = new Set<HTMLElement>()
    for (const node of nodes) {
      const part = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.part')
      if (part) parts.add(part)
    }
    if (parts.size > 0) measure(parts)
  }
  new MutationObserver((records) => changed(records.flatMap(({ target, addedNodes }) => (target === docEl ? Array.from(addedNodes) : [target]))))
    .observe(docEl, { childList: true, subtree: true })
  docEl.addEventListener('load', (event) => changed([event.target as Node]), true) // a picture has its size now
  let width = 0
  new ResizeObserver(([{ contentRect }]) => {
    if (contentRect.width > 0 && contentRect.width !== width) measure(partsOf(docEl)) // another width, or shown again
    width = contentRect.width
  }).observe(docEl)
}
