// Puts a freshly rendered page on screen without rebuilding what did not change. A redraw (after
// an undo, a heading edit, or a write from another tool) usually changes a few blocks; the others
// keep their elements, and with them their loaded images, drawn diagrams and layout.
import { blocksOf, insertBlock, replaceBlocks, setSpan, tidyParts } from './blocks'

type Drawn = { from: number; to: number; html: string }

/** Where the heaviest run of rising numbers in `list` is; negative numbers do not count. */
export function heaviestRising(list: number[], weights: number[]): number[] {
  const most = list.reduce((max, value) => Math.max(max, value), -1) + 1
  const runs = new Int32Array(most + 1).fill(-1) // a Fenwick tree: which place ends the heaviest run up to a number
  const total = new Float64Array(list.length)
  const previous = new Int32Array(list.length).fill(-1)
  const heavier = (a: number, b: number): number => (a < 0 || (b >= 0 && total[b] > total[a]) ? b : a)
  let last = -1
  list.forEach((value, i) => {
    if (value < 0) return
    let before = -1
    for (let k = value; k > 0; k -= k & -k) before = heavier(before, runs[k])
    previous[i] = before
    total[i] = weights[i] + (before < 0 ? 0 : total[before])
    for (let k = value + 1; k <= most; k += k & -k) runs[k] = heavier(runs[k], i)
    last = heavier(last, i)
  })
  const run: number[] = []
  for (let i = last; i >= 0; i = previous[i]) run.push(i)
  return run.reverse()
}

/** The element for a block. Its HTML is parsed inside it, on its own: a stray </div> or a <div> never
 *  closed in the file's raw HTML then ends with the block, instead of cutting it short or taking the
 *  blocks after it in. */
function blockElement(b: Drawn): HTMLElement {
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
     *  `held` is an element being typed in, shown as block `at`: it is never moved, so it keeps the focus. */
    place(blocks: Drawn[], held?: { at: number; el: HTMLElement }): void {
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
        return
      }
      // Taking a block out and putting it back makes the browser style and lay it out again, so only those that must
      // move do, and of two that change places the smaller one.
      const wasAt = new Map<Element, number>(shown.map((child, i) => [child, i]))
      const heldAt = held && wasAt.get(held.el)
      const places = nodes.map((n, i) => {
        const at = wasAt.get(n) ?? -1
        // A block that crossed the held one moves around it.
        return held && heldAt !== undefined && i !== held.at && at < heldAt !== i < held.at ? -1 : at
      })
      const stay = new Set(heaviestRising(places, blocks.map((b) => b.html.length + 1)).map((i) => nodes[i]))
      const wanted = new Set(nodes)
      for (const child of shown) if (!wanted.has(child)) child.remove()
      let after: Element | null = null
      for (let i = nodes.length - 1; i >= 0; i--) {
        if (!stay.has(nodes[i])) insertBlock(docEl, nodes[i], after)
        after = nodes[i]
      }
      tidyParts(docEl, held?.el)
    }
  }
}
