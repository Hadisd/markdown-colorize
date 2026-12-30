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
  /** Shows it at `y` in the window, from `left` to the right edge of the page. */
  showAt(y: number, left: number): void
  hide(): void
} {
  const line = document.createElement('div')
  line.className = 'drop-line'
  scroll.append(line)
  const showAt = (y: number, left: number): void => {
    const view = scroll.getBoundingClientRect()
    if (!line.classList.contains('on')) line.style.transition = 'none' // appears in place, then glides
    line.style.left = `${left - view.left}px`
    line.style.width = `${docEl.getBoundingClientRect().right - parseFloat(getComputedStyle(docEl).paddingLeft) - left}px`
    line.style.translate = `0 ${y - view.top + scroll.scrollTop - 1}px`
    void line.offsetHeight
    line.style.transition = ''
    line.classList.add('on')
  }
  return {
    showAt,
    show(blocks, target) {
      const above = blocks[target - 1]?.getBoundingClientRect().bottom
      const below = blocks[target]?.getBoundingClientRect().top
      const doc = docEl.getBoundingClientRect()
      const pad = parseFloat(getComputedStyle(docEl).paddingLeft)
      showAt(above === undefined ? (below ?? doc.top + pad) - 6 : below === undefined ? above + 6 : (above + below) / 2, doc.left + pad)
    },
    hide: () => line.classList.remove('on')
  }
}
