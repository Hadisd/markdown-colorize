// The Fold all button: it folds every section or, once something is folded, opens them all.
import { countBefore, previousBlock, shownBlocks } from './blocks'
import { icon } from './icon'

const FOLD_ICONS = {
  fold: icon('<path d="M4.5 2.5 8 6l3.5-3.5M4.5 13.5 8 10l3.5 3.5"/>'),
  unfold: icon('<path d="M4.5 6 8 2.5 11.5 6M4.5 10 8 13.5l3.5-3.5"/>')
}

export function mountFoldAll(o: { button: HTMLButtonElement; scroll: HTMLElement; docEl: HTMLElement; setAll: (fold: boolean) => void }): {
  /** The page's folds changed: the button shows what it can do next. */
  update(state: { folded: boolean; foldable: boolean }): void
} {
  const { button, scroll, docEl } = o
  let next: 'fold' | 'unfold' | '' = ''
  button.addEventListener('click', () => {
    // Keep the place you are reading: the block at the top, or after Fold all the heading it is under.
    const top = scroll.getBoundingClientRect().top
    const list = shownBlocks(docEl)
    const anchor = list[countBefore(list, (b) => b.getBoundingClientRect().bottom > top)]
    const offset = anchor ? anchor.getBoundingClientRect().top - top : 0
    o.setAll(next === 'fold')
    let target: Element | null = anchor ?? null
    while (target?.classList.contains('fold-hidden')) target = previousBlock(target)
    if (target) {
      const moved = target === anchor ? offset : 0
      scroll.scrollTop += target.getBoundingClientRect().top - top - moved
    }
  })
  return {
    update({ folded, foldable }) {
      button.hidden = !foldable && !folded
      const now = folded ? 'unfold' : 'fold'
      if (now === next) return
      next = now
      button.innerHTML = FOLD_ICONS[next]
      button.title = next === 'fold' ? 'Fold all sections' : 'Unfold all sections'
      button.setAttribute('aria-label', button.title)
    }
  }
}
