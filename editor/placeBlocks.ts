// Puts a freshly rendered page on screen without rebuilding what did not change. A redraw (after
// an undo, a heading edit, or a write from another tool) usually changes a few blocks; the others
// keep their elements, and with them their loaded images, drawn diagrams and layout.

type Drawn = { from: number; to: number; html: string }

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
      let cursor = docEl.firstElementChild
      blocks.forEach((b, i) => {
        let node = kept[i]
        if (node) {
          const el = node as HTMLElement
          el.dataset.from = String(b.from)
          el.dataset.to = String(b.to)
        } else {
          node = made[next++]
          drawnFrom.set(node, b.html)
        }
        if (node === cursor) {
          cursor = cursor.nextElementSibling
        } else {
          docEl.insertBefore(node, cursor)
        }
      })
      while (cursor) {
        const after = cursor.nextElementSibling
        cursor.remove()
        cursor = after
      }
      for (const child of Array.from(docEl.childNodes)) {
        if (child.nodeType !== Node.ELEMENT_NODE) child.remove() // text left between blocks by an earlier innerHTML
      }
    }
  }
}
