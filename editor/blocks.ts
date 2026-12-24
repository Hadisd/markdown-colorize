// The page's blocks: `.blk` elements in the file's order. They are kept in parts of a few dozen, so that
// typing in a long file costs what it does in a short one: the browser lays out and paints again only the
// part that changed. A part draws nothing itself; the page looks as if the blocks followed each other.

export type Span = { from: number; to: number }

/** Blocks in a part; one that grew to twice this many is split. */
const PART_SIZE = 40

// Where each block is in the file. Not kept in attributes: an edit moves every block after it.
const spans = new WeakMap<Element, Span>()

/** Where `blk` is in the file; NaN, which is no place at all, for a new one that is not in it yet. */
export const spanOf = (blk: Element): Readonly<Span> => spans.get(blk) ?? { from: NaN, to: NaN }

export const setSpan = (blk: Element, from: number, to: number): void => {
  const span = spans.get(blk)
  if (span) {
    span.from = from
    span.to = to
  } else spans.set(blk, { from, to })
}

const isPart = (node: Element | null | undefined): boolean => node?.classList.contains('part') === true
const newPart = (): HTMLElement => {
  const part = document.createElement('div')
  part.className = 'part'
  return part
}

export const blocksOf = (docEl: Element): HTMLElement[] => {
  const blocks: HTMLElement[] = []
  for (const child of docEl.children) {
    if (isPart(child)) for (const blk of child.children) blocks.push(blk as HTMLElement)
    else if (child.classList.contains('blk')) blocks.push(child as HTMLElement)
  }
  return blocks
}

const beside = (blk: Element, side: 'nextElementSibling' | 'previousElementSibling'): HTMLElement | null => {
  let found = blk[side]
  for (let part = blk.parentElement; !found && isPart(part); ) {
    part = part![side] as HTMLElement | null
    found = (side === 'nextElementSibling' ? part?.firstElementChild : part?.lastElementChild) ?? null
  }
  return found as HTMLElement | null
}
export const nextBlock = (blk: Element): HTMLElement | null => beside(blk, 'nextElementSibling')
export const previousBlock = (blk: Element): HTMLElement | null => beside(blk, 'previousElementSibling')

/** Puts `blk` above `next`, or at the end without one. */
export const insertBlock = (docEl: Element, blk: Element, next: Element | null): void => {
  if (next) next.before(blk)
  else (isPart(docEl.lastElementChild) ? docEl.lastElementChild! : docEl.appendChild(newPart())).append(blk)
}

/** Shows only `blocks`. */
export const replaceBlocks = (docEl: Element, blocks: Element[]): void => {
  const page = document.createDocumentFragment()
  for (let i = 0; i < blocks.length; i += PART_SIZE) {
    const part = newPart()
    part.append(...blocks.slice(i, i + PART_SIZE))
    page.append(part)
  }
  docEl.replaceChildren(page)
}

/** Takes out parts left empty and splits those that grew. `held` is never moved, so it keeps the focus. */
export const tidyParts = (docEl: Element, held?: Element): void => {
  for (const part of Array.from(docEl.children)) {
    const count = part.childElementCount
    if (!isPart(part) || (count > 0 && count <= PART_SIZE * 2)) continue
    if (count === 0) {
      part.remove()
      continue
    }
    const blocks = Array.from(part.children)
    const at = held?.parentElement === part ? blocks.indexOf(held) : 0
    const start = at - (at % PART_SIZE) // the blocks from here stay in this part
    let last = part
    for (let i = 0; i < blocks.length; i += PART_SIZE) {
      if (i === start) continue
      const other = newPart()
      if (i < start) part.before(other)
      else {
        last.after(other)
        last = other
      }
      other.append(...blocks.slice(i, i + PART_SIZE))
    }
  }
}

/** How many of `list` come before the first one `isPast` holds for; it holds for all that follow. */
export const countBefore = <T>(list: readonly T[], isPast: (item: T) => boolean): number => {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (isPast(list[mid])) hi = mid
    else lo = mid + 1
  }
  return lo
}

/** The block that holds offset `at` of the file; with `includeEnd`, also one that ends there. */
export const blockAt = (docEl: Element, at: number, includeEnd = false): HTMLElement | undefined =>
  blocksOf(docEl).find((b) => {
    const { from, to } = spanOf(b)
    return from <= at && (at < to || (includeEnd && at === to))
  })

/** The text before `box` ends grew by `by` characters: moves the places of the blocks after it. */
export const shiftBlocksAfter = (box: Element, by: number): void => {
  if (by === 0) return
  for (let next = nextBlock(box); next; next = nextBlock(next)) {
    const { from, to } = spanOf(next)
    setSpan(next, from + by, to + by)
  }
}

const isHidden = (blk: Element): boolean => blk.classList.contains('fold-hidden')

/** The nearest block above or below `blk` that a fold does not hide. */
export const shownBeside = (blk: Element, direction: 'up' | 'down'): HTMLElement | null => {
  const next = direction === 'down' ? nextBlock : previousBlock
  let target = next(blk)
  while (target && isHidden(target)) target = next(target)
  return target
}

/** The blocks that no fold hides. */
export const shownBlocks = (docEl: Element): HTMLElement[] => blocksOf(docEl).filter((b) => !isHidden(b))

/** The blocks that can be seen in `view`, a box in window coordinates. */
export const blocksInView = (docEl: Element, view: DOMRect): HTMLElement[] => {
  const blocks = shownBlocks(docEl)
  return blocks.slice(countBefore(blocks, (b) => b.getBoundingClientRect().bottom > view.top),
    countBefore(blocks, (b) => b.getBoundingClientRect().top >= view.bottom))
}

/** The block above or below `box` that the arrow keys can move into, if any. */
export const neighborOf = (box: Element, direction: 'up' | 'down'): HTMLElement | null => {
  const target = shownBeside(box, direction)
  return target && !target.classList.contains('blk-empty') ? target : null
}

export type Near = { blk: HTMLElement; caretX: number; place?: 'start' | 'end' }
/** A press beside or between blocks (their margins belong to the page, not to a block) is for the
 *  nearest block: its start from above, its end from below, the line at that height from the side.
 *  Below the last block there is none, and a press there starts a new block at the end of the file. */
export const blockNear = (docEl: Element, x: number, y: number): Near | null => {
  const blocks = shownBlocks(docEl)
  // The first block that ends at or below the press, and the one above it.
  const at = countBefore(blocks, (b) => b.getBoundingClientRect().bottom >= y)
  if (at === blocks.length) return null
  const below = blocks[at].getBoundingClientRect()
  const above = blocks[at - 1]?.getBoundingClientRect()
  const near = (blk: HTMLElement, box: DOMRect, place?: 'start' | 'end'): Near =>
    ({ blk, caretX: Math.min(Math.max(x, box.left + 1), box.right - 1), place })
  if (y >= below.top) return near(blocks[at], below)
  return above && y - above.bottom <= below.top - y ? near(blocks[at - 1], above, 'end') : near(blocks[at], below, 'start')
}
