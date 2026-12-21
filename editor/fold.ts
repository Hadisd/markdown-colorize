// Folding: a chevron beside a heading hides the blocks under it, down to the next heading of the
// same or a higher level. The page is a flat list of blocks (one per heading, paragraph, list...),
// so a fold only marks blocks hidden; nothing is moved or drawn again.
import { icon } from './icon'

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

type Store = { get(key: string): Promise<unknown>; set(key: string, value: { ids: string[] }): Promise<unknown> }

const CHEVRON = icon('<path d="M4 6l4 4 4-4"/>')

/** The heading a block shows, if it is one the outline lists (it has a # anchor). */
const headingOf = (blk: Element): HTMLElement | null => {
  const h = blk.firstElementChild
  return h instanceof HTMLElement && /^H[1-6]$/.test(h.tagName) && h.querySelector(':scope > a.anchor') ? h : null
}

export function mountFolding(options: {
  docEl: HTMLElement
  /** Where the folds of this document are kept between visits, once that is known. */
  storage: Promise<{ store: Store; key: string } | null>
  /** After any fold or unfold, and when the headings change: for the Fold all button. */
  onChange?: (state: { folded: boolean; foldable: boolean }) => void
}): {
  /** Marks the blocks on the page now; a redraw calls it before putting the scroll position back. */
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
  const folded = new Set<string>()
  let saved: { store: Store; key: string } | null = null
  let touched = false // folded or opened here before the saved folds arrived: those do not override it

  const blocks = (): HTMLElement[] => Array.from(docEl.children).filter((c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('blk'))
  // A heading being edited shows an editor in place of its heading: it keeps the level and id it had.
  const info = (blk: HTMLElement): { depth: number; id: string } => {
    const h = headingOf(blk)
    if (h) {
      blk.dataset.foldDepth = h.tagName[1]
      blk.dataset.foldId = h.id
    } else if (!blk.classList.contains('editing')) {
      delete blk.dataset.foldDepth
      delete blk.dataset.foldId
    }
    return { depth: Number(blk.dataset.foldDepth ?? 0), id: blk.dataset.foldId ?? '' }
  }

  const apply = (): void => {
    const list = blocks()
    const heads = list.map(info)
    const { hidden, empty } = foldLayout(heads.map((h) => h.depth), heads.map((h) => h.depth > 0 && folded.has(h.id)))
    let anyFolded = false
    let foldable = false
    list.forEach((blk, i) => {
      const { depth, id } = heads[i]
      const isFolded = depth > 0 && folded.has(id) && !empty[i]
      blk.classList.toggle('fold-hidden', hidden[i])
      blk.classList.toggle('folded', isFolded)
      blk.classList.toggle('fold-empty', depth > 0 && empty[i])
      anyFolded ||= isFolded
      foldable ||= depth > 0 && !empty[i]
      const h = headingOf(blk)
      if (!h) return
      let button = h.querySelector<HTMLButtonElement>(':scope > button.fold')
      if (!button) {
        button = document.createElement('button')
        button.type = 'button'
        button.className = 'fold'
        button.tabIndex = -1 // the keyboard folds with ← and → on the heading
        button.innerHTML = CHEVRON
        h.prepend(button)
      }
      button.setAttribute('aria-expanded', String(!isFolded))
      button.setAttribute('aria-label', isFolded ? 'Unfold section' : 'Fold section')
      button.title = isFolded ? 'Unfold section' : 'Fold section'
    })
    // Tab reaches the page through one block: never one folded out of sight.
    const stop = docEl.querySelector<HTMLElement>('.blk.fold-hidden[tabindex="0"]')
    if (stop) {
      stop.setAttribute('tabindex', '-1')
      let up = stop.previousElementSibling
      while (up && (!up.classList.contains('blk') || up.classList.contains('fold-hidden'))) up = up.previousElementSibling
      ;(up ?? docEl.querySelector('.blk:not(.fold-hidden)'))?.setAttribute('tabindex', '0')
    }
    options.onChange?.({ folded: anyFolded, foldable })
  }

  const save = (): void => {
    if (!saved) return
    // Only headings still on the page: a renamed heading's old fold is dropped.
    const ids = [...folded].filter((id) => blocks().some((b) => b.dataset.foldId === id))
    saved.store.set(saved.key, { ids }).catch(() => {
      // The fold still applies in this tab; it just is not kept.
    })
  }

  const set = (blk: Element | null | undefined, fold: boolean): void => {
    if (!(blk instanceof HTMLElement)) return
    const { depth, id } = info(blk)
    if (depth === 0 || !id || folded.has(id) === fold) return
    touched = true
    if (fold) folded.add(id)
    else folded.delete(id)
    apply()
    save()
  }

  // Blocks come and go on every redraw and edit: fold them again as they arrive.
  const changes = new MutationObserver(apply)
  changes.observe(docEl, { childList: true })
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

  void options.storage.then(async (where) => {
    if (!where) return
    try {
      const value = (await where.store.get(where.key)) as { ids?: unknown } | null | undefined
      if (!touched && Array.isArray(value?.ids)) {
        for (const id of value.ids) if (typeof id === 'string') folded.add(id)
      }
    } catch {
      // Storage unavailable: folds last as long as the tab.
    }
    saved = where
    apply()
  })

  return {
    reveal(node) {
      const start = node instanceof Element ? node : node?.parentElement
      const blk = start?.closest<HTMLElement>('.blk')
      if (!blk?.classList.contains('fold-hidden')) return
      // Walk up: the nearest heading above of a lower level than the last one met may hide it.
      let limit = info(blk).depth || 7
      let changed = false
      for (let b = blk.previousElementSibling; b && limit > 1; b = b.previousElementSibling) {
        if (!(b instanceof HTMLElement) || !b.classList.contains('blk')) continue
        const { depth, id } = info(b)
        if (depth > 0 && depth < limit) {
          limit = depth
          if (folded.delete(id)) changed = true
        }
      }
      if (changed) {
        touched = true
        apply()
        save()
      }
    },
    refresh() {
      changes.takeRecords() // seen here: not a second time for the same redraw
      apply()
    },
    isFolded: (blk) => blk instanceof HTMLElement && blk.classList.contains('folded'),
    fold: (blk) => set(blk, true),
    setAll(fold) {
      touched = true
      folded.clear()
      if (fold) {
        const heads = blocks().map(info).filter((h) => h.depth > 0 && h.id)
        // A file's one title (its only heading of the top level) stays open: folded, it would hide
        // the whole file behind one line. Its sections fold instead.
        const top = Math.min(...heads.map((h) => h.depth))
        const titles = heads.filter((h) => h.depth === top)
        for (const h of heads) if (!(titles.length === 1 && h === titles[0])) folded.add(h.id)
      }
      apply()
      save()
    }
  }
}
