// Moving a block: the block you clicked has a grip on its left. Dragging it moves the block's
// Markdown to another place in the file; a folded heading takes its whole section along.
import { icon } from './icon'

type Range = { from: number; to: number }

/**
 * `text` with from..to taken out and put back at `at`, a place where a block starts (or the end of
 * the file), set off by blank lines. Null when that changes nothing.
 */
export function moveRange(text: string, from: number, to: number, at: number): (Range & { text: string }) | null {
  const piece = text.slice(from, to).trimEnd()
  if (piece.trim() === '' || (at >= from && at <= to)) return null
  const up = at < from
  const between = up ? text.slice(at, from) : text.slice(to, at)
  if (between.trim() === '') return null
  const parts = up ? [text.slice(0, at), piece, between, text.slice(to)] : [text.slice(0, from), between, piece, text.slice(at)]
  let out = ''
  let start = 0
  parts.forEach((part, i) => {
    // Blank lines at the seams are written again below; the indentation of a first line is kept.
    const body = part.trimEnd().replace(/^(?:[ \t]*\n)+/, '')
    if (body === '') return
    if (out !== '') out += '\n\n'
    if (i === (up ? 1 : 2)) start = out.length
    out += body
  })
  return { text: out + /\s*$/.exec(text)![0], from: start, to: start + piece.length }
}

/**
 * Whether the piece moved to from..to still stands on its own among `blocks`, the blocks of the new
 * text. An unclosed code fence, say, would swallow what follows it. Lists may join: that is how
 * Markdown reads two lists next to each other.
 */
export function standsAlone(text: string, blocks: readonly Range[], { from, to }: Range): boolean {
  return !blocks.some((b) => ((b.from < from && b.to > from) || (b.from < to && b.to > to)) && !/^\s*(?:[-*+]|\d+[.)])\s/.test(text.slice(b.from, b.to)))
}

type Drag = {
  /** The blocks being moved, and those that stay and can be seen, in page order. */
  moved: HTMLElement[]
  rest: HTMLElement[]
  /** How many of `rest` are above the moved blocks: dropping there changes nothing. */
  home: number
  range: Range
  startY: number
  startScroll: number
  maxScroll: number
  target: number
  frame: number
}

const EDGE = 56 // px from the top or bottom of the view where dragging scrolls it

