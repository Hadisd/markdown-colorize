// Moving a block: the block you clicked has a grip on its left. Dragging it moves the block's
// Markdown to another place in the file; a folded heading takes its whole section along. Alt with the
// up or down arrow moves it one place.
import { blocksInView, blocksOf, countBefore, spanOf } from './blocks'
import { createDropLine, placeAt } from './dropLine'
import { levelOf } from './fold'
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
 * text. An unclosed code fence, say, would swallow what follows it. Lists next to each other are one
 * list to Markdown; that counts as standing alone unless `apart` is asked for.
 */
export function standsAlone(text: string, blocks: readonly Range[], { from, to }: Range, apart = false): boolean {
  return !blocks.some((b) => ((b.from < from && b.to > from) || (b.from < to && b.to > to)) && (apart || !/^\s*(?:[-*+]|\d+[.)])\s/.test(text.slice(b.from, b.to))))
}

type Lifted = {
  /** The blocks being moved, and those that stay and can be seen, in page order. */
  moved: HTMLElement[]
  rest: HTMLElement[]
  /** How many of `rest` are above the moved blocks: dropping there changes nothing. */
  home: number
  range: Range
}
type Drag = Lifted & {
  startY: number
  startScroll: number
  maxScroll: number
  target: number
  frame: number
}

// Every place a step tries renders the whole file. A block that swallows what follows it (a code fence
// left open) is refused everywhere, so a step gives up after this many.
const MAX_TRIES = 6
const GLIDE_MS = 200
/** A tab this wide or less has a narrower grip (styles.ts). */
const NARROW_PX = 760

const EDGE = 56 // px from the top or bottom of the view where dragging scrolls it

