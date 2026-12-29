// Folding: a chevron beside a heading hides the blocks under it, down to the next heading of the
// same or a higher level. The page is a flat list of blocks (one per heading, paragraph, list...),
// so a fold only marks blocks hidden; nothing is moved or drawn again.
import { blocksOf, previousBlock } from './blocks'
import { icon } from './icon'
import { refolded } from './inView'
import { keepIds, type KeptAt } from './keptIds'

/**
 * For each block: hidden (inside a folded section) and, for a heading, whether it has anything
 * to fold. `depths[i]` is the block's heading level, or 0 for any other block.
 */
export function foldLayout(depths: number[], folded: boolean[]): { hidden: boolean[]; empty: boolean[] } {
  const hidden = depths.map(() => false)
  const empty = depths.map((d, i) => d > 0 && !(i + 1 < depths.length && (depths[i + 1] === 0 || depths[i + 1] > d)))
  let until = 0 // while > 0: hiding, up to the next heading of this level or higher
  depths.forEach((d, i) => {
    if (until > 0 && d > 0 && d <= until) until = 0
    if (until > 0) hidden[i] = true
    else if (d > 0 && folded[i] && !empty[i]) until = d
  })
  return { hidden, empty }
}

/** The heading a block shows, if it is one the outline lists (it has a # anchor). */
const headingOf = (blk: Element): HTMLElement | null => {
  const h = blk.firstElementChild
  if (!(h instanceof HTMLElement)) return null
  const tag = h.tagName
  if (tag.length !== 2 || tag.charCodeAt(0) !== 72) return null
  const level = tag.charCodeAt(1) - 48
  if (level < 1 || level > 6) return null
  const first = h.firstElementChild
  if (first?.tagName === 'A' && first.classList.contains('anchor')) return h
  const second = first?.nextElementSibling
  if (second?.tagName === 'A' && second.classList.contains('anchor')) return h
  return h.querySelector(':scope > a.anchor') ? h : null
}
/** A heading's level, 0 for any other block. */
export const levelOf = (blk: Element | undefined): number => Number((blk && headingOf(blk))?.tagName[1] ?? 0)

const label = (button: HTMLElement, isFolded: boolean): void => {
  const text = isFolded ? 'Unfold section' : 'Fold section'
  button.setAttribute('aria-expanded', String(!isFolded))
  button.setAttribute('aria-label', text)
  button.title = text
}

/** What is known of a block: its heading, read from the element `first`, and the classes it has now. */
type Known = { first: Element | null; depth: number; id: string; button: HTMLElement | null; hidden: boolean; folded: boolean; empty: boolean }

