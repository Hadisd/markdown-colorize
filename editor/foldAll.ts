// The Fold all button: it folds every section or, once something is folded, opens them all.
import { icon } from './icon'

const FOLD_ICONS = {
  fold: icon('<path d="M4.5 2.5 8 6l3.5-3.5M4.5 13.5 8 10l3.5 3.5"/>'),
  unfold: icon('<path d="M4.5 6 8 2.5 11.5 6M4.5 10 8 13.5l3.5-3.5"/>')
}

export function mountFoldAll({ button, setAll }: { button: HTMLButtonElement; setAll: (fold: boolean) => void }): {
  /** The page's folds changed: the button shows what it can do next. */
  update(state: { folded: boolean; foldable: boolean }): void
} {
  let next: 'fold' | 'unfold' | '' = ''
  button.addEventListener('click', () => setAll(next === 'fold'))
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