export function mountBlockMoving(o: {
  scroll: HTMLElement
  docEl: HTMLElement
  /** The block that was clicked (or has the focus), if it can be moved. */
  active: () => HTMLElement | null
  /** The + button, kept beside the grip. */
  add: HTMLElement
  /** Closes whatever is being edited and gives the place of `blk` in the file. */
  begin: (blk: HTMLElement) => Range | null
  /** Whether nothing may go above the first block (front matter). */
  topIsFixed: () => boolean
  /** Moves the Markdown and draws the page; gives the moved block, or null when it stayed. With
   *  `apart` it stays, too, where it would join a list next to it. */
  drop: (range: Range, at: number, apart: boolean) => HTMLElement | null
  /** A step found no place where the Markdown would still read the same. */
  refused: () => void
}): {
  cancel(): void
  /** Moves `blk` past the block above or below it; null when it has nowhere to go. */
  step(blk: HTMLElement, direction: 'up' | 'down'): HTMLElement | null
} {
  const { scroll, docEl, add } = o
  const grip = document.createElement('button')
  grip.type = 'button'
  grip.id = 'grip'
  grip.tabIndex = -1
  grip.title = 'Drag to move this block (or Alt+↑ and Alt+↓)'
  grip.setAttribute('aria-label', 'Drag to move this block')
  grip.innerHTML = icon('<path d="M6 3.5h.01M10 3.5h.01M6 8h.01M10 8h.01M6 12.5h.01M10 12.5h.01" stroke-width="2.2"/>')
  grip.hidden = true
  const line = createDropLine(scroll, docEl)
  scroll.append(grip, add)

  let press: { blk: HTMLElement; y: number } | null = null
  let drag: Drag | null = null
  let y = 0
  const blocks = (): HTMLElement[] => blocksOf(docEl)
  const topOf = (el: Element): number => el.getBoundingClientRect().top
  const glide = (el: HTMLElement, by: number): void => {
    if (Math.abs(by) < 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    el.animate([{ translate: `0 ${by}px` }, { translate: '0 0' }], { duration: GLIDE_MS, easing: 'cubic-bezier(.2, .8, .2, 1)' })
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
    if (placing || drag || press) return
    if (grip.hidden && add.hidden && o.active() === null) return
    placing = requestAnimationFrame(() => {
      placing = 0
      if (drag || press) return
      const blk = o.active()
      if (!blk) {
        grip.hidden = add.hidden = true
        return
      }
      // Read all layout metrics before writing styles/hidden to avoid forced synchronous layouts.
      const view = scroll.getBoundingClientRect()
      const box = blk.getBoundingClientRect()
      const left = docEl.getBoundingClientRect().left
      const padLeft = parseFloat(getComputedStyle(docEl).paddingLeft)
      // A block that was just moved is still sliding: beside where it will be.
      const sliding = parseFloat(getComputedStyle(blk).translate.split(' ')[1] ?? '') || 0
      const lineMid = firstLine(blk)
      // In a narrow tab a heading's fold chevron has this place; the grip is there while editing.
      const fold = blk.querySelector('button.fold')?.getBoundingClientRect()
      const wide = (!grip.hidden && grip.offsetWidth) || (innerWidth <= NARROW_PX ? 14 : 16)
      const hideForFold = !!fold?.width && fold.left < left + wide
      const top = Math.max(lineMid - sliding - 12, Math.min(view.top + 6, box.bottom - sliding - 26))
      const room = !fold?.width && padLeft >= 2 * wide
      grip.hidden = add.hidden = hideForFold
      if (hideForFold) return
      const relTop = top - view.top + scroll.scrollTop
      const relLeft = left - view.left
      grip.style.top = `${relTop}px`
      grip.style.left = `${relLeft}px`
      // The + goes right of the grip; under it where a chevron or a narrow margin leaves no room.
      add.style.left = `${relLeft + (room ? wide : 0)}px`
      add.style.top = `${relTop + (room ? 0 : 24)}px`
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
    const lo = placeAt(d.rest, y)
    // The nearest place it may go; back where it was is always one.
    d.target = d.home
    for (let off = 0; off <= Math.abs(lo - d.home); off++) {
      const near = [lo - off, lo + off].find((t) => fits(d, t))
      if (near === undefined) continue
      d.target = near
      break
    }
    if (d.target !== d.home) line.show(d.rest, d.target)
    else line.hide()
    d.frame = requestAnimationFrame(follow)
  }

  const shown = (b: HTMLElement): boolean => !b.classList.contains('fold-hidden')
  /** Closes the editor and takes `blk` out of the page's order, with what it brings along. */
  const lift = (blk: HTMLElement): Lifted | null => {
    const top = topOf(blk)
    const range = o.begin(blk)
    if (!range) return null
    const all = blocks()
    const first = countBefore(all, (b) => spanOf(b).to > range.from)
    let end = first
    while (end < all.length && spanOf(all[end]).from < range.to) end++
    if (end === first) return null
    // A folded heading takes what it hides along.
    if (all[end - 1].classList.contains('folded')) while (all[end]?.classList.contains('fold-hidden')) end++
    const moved = all.slice(first, end)
    scroll.scrollTop += topOf(moved[0]) - top // closing the editor must not move it from under the pointer
    return {
      moved,
      rest: [...all.slice(0, first), ...all.slice(end)].filter(shown),
      home: all.slice(0, first).filter(shown).length,
      range: { from: spanOf(moved[0]).from, to: spanOf(moved[moved.length - 1]).to }
    }
  }
  /** Whether the lifted blocks may go above `rest[target]`. A folded section goes only between
   *  sections: in the middle of one, it would hide the rest of that section's text. */
  const fits = (d: Lifted, target: number): boolean => {
    if (target < (o.topIsFixed() ? 1 : 0) || target > d.rest.length) return false
    if (!d.moved[0].classList.contains('folded') || target === d.rest.length) return true
    const next = levelOf(d.rest[target])
    return next > 0 && next <= levelOf(d.moved[0])
  }
  /** Puts the lifted blocks above `rest[target]`. */
  const land = (d: Lifted, target: number, before: Map<HTMLElement, number>, lifted: number, apart: boolean): HTMLElement | null => {
    const at = d.rest[target] ? spanOf(d.rest[target]).from : Infinity
    const placed = o.drop(d.range, at, apart)
    if (placed) {
      before.set(placed, lifted)
      placed.scrollIntoView({ block: 'nearest' })
    }
    return placed
  }
  /** Every block slides from where `before` had it, the grip and the + with `active`. */
  const slide = (before: Map<HTMLElement, number>, active: HTMLElement): void => {
    // Batch all layout reads before starting WAAPI animations.
    const moves: [HTMLElement, number][] = []
    for (const [el, top] of before) {
      if (!el.isConnected || !shown(el)) continue
      const by = top - topOf(el)
      if (Math.min(top - by, top) >= innerHeight || Math.max(top - by, top) <= -innerHeight) continue
      moves.push([el, by])
    }
    for (const [el, by] of moves) {
      for (const each of el === active ? [el, grip, add] : [el]) glide(each, by)
    }
  }
  /** Measures only blocks near the viewport (plus any lifted blocks): avoids querying thousands of off-screen blocks. */
  const tops = (extra?: HTMLElement[]): Map<HTMLElement, number> => {
    const view = scroll.getBoundingClientRect()
    const band = new DOMRect(view.left, view.top - innerHeight, view.width, view.height + 2 * innerHeight)
    const map = new Map<HTMLElement, number>()
    for (const b of blocksInView(docEl, band)) map.set(b, topOf(b))
    if (extra) for (const b of extra) if (b.isConnected && !map.has(b)) map.set(b, topOf(b))
    return map
  }

  const begin = (blk: HTMLElement, startY: number): boolean => {
    const lifted = lift(blk)
    if (!lifted) return false
    drag = {
      ...lifted,
      startY,
      startScroll: scroll.scrollTop,
      maxScroll: scroll.scrollHeight - scroll.clientHeight,
      target: -1,
      frame: 0
    }
    for (const el of lifted.moved) el.classList.add('moving')
    grip.classList.add('held')
    grip.hidden = false
    add.hidden = true
    follow()
    return true
  }

  const end = (drop: boolean): void => {
    press = null
    const d = drag
    drag = null
    if (d) {
      cancelAnimationFrame(d.frame)
      const before = tops(d.moved)
      const lifted = topOf(d.moved[0])
      for (const el of [...d.moved, grip]) el.style.translate = ''
      for (const el of d.moved) el.classList.remove('moving')
      line.hide()
      grip.classList.remove('held')
      const placed = drop && d.target >= 0 && d.target !== d.home ? land(d, d.target, before, lifted, false) : null
      slide(before, placed ?? d.moved[0])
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
  // A held key repeats faster than a huge file can be drawn. Repeats sent while a move was being
  // made are dropped, so the block stops when the key is let go.
  let stepped = 0
  let late = false
  window.addEventListener('keydown', (event) => {
    late = event.repeat && event.timeStamp < stepped
    if (!drag) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
    }
    end(false)
  }, true)

  return {
    cancel: () => end(false),
    step(blk, direction) {
      const order = blocks().filter(shown)
      const last = direction === 'up' ? (o.topIsFixed() ? 1 : 0) : order.length - 1
      if (drag || late || order.indexOf(blk) === last) return null
      const lifted = lift(blk)
      if (!lifted) return null
      const before = tops(lifted.moved)
      const top = topOf(lifted.moved[0])
      const by = direction === 'up' ? -1 : 1
      let placed: HTMLElement | null = null
      let tries = 0
      // Where it would join the list beside it, or be swallowed, it goes on to the next place.
      const level = lifted.moved[0].classList.contains('folded') ? levelOf(lifted.moved[0]) : 0
      for (let to = lifted.home + by; !placed && tries < MAX_TRIES && to >= 0 && to <= lifted.rest.length; to += by) {
        // A folded section stays in its chapter: it does not step over a heading above its own level.
        const passed = levelOf(lifted.rest[by < 0 ? to : to - 1])
        if (passed > 0 && passed < level) break
        if (!fits(lifted, to)) continue
        tries++
        placed = land(lifted, to, before, top, true)
      }
      if (!placed && tries > 0) o.refused()
      slide(before, placed ?? lifted.moved[0])
      place()
      requestAnimationFrame(() => { stepped = performance.now() })
      return placed
    }
  }
}