export function mountFolding(options: {
  docEl: HTMLElement
  /** Where the folds of this document are kept between visits, once that is known. */
  storage: KeptAt
  /** After any fold or unfold, and when the headings change: for the Fold all button. */
  onChange?: (state: { folded: boolean; foldable: boolean }) => void
}): {
  /** Blocks came or went: folds them again. A redraw calls it before putting the scroll position back. */
  refresh(): void
  /** Opens the folded sections that hide `node`. */
  reveal(node: Node | null | undefined): void
  /** Whether `blk` is a heading whose section is folded. */
  isFolded(blk: Element | null | undefined): boolean
  /** Folds the section under `blk`, a heading block. */
  fold(blk: Element | null | undefined): void
  /** Folds every heading that has something under it, or opens every fold. */
  setAll(fold: boolean): void
} {
  const { docEl } = options
  const chevron = document.createElement('button') // copied for each heading
  chevron.type = 'button'
  chevron.className = 'fold'
  chevron.tabIndex = -1 // the keyboard folds with ← and → on the heading
  chevron.innerHTML = icon('<path d="M4 6l4 4 4-4"/>')

  const known = new WeakMap<Element, Known>()
  /** The block's heading, read again only when its content was replaced. */
  const info = (blk: HTMLElement): Known => {
    const first = blk.firstElementChild
    const was = known.get(blk)
    // A heading being edited shows an editor in place of its heading: it keeps the level and id it had.
    if (was && (was.first === first || blk.classList.contains('editing'))) return was
    const h = headingOf(blk)
    const now: Known = { hidden: false, folded: false, empty: false, ...was, first, depth: h ? Number(h.tagName[1]) : 0, id: h?.id ?? '', button: null }
    if (h) {
      now.button = h.querySelector<HTMLElement>(':scope > button.fold')
      if (!now.button) h.prepend((now.button = chevron.cloneNode(true) as HTMLElement))
      label(now.button, now.folded)
    }
    known.set(blk, now)
    return now
  }

  const apply = (): void => {
    const list = blocksOf(docEl)
    const n = list.length
    const heads = new Array<Known>(n)
    const depths = new Array<number>(n)
    const isFoldedIn = new Array<boolean>(n)
    for (let i = 0; i < n; i++) {
      const h = info(list[i])
      heads[i] = h
      depths[i] = h.depth
      isFoldedIn[i] = h.depth > 0 && folded.has(h.id)
    }
    const { hidden, empty } = foldLayout(depths, isFoldedIn)
    let anyHidden = false
    let anyFolded = false
    let foldable = false
    const parts = new Set<HTMLElement>()
    for (let i = 0; i < n; i++) {
      const blk = list[i]
      const head = heads[i]
      const isEmpty = head.depth > 0 && empty[i]
      const isFolded = isFoldedIn[i] && !empty[i]
      // Most blocks stay as they are, and a long file has thousands: only what changed is written.
      if (hidden[i] !== head.hidden) {
        blk.classList.toggle('fold-hidden', (head.hidden = hidden[i]))
        parts.add(blk.parentElement!)
      }
      if (isEmpty !== head.empty) blk.classList.toggle('fold-empty', (head.empty = isEmpty))
      if (isFolded !== head.folded) {
        blk.classList.toggle('folded', (head.folded = isFolded))
        if (head.button) label(head.button, isFolded)
      }
      anyHidden ||= hidden[i]
      anyFolded ||= isFolded
      foldable ||= head.depth > 0 && !empty[i]
    }
    // Tab reaches the page through one block: never one folded out of sight.
    const stop = anyHidden ? docEl.querySelector<HTMLElement>('.blk.fold-hidden[tabindex="0"]') : null
    if (stop) {
      stop.setAttribute('tabindex', '-1')
      let up = previousBlock(stop)
      while (up?.classList.contains('fold-hidden')) up = previousBlock(up)
      ;(up ?? docEl.querySelector('.blk:not(.fold-hidden)'))?.setAttribute('tabindex', '0')
    }
    if (parts.size > 0) refolded(docEl, parts)
    options.onChange?.({ folded: anyFolded, foldable })
  }

  const kept = keepIds({ storage: options.storage, shown: () => blocksOf(docEl).map((b) => info(b).id), apply })
  const folded = kept.ids

  const set = (blk: Element | null | undefined, fold: boolean): void => {
    if (!(blk instanceof HTMLElement)) return
    const { depth, id } = info(blk)
    if (depth === 0 || !id || folded.has(id) === fold) return
    if (fold) folded.add(id)
    else folded.delete(id)
    kept.changed()
  }

  docEl.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest('button.fold')
    if (!button) return
    event.preventDefault()
    const blk = button.closest('.blk')
    set(blk, !blk?.classList.contains('folded'))
  })
  docEl.addEventListener('keydown', (event) => {
    const blk = event.target as HTMLElement
    if (!blk.classList?.contains('blk') || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    if (!headingOf(blk) || blk.classList.contains('fold-empty')) return
    event.preventDefault()
    set(blk, event.key === 'ArrowLeft')
  })

  return {
    reveal(node) {
      const start = node instanceof Element ? node : node?.parentElement
      const blk = start?.closest<HTMLElement>('.blk')
      if (!blk?.classList.contains('fold-hidden')) return
      // Walk up: the nearest heading above of a lower level than the last one met may hide it.
      let limit = info(blk).depth || 7
      let changed = false
      for (let b = previousBlock(blk); b && limit > 1; b = previousBlock(b)) {
        const { depth, id } = info(b)
        if (depth > 0 && depth < limit) {
          limit = depth
          if (folded.delete(id)) changed = true
        }
      }
      if (changed) kept.changed()
    },
    refresh: apply,
    isFolded: (blk) => blk instanceof HTMLElement && blk.classList.contains('folded'),
    fold: (blk) => set(blk, true),
    setAll(fold) {
      folded.clear()
      if (fold) {
        const heads = blocksOf(docEl).map(info).filter((h) => h.depth > 0 && h.id)
        if (heads.length > 0) {
          // A file's one title (its only heading of the top level) stays open: folded, it would hide
          // the whole file behind one line. Its sections fold instead.
          let top = 7
          for (const h of heads) if (h.depth < top) top = h.depth
          let titleCount = 0
          let soleTitle: Known | null = null
          for (const h of heads) {
            if (h.depth === top) {
              titleCount++
              soleTitle = h
            }
          }
          for (const h of heads) if (!(titleCount === 1 && h === soleTitle)) folded.add(h.id)
        }
      }
      kept.changed()
    }
  }
}
