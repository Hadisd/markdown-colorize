// The line that shows where something dragged over the page will land, between two blocks.

/** How many of `blocks` are above `y`, by their middles: what is dropped goes above the next one. */
export function placeAt(blocks: HTMLElement[], y: number): number {
  let lo = 0
  let hi = blocks.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const box = blocks[mid].getBoundingClientRect()
    if (box.top + box.height / 2 > y) hi = mid
    else lo = mid + 1
  }
  return lo
}

export function createDropLine(scroll: HTMLElement, docEl: HTMLElement): {
  /** Shows the line above `blocks[target]`, or below the last one. */
  show(blocks: HTMLElement[], target: number): void
  hide(): void
} {
  const line = document.createElement('div')
  line.className = 'drop-line'
  scroll.append(line)
  return {
    show(blocks, target) {
      const above = blocks[target - 1]?.getBoundingClientRect().bottom
      const below = blocks[target]?.getBoundingClientRect().top
      const view = scroll.getBoundingClientRect()
      const doc = docEl.getBoundingClientRect()
      const pad = parseFloat(getComputedStyle(docEl).paddingLeft)
      const at = above === undefined ? (below ?? doc.top + pad) - 6 : below === undefined ? above + 6 : (above + below) / 2
      if (!line.classList.contains('on')) line.style.transition = 'none' // appears in place, then glides
      line.style.left = `${doc.left - view.left + pad}px`
      line.style.width = `${doc.width - 2 * pad}px`
      line.style.translate = `0 ${at - view.top + scroll.scrollTop - 1}px`
      void line.offsetHeight
      line.style.transition = ''
      line.classList.add('on')
    },
    hide: () => line.classList.remove('on')
  }
}
