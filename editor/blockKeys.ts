// The keyboard on the page: Tab reaches it, arrows move between blocks, Enter edits the one in focus.
import { shownBeside, shownBlocks } from './blocks'
import { jump } from './inView'

export function mountBlockKeys(o: {
  docEl: HTMLElement
  canEdit: boolean
  /** Whether `blk` can be moved and have a block added beside it. */
  canMove: (blk: HTMLElement) => boolean
  edit: (blk: HTMLElement) => void
  move: (blk: HTMLElement, direction: 'up' | 'down') => void
  /** Opens the menu of blocks to add. */
  add: (blk: HTMLElement) => void
}): void {
  const { docEl } = o
  docEl.addEventListener('focusin', (event) => {
    const t = event.target as HTMLElement
    if (t.classList?.contains('blk')) {
      docEl.querySelectorAll('.blk[tabindex="0"]').forEach((b) => b.setAttribute('tabindex', '-1'))
      t.setAttribute('tabindex', '0')
    }
  })
  docEl.addEventListener('keydown', (event) => {
    const blk = event.target as HTMLElement
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      if (blk.classList?.contains('blk') && o.canMove(blk)) {
        event.preventDefault()
        o.move(blk, event.key === 'ArrowUp' ? 'up' : 'down')
      }
      return
    }
    if (!blk.classList?.contains('blk') || event.ctrlKey || event.metaKey || event.altKey) {
      return // keys typed inside an editor or a link are not ours
    }
    const go = (to: HTMLElement | null | undefined): void => {
      if (to) {
        event.preventDefault()
        to.focus()
        jump(to, () => to.scrollIntoView({ block: 'nearest' }))
      }
    }
    if (event.key === 'Enter' && event.shiftKey && o.canMove(blk)) {
      event.preventDefault()
      o.add(blk)
    } else if (event.key === 'ArrowDown') {
      go(shownBeside(blk, 'down'))
    } else if (event.key === 'ArrowUp') {
      go(shownBeside(blk, 'up'))
    } else if (event.key === 'Home') {
      go(shownBlocks(docEl)[0])
    } else if (event.key === 'End') {
      go(shownBlocks(docEl).at(-1))
    } else if ((event.key === 'Enter' || event.key === 'F2') && o.canEdit) {
      event.preventDefault()
      o.edit(blk)
    } else if (event.key === 'Escape') {
      blk.blur() // the first Esc left the editor; this one leaves the block
    }
  })
}
