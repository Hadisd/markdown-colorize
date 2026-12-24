// The Undo and Redo buttons.
import { el } from './dom'
import { icon } from './icon'

export function mountHistoryButtons(o: { bar: HTMLElement; before: HTMLElement; hidden: boolean; step: (kind: 'undo' | 'redo') => void }): {
  update(history: { canUndo: boolean; canRedo: boolean }): void
} {
  // Curved arrows.
  const undo = el('button', { type: 'button', class: 'icon', title: 'Undo the last edit (Ctrl/Cmd+Z)', 'aria-label': 'Undo' })
  const redo = el('button', { type: 'button', class: 'icon', title: 'Redo (Ctrl/Cmd+Shift+Z)', 'aria-label': 'Redo' })
  undo.innerHTML = icon('<path d="M5.5 3 2.5 6l3 3M2.5 6H9a4.5 4.5 0 0 1 0 9H6"/>')
  redo.innerHTML = icon('<path d="M10.5 3l3 3-3 3M13.5 6H7a4.5 4.5 0 0 0 0 9h3"/>')
  undo.disabled = redo.disabled = true
  undo.hidden = redo.hidden = o.hidden
  o.bar.insertBefore(undo, o.before)
  o.bar.insertBefore(redo, o.before)
  undo.addEventListener('click', () => o.step('undo'))
  redo.addEventListener('click', () => o.step('redo'))
  return {
    update({ canUndo, canRedo }) {
      undo.disabled = !canUndo
      redo.disabled = !canRedo
    }
  }
}
