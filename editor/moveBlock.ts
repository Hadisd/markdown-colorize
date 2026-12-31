// Moving a block: the block you clicked has a grip on its left. Dragging it moves the block's
// Markdown to another place in the file; a folded heading takes its whole section along. Alt with the
// up or down arrow moves it one place. While a list is edited all this is for one item of it (moveItem.ts).
import { blocksInView, blocksOf, countBefore, spanOf } from './blocks'
import { createDropLine, placeAt } from './dropLine'
import { levelOf } from './fold'
import { icon } from './icon'
import { slideFrom } from './slide'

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

/** What is being dragged. */
export type Dragged = {
  /** What follows the pointer. */
  moved: HTMLElement[]
  /** How far below its place it is to be, to be where the pointer took it: closing an editor can move it. */
  offset: number
  /** Shows where it would land with the pointer at `y`, and `x` pixels to the right of where it was picked up. */
  aim: (x: number, y: number) => void
  /** Puts it there, or back. `by` is how far below its place the pointer had it; gives how far the grip has to slide. */
  end: (drop: boolean, by: number) => number
}
/** The items of a list being edited: see moveItem.ts. */
type Items = {
  beside(): { el: HTMLElement; middle: number | null } | null
  step(direction: 'up' | 'down'): number | boolean | undefined
  lift(): Dragged | null
}

type Lifted = {
  /** The blocks being moved, and those that stay and can be seen, in page order. */
  moved: HTMLElement[]
  rest: HTMLElement[]
  /** How many of `rest` are above the moved blocks: dropping there changes nothing. */
  home: number
  range: Range
}
type Drag = Dragged & {
  startX: number
  startY: number
  startScroll: number
  maxScroll: number
  frame: number
}

// Every place a step tries renders the whole file. A block that swallows what follows it (a code fence
// left open) is refused everywhere, so a step gives up after this many.
const MAX_TRIES = 6
/** A tab this wide or less has a narrower grip (styles.ts). */
const NARROW_PX = 760

const EDGE = 56 // px from the top or bottom of the view where dragging scrolls it

/** What the grip and the + say they do. */
const TIPS = {
  block: ['Drag to move this block (or Alt+↑ and Alt+↓)', 'Add a block below (Shift+Enter), or above with Alt'],
  item: ['Drag to move this item (or Alt+↑ and Alt+↓). Press Esc first to move the whole list', 'Add an item below, or above with Alt']
}

const topOf = (el: Element): number => el.getBoundingClientRect().top
/** The middle of the first line of text in `el`, a block or an item. The marks of an open heading are above its text. */
export const firstLine = (el: HTMLElement): number => {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, (n) =>
    n.textContent?.trim() && !n.parentElement?.closest('.anchor, .copy, .cm-h-mark') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT)
  const text = walker.nextNode()
  const range = document.createRange()
  if (text) {
    range.setStart(text, 0)
    range.setEnd(text, 1)
  }
  const box = text ? range.getBoundingClientRect() : null
  return box?.height ? box.top + box.height / 2 : topOf(el) + 12
}

