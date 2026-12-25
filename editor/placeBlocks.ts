// Puts a freshly rendered page on screen without rebuilding what did not change. A redraw (after
// an undo, a heading edit, or a write from another tool) usually changes a few blocks; the others
// keep their elements, and with them their loaded images, drawn diagrams and layout.
import { blocksOf, insertBlock, replaceBlocks, setSpan, tidyParts } from './blocks'

type Drawn = { from: number; to: number; html: string }

/** Where the longest run of rising numbers in `list` is; negative numbers do not count. */
export function longestRising(list: number[]): number[] {
  const ends: number[] = [] // ends[n]: where the lowest end of a run of n + 1 numbers is
  const previous = new Array<number>(list.length).fill(-1)
  list.forEach((value, i) => {
    if (value < 0) return
    let lo = 0
    let hi = ends.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (list[ends[mid]] < value) lo = mid + 1
      else hi = mid
    }
    if (lo > 0) previous[i] = ends[lo - 1]
    ends[lo] = i
  })
  const run: number[] = []
  for (let i = ends.at(-1) ?? -1; i >= 0; i = previous[i]) run.push(i)
  return run.reverse()
}

/** The element for a block. Its HTML is parsed inside it, on its own: a stray </div> or a <div> never
 *  closed in the file's raw HTML then ends with the block, instead of cutting it short or taking the
 *  blocks after it in. */
export function blockElement(b: Drawn): HTMLElement {
  const el = document.createElement('div')
  el.className = 'blk'
  el.tabIndex = -1
  setSpan(el, b.from, b.to)
  el.innerHTML = b.html
  return el
}

export function createBlockPlacer(docEl: HTMLElement) {
  // The HTML each block on the page was drawn from, while the block still shows it (images and
  // diagrams filled in count as showing it).
  const drawnFrom = new WeakMap<Element, string>()

  return {
    /** A block's content is about to change in place: never reuse it. */
    changedInPlace(blk: Element | null | undefined): void {
      if (blk) drawnFrom.delete(blk)
    },

    /** Builds a block element and remembers its rendered HTML so future redraws can reuse it. */
    makeBlock(b: Drawn): HTMLElement {
      const made = blockElement(b)
      drawnFrom.set(made, b.html)
      return made
    },

    /** Remembers the HTML a block was drawn from (e.g., when an unchanged edit restores it). */
    trackBlock(blk: Element, html: string): void {
      drawnFrom.set(blk, html)
    },

    /** The HTML `blk` was drawn from, if tracked. */
    htmlOf(blk: Element): string | undefined {
      return drawnFrom.get(blk)
    },

    /** Shows `blocks`, keeping each element already showing the same HTML and making only the rest.
     *  `held` is an element being typed in, shown as block `at`: it is never moved, so it keeps the focus.
     *  True when nothing was kept: the page is new. */
    place(blocks: Drawn[], held?: { at: number; el: HTMLElement }): boolean {
      const shown = blocksOf(docEl)
      // Cursor-based queues avoid O(k^2) Array.shift() when many blocks share identical HTML (e.g. <hr>).
      const pool = new Map<string, { items: Element[]; next: number }>()
      for (const child of shown) {
        const html = drawnFrom.get(child)
        if (html !== undefined) {
          const entry = pool.get(html)
          if (entry) entry.items.push(child)
          else pool.set(html, { items: [child], next: 0 })
        }
      }
      const take = (html: string): Element | undefined => {
        const entry = pool.get(html)
        if (!entry || entry.next >= entry.items.length) return undefined
        return entry.items[entry.next++]
      }
      const kept = blocks.map((b, i) => (i === held?.at ? held.el : take(b.html)))
      const nodes = blocks.map((b, i) => {
        const same = kept[i]
        if (same) {
          setSpan(same, b.from, b.to)
          return same
        }
        const made = blockElement(b)
        drawnFrom.set(made, b.html)
        return made
      })
      if (!kept.some((k) => k)) {
        replaceBlocks(docEl, nodes)
        return true
      }
      // Taking a block out and putting it back costs a layout, so only those that must move do.
      const wasAt = new Map<Element, number>(shown.map((child, i) => [child, i]))
      const heldAt = held && wasAt.get(held.el)
      const places = nodes.map((n, i) => {
        const at = wasAt.get(n) ?? -1
        // A block that crossed the held one moves around it.
        return held && heldAt !== undefined && i !== held.at && at < heldAt !== i < held.at ? -1 : at
      })
      const stay = new Set(longestRising(places).map((i) => nodes[i]))
      const wanted = new Set(nodes)
      for (const child of shown) if (!wanted.has(child)) child.remove()
      let after: Element | null = null
      for (let i = nodes.length - 1; i >= 0; i--) {
        if (!stay.has(nodes[i])) insertBlock(docEl, nodes[i], after)
        after = nodes[i]
      }
      tidyParts(docEl, held?.el)
      return false
    }
  }
}