export function mountBlockMoving(o: {
  scroll: HTMLElement
  docEl: HTMLElement
  /** The block that was clicked (or has the focus), if it can be moved. */
  active: () => HTMLElement | null
  /** Closes whatever is being edited and gives the place of `blk` in the file. */
  begin: (blk: HTMLElement) => Range | null
  /** Whether nothing may go above the first block (front matter). */
  topIsFixed: () => boolean
  /** Moves the Markdown and draws the page; gives the moved block, or null when it stayed. */
  drop: (range: Range, at: number) => HTMLElement | null
}): { cancel(): void } {
  const { scroll, docEl } = o
  const grip = document.createElement('button')
  grip.type = 'button'
  grip.id = 'grip'
  grip.tabIndex = -1
  grip.title = 'Drag to move this block'
  grip.setAttribute('aria-label', grip.title)
  grip.innerHTML = icon('<path d="M6 3.5h.01M10 3.5h.01M6 8h.01M10 8h.01M6 12.5h.01M10 12.5h.01" stroke-width="2.2"/>')
  grip.hidden = true
  const line = document.createElement('div')
  line.id = 'drop-line'
  scroll.append(line, grip)

  let press: { blk: HTMLElement; y: number } | null = null
  let drag: Drag | null = null
  let y = 0
  const blocks = (): HTMLElement[] => Array.from(docEl.querySelectorAll<HTMLElement>(':scope > .blk'))
  const topOf = (el: Element): number => el.getBoundingClientRect().top
  const glide = (el: HTMLElement, by: number): void => {
    if (Math.abs(by) < 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    el.animate([{ translate: `0 ${by}px` }, { translate: '0 0' }], { duration: 200, easing: 'cubic-bezier(.2, .8, .2, 1)' })
  }

  /** The middle of the block's first line of text. */
  const firstLine = (blk: HTMLElement): number => {
    const walker = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT, (n) =>
      n.textContent?.trim() && !n.parentElement?.closest('.anchor, .copy') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT)
    const text = walker.nextNode()
    const range = document.createRange()
    if (text) {
      range.setStart(text, 0)
      range.setEnd(text, 1)
    }
    const box = text ? range.getBoundingClientRect() : null
    return box?.height ? box.top + box.height / 2 : topOf(blk) + 12
  }

  // ---- the grip follows the active block, and stays in view along a tall one
  let placing = 0
  const place = (): void => {
    placing ||= requestAnimationFrame(() => {
      placing = 0
      if (drag || press) return
      const blk = o.active()
      grip.hidden = blk === null
      if (!blk) return
      const view = scroll.getBoundingClientRect()
      const box = blk.getBoundingClientRect()
      const left = docEl.getBoundingClientRect().left
      const top = Math.max(firstLine(blk) - 12, Math.min(view.top + 6, box.bottom - 26))
      grip.style.top = `${top - view.top + scroll.scrollTop}px`
      grip.style.left = `${left - view.left}px`
      // In a narrow tab a heading's fold chevron has this place; the grip is there while editing.
      const fold = blk.querySelector('button.fold')?.getBoundingClientRect()
      grip.hidden = !!fold?.width && fold.left < left + grip.offsetWidth
    })
  }
  new MutationObserver(place).observe(docEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
  new ResizeObserver(place).observe(docEl)
  for (const name of ['focusin', 'focusout']) docEl.addEventListener(name, place)
  scroll.addEventListener('scroll', place, { passive: true })

  // ---- dragging
  const follow = (): void => {
    if (!drag) return
    const d = drag
    const view = scroll.getBoundingClientRect()
    const near = y < view.top + EDGE ? (y - view.top - EDGE) / EDGE : y > view.bottom - EDGE ? (y - view.bottom + EDGE) / EDGE : 0
    // The block hanging below the page makes it taller: never scroll past its real end.
    if (near !== 0) scroll.scrollTop = Math.min(d.maxScroll, scroll.scrollTop + Math.max(-1, Math.min(1, near)) * 16)
    const by = `0 ${y - d.startY + scroll.scrollTop - d.startScroll}px`
    for (const el of [...d.moved, grip]) el.style.translate = by
    // The first block whose middle is below the pointer: the drop goes above it.
    let lo = 0
    let hi = d.rest.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      const box = d.rest[mid].getBoundingClientRect()
      if (box.top + box.height / 2 > y) hi = mid
      else lo = mid + 1
    }
    d.target = lo === 0 && o.topIsFixed() ? 1 : lo
    const show = d.target !== d.home
    if (show) {
      const above = d.rest[d.target - 1]?.getBoundingClientRect().bottom
      const below = d.rest[d.target] ? topOf(d.rest[d.target]) : undefined
      const at = above === undefined ? below! - 6 : below === undefined ? above + 6 : (above + below) / 2
      const doc = docEl.getBoundingClientRect()
      const pad = parseFloat(getComputedStyle(docEl).paddingLeft)
      if (!line.classList.contains('on')) line.style.transition = 'none' // appears in place, then glides
      line.style.left = `${doc.left - view.left + pad}px`
      line.style.width = `${doc.width - 2 * pad}px`
      line.style.translate = `0 ${at - view.top + scroll.scrollTop - 1}px`
      void line.offsetHeight
      line.style.transition = ''
    }
    line.classList.toggle('on', show)
    d.frame = requestAnimationFrame(follow)
  }

  const begin = (blk: HTMLElement, startY: number): boolean => {
    const top = topOf(blk)
    const range = o.begin(blk)
    if (!range) return false
    const all = blocks()
    const first = all.findIndex((b) => Number(b.dataset.to) > range.from)
    let end = first
    while (end < all.length && Number(all[end].dataset.from) < range.to) end++
    if (first < 0 || end === first) return false
    // A folded heading takes what it hides along.
    if (all[end - 1].classList.contains('folded')) while (all[end]?.classList.contains('fold-hidden')) end++
    const moved = all.slice(first, end)
    scroll.scrollTop += topOf(moved[0]) - top // closing the editor must not move it from under the pointer
    const shown = (b: HTMLElement): boolean => !b.classList.contains('fold-hidden')
    drag = {
      moved,
      rest: [...all.slice(0, first), ...all.slice(end)].filter(shown),
      home: all.slice(0, first).filter(shown).length,
      range: { from: Number(moved[0].dataset.from), to: Number(moved[moved.length - 1].dataset.to) },
      startY,
      startScroll: scroll.scrollTop,
      maxScroll: scroll.scrollHeight - scroll.clientHeight,
      target: -1,
      frame: 0
    }
    for (const el of moved) el.classList.add('moving')
    grip.classList.add('held')
    grip.hidden = false
    follow()
    return true
  }

  const end = (drop: boolean): void => {
    press = null
    const d = drag
    drag = null
    if (d) {
      cancelAnimationFrame(d.frame)
      const before = new Map(blocks().map((b) => [b, topOf(b)]))
      const lifted = topOf(d.moved[0])
      for (const el of [...d.moved, grip]) el.style.translate = ''
      for (const el of d.moved) el.classList.remove('moving')
      line.classList.remove('on')
      grip.classList.remove('held')
      const at = d.rest[d.target] ? Number(d.rest[d.target].dataset.from) : Infinity
      const placed = drop && d.target >= 0 && d.target !== d.home ? o.drop(d.range, at) : null
      if (placed) before.set(placed, lifted)
      // Every block slides from where it was to its new place.
      for (const [el, top] of before) {
        if (!el.isConnected || el.classList.contains('fold-hidden')) continue
        const now = topOf(el)
        if (Math.min(now, top) < innerHeight && Math.max(now, top) > -innerHeight) glide(el, top - now)
      }
    }
    place()
  }

  grip.addEventListener('mousedown', (event) => event.preventDefault()) // the block being edited keeps the focus
  grip.addEventListener('pointerdown', (event) => {
    const blk = event.button === 0 ? o.active() : null
    if (!blk) return
    press = { blk, y: event.clientY }
    grip.setPointerCapture(event.pointerId)
  })
  grip.addEventListener('pointermove', (event) => {
    y = event.clientY
    if (!press || drag || Math.abs(y - press.y) < 4) return
    if (!begin(press.blk, press.y)) end(false)
  })
  grip.addEventListener('pointerup', () => end(true))
  grip.addEventListener('pointercancel', () => end(false))
  window.addEventListener('keydown', (event) => {
    if (!drag) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
    }
    end(false)
  }, true)

  return { cancel: () => end(false) }
}