export function mountBlockMoving(o: {
  scroll: HTMLElement
  docEl: HTMLElement
  /** The block that was clicked (or has the focus), if it can be moved. */
  active: () => HTMLElement | null
  items: Items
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
  /** Moves the item of a list that has the cursor; see `onMoveItem` in src/live.ts. */
  stepItem(direction: 'up' | 'down'): boolean | undefined
} {
  const { scroll, docEl, add, items } = o
  const grip = document.createElement('button')
  grip.type = 'button'
  grip.id = 'grip'
  grip.tabIndex = -1
  grip.innerHTML = icon('<path d="M6 3.5h.01M10 3.5h.01M6 8h.01M10 8h.01M6 12.5h.01M10 12.5h.01" stroke-width="2.2"/>')
  grip.hidden = true
  const line = createDropLine(scroll, docEl)
  scroll.append(grip, add)

  let press: { blk: HTMLElement; x: number; y: number } | null = null
  let drag: Drag | null = null
  let x = 0
  let y = 0
  const blocks = (): HTMLElement[] => blocksOf(docEl)

  // ---- the grip follows the active block or item, and stays in view along a tall one
  let named: keyof typeof TIPS | undefined
  const nameFor = (kind: keyof typeof TIPS): void => {
    if (kind === named) return
    named = kind
    ;[grip, add].forEach((button, i) => {
      button.title = TIPS[kind][i]
      button.setAttribute('aria-label', TIPS[kind][i].split(/ \(|[,.] /)[0])
    })
    add.setAttribute('aria-haspopup', kind === 'block' ? 'menu' : 'false')
  }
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
      const item = items.beside()
      const el = item?.el ?? blk
      const view = scroll.getBoundingClientRect()
      const box = el.getBoundingClientRect()
      const left = docEl.getBoundingClientRect().left
      const padLeft = parseFloat(getComputedStyle(docEl).paddingLeft)
      // A block that was just moved is still sliding: beside where it will be.
      const sliding = parseFloat(getComputedStyle(el).translate.split(' ')[1] ?? '') || 0
      const lineMid = item?.middle ?? firstLine(el)
      // In a narrow tab a heading's fold chevron has this place; the grip is there while editing.
      const fold = blk.querySelector('button.fold')?.getBoundingClientRect()
      const wide = (!grip.hidden && grip.offsetWidth) || (innerWidth <= NARROW_PX ? 14 : 16)
      const hideForFold = !!fold?.width && fold.left < left + wide
      const top = Math.max(lineMid - sliding - 12, Math.min(view.top + 6, box.bottom - sliding - 26))
      const room = !fold?.width && padLeft >= 2 * wide
      nameFor(item ? 'item' : 'block')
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
  document.addEventListener('selectionchange', () => { if (items.beside()) place() }) // to another item

  // ---- dragging
  const follow = (): void => {
    if (!drag) return
    const d = drag
    const view = scroll.getBoundingClientRect()
    const near = y < view.top + EDGE ? (y - view.top - EDGE) / EDGE : y > view.bottom - EDGE ? (y - view.bottom + EDGE) / EDGE : 0
    // The block hanging below the page makes it taller: never scroll past its real end.
    if (near !== 0) scroll.scrollTop = Math.min(d.maxScroll, scroll.scrollTop + Math.max(-1, Math.min(1, near)) * 16)
    const by = y - d.startY + scroll.scrollTop - d.startScroll
    grip.style.translate = `0 ${by}px`
    for (const el of d.moved) el.style.translate = `0 ${by + d.offset}px`
    d.aim(x - d.startX, y)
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
      for (const each of el === active ? [el, grip, add] : [el]) slideFrom(each, by)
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

  const liftBlock = (blk: HTMLElement): Dragged | null => {
    const d = lift(blk)
    if (!d) return null
    let target = d.home
    return {
      moved: d.moved,
      offset: 0,
      aim(_x, y) {
        const lo = placeAt(d.rest, y)
        // The nearest place it may go; back where it was is always one.
        target = d.home
        for (let off = 0; off <= Math.abs(lo - d.home); off++) {
          const near = [lo - off, lo + off].find((t) => fits(d, t))
          if (near === undefined) continue
          target = near
          break
        }
        if (target !== d.home) line.show(d.rest, target)
        else line.hide()
      },
      end(drop, by) {
        line.hide()
        const before = tops(d.moved)
        for (const el of d.moved) before.set(el, before.get(el)! + by)
        const placed = drop && target !== d.home ? land(d, target, before, before.get(d.moved[0])!, false) : null
        slide(before, placed ?? d.moved[0])
        return 0 // the grip slid with the block
      }
    }
  }

  const begin = (blk: HTMLElement, startX: number, startY: number): boolean => {
    const dragged = items.lift() ?? liftBlock(blk)
    if (!dragged) return false
    drag = {
      ...dragged,
      startX,
      startY,
      startScroll: scroll.scrollTop,
      maxScroll: scroll.scrollHeight - scroll.clientHeight,
      frame: 0
    }
    for (const el of dragged.moved) el.classList.add('moving')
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
      const top = topOf(d.moved[0])
      for (const el of [...d.moved, grip]) el.style.translate = ''
      for (const el of d.moved) el.classList.remove('moving')
      grip.classList.remove('held')
      slideFrom(grip, d.end(drop, top - topOf(d.moved[0])))
    }
    place()
  }

  grip.addEventListener('mousedown', (event) => event.preventDefault()) // the block being edited keeps the focus
  grip.addEventListener('pointerdown', (event) => {
    const blk = event.button === 0 ? o.active() : null
    if (!blk) return
    press = { blk, x: event.clientX, y: event.clientY }
    grip.setPointerCapture(event.pointerId)
  })
  grip.addEventListener('pointermove', (event) => {
    x = event.clientX
    y = event.clientY
    if (!press || drag) return
    const aside = items.beside() ? x - press.x : 0 // moves an item in or out, but no block
    if (Math.hypot(aside, y - press.y) < 4) return
    if (!begin(press.blk, press.x, press.y)) end(false)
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
    },
    stepItem(direction) {
      if (drag || late) return true
      const moved = items.step(direction)
      if (typeof moved !== 'number') return moved
      for (const button of [grip, add]) slideFrom(button, moved)
      place()
      requestAnimationFrame(() => { stepped = performance.now() })
      return true
    }
  }
}
