// Puts a freshly rendered page on screen without rebuilding what did not change. A redraw (after
// an undo, a heading edit, or a write from another tool) usually changes a few blocks; the others
// keep their elements, and with them their loaded images, drawn diagrams and layout.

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

export function createBlockPlacer(docEl: HTMLElement, blockHtml: (b: Drawn) => string) {
  // The HTML each block on the page was drawn from, while the block still shows it (images and
  // diagrams filled in count as showing it).
  const drawnFrom = new WeakMap<Element, string>()

  return {
    /** A block's content is about to change in place: never reuse it. */
    changedInPlace(blk: Element | null | undefined): void {
      if (blk) drawnFrom.delete(blk)
    },

    /** Shows `blocks`, keeping each element already showing the same HTML and parsing HTML only for the rest. */
    place(blocks: Drawn[]): void {
      const pool = new Map<string, Element[]>()
      for (const child of docEl.children) {
        const html = drawnFrom.get(child)
        if (html !== undefined) {
          const list = pool.get(html)
          if (list) list.push(child)
          else pool.set(html, [child])
        }
      }
      const kept = blocks.map((b) => pool.get(b.html)?.shift())
      if (!kept.some((k) => k)) {
        docEl.innerHTML = blocks.map(blockHtml).join('')
        Array.from(docEl.children).forEach((child, i) => drawnFrom.set(child, blocks[i].html))
        return
      }
      // One parse for all the new blocks, then each goes in its place.
      const template = document.createElement('template')
      template.innerHTML = blocks.map((b, i) => (kept[i] ? '' : blockHtml(b))).join('')
      const made = Array.from(template.content.children)
      let next = 0
      const nodes = blocks.map((b, i) => {
        const node = kept[i] ?? made[next++]
        if (kept[i]) {
          const el = node as HTMLElement
          el.dataset.from = String(b.from)
          el.dataset.to = String(b.to)
        } else {
          drawnFrom.set(node, b.html)
        }
        return node
      })
      // Taking a block out and putting it back costs a layout, so only those that must move do.
      const wasAt = new Map(Array.from(docEl.children, (child, i) => [child, i]))
      const stay = new Set(longestRising(nodes.map((n) => wasAt.get(n) ?? -1)).map((i) => nodes[i]))
      const wanted = new Set(nodes)
      for (const child of wasAt.keys()) if (!wanted.has(child)) child.remove()
      let after: Element | null = null
      for (let i = nodes.length - 1; i >= 0; i--) {
        if (!stay.has(nodes[i])) docEl.insertBefore(nodes[i], after)
        after = nodes[i]
      }
      for (const child of Array.from(docEl.childNodes)) {
        if (child.nodeType !== Node.ELEMENT_NODE) child.remove() // text left between blocks by an earlier innerHTML
      }
    }
  }
}
