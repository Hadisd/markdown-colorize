// Clicks on the page: a block opens with the cursor where it was clicked, a table cell in its place, and the empty
// space under the text starts a new block.
import { blockNear } from './blocks'
import type { ClickLocation, StartEdit } from './blockEditing'
import { partAtPoint, textEnd } from './partialEdit'
import { caretAtPoint, sourceOffsetAt } from './sourceOffset'
import type { mountTableEditing } from './tableEdit'
import type { View } from './view'

/** A press that moves further than this many pixels is a drag, not a click. */
const CLICK_SLOP = 4

export function mountClicks(view: View, o: {
  tables: ReturnType<typeof mountTableEditing>
  startEdit: StartEdit
  /** Closes what was waiting for the mouse button's release. */
  release: () => void
}) {
  const { scroll, docEl, canEdit, file, blockAt } = view
  const { changedInPlace } = view.page

  // Store source positions before focusout can close the editor and move the clicked row.
  const locateClick = (blk: HTMLElement, target: HTMLElement, x: number, y: number, place?: 'start' | 'end'): ClickLocation => {
    const { from, to } = o.tables.sourceRange(blk)
    const { top } = blk.getBoundingClientRect()
    const snapshot = file.editing ? file.before : file.text
    const raw = snapshot.slice(from, to)
    const hit = place === undefined ? partAtPoint(blk, target, raw, x, y) : undefined
    const resize = file.editing && { from: file.editing.editFrom, old: file.editing.originalLength, next: file.editing.originalLength + file.grown() }
    const rebase = (at: number): number => {
      if (file.editing?.el !== blk) return at + file.shiftOf(blk)
      if (!resize || at < resize.from) return at
      if (at >= resize.from + resize.old) return at + resize.next - resize.old
      return resize.from + Math.min(at - resize.from, resize.next)
    }
    if (hit) {
      const at = rebase(from + hit.from)
      return { at, top, part: { ...hit, from: at, cursor: rebase(from + hit.from + hit.cursor) - at } }
    }
    if (place) return { top, at: rebase(from + (place === 'start' ? 0 : raw.length)) }
    const offset = sourceOffsetAt(blk, raw, x, y)
    const line = offset === undefined ? undefined : caretAtPoint(x, y)?.getBoundingClientRect()
    return {
      top,
      at: rebase(from + (offset ?? textEnd(raw))),
      line: line?.height ? line.top + line.height / 2 : undefined
    }
  }

  /** Beside the blocks: the page's margins, and the space between two blocks. */
  const isEmptySpace = (target: HTMLElement): boolean => target === scroll || target === docEl || target.parentElement === docEl
  let pressed: { blk: HTMLElement | null; location?: ClickLocation; x: number; y: number } | null = null
  scroll.addEventListener(
    'mousedown',
    (event) => {
      const target = event.target as HTMLElement
      if (event.button !== 0 || !canEdit || file.editing?.host.contains(target) ||
          target.closest('a, button, [data-href], .copy, .anchor, summary, input, select, textarea, [contenteditable]')) {
        pressed = null
        return
      }
      const blk = target.closest<HTMLElement>('.blk')
      if (!blk && (file.editing || o.tables.busy())) {
        pressed = null // a click on empty space only leaves what is being edited
        return
      }
      const near = !blk && isEmptySpace(target) ? blockNear(docEl, event.clientX, event.clientY) : null
      const block = blk ?? near?.blk ?? null
      pressed = {
        blk: block,
        location: block ? locateClick(block, target, near?.caretX ?? event.clientX, event.clientY, near?.place) : undefined,
        x: event.clientX,
        y: event.clientY
      }
    },
    true
  )
  scroll.addEventListener('mouseup', (event) => {
    const p = pressed
    pressed = null
    if (!p || !canEdit) {
      return
    }
    const target = event.target as HTMLElement
    let cell = target.closest<HTMLElement>('td, th')
    const nth = cell && p.blk ? Array.from(p.blk.querySelectorAll('td, th')).indexOf(cell) : -1
    o.release()
    if (p.blk && !p.blk.isConnected && p.location) {
      // Closing the other block drew this one again.
      p.blk = blockAt(p.location.at, true) ?? p.blk
      cell = p.blk.querySelectorAll<HTMLElement>('td, th')[nth] ?? null
    }
    if (Math.abs(event.clientX - p.x) > CLICK_SLOP || Math.abs(event.clientY - p.y) > CLICK_SLOP) {
      return // a drag to select text
    }
    if (!window.getSelection()?.isCollapsed) {
      return
    }
    if (!p.blk) {
      // The empty space below the text: start a new block at the end of the file.
      if (isEmptySpace(target)) {
        o.startEdit(null)
      }
      return
    }
    if (cell && p.blk.contains(cell) && o.tables.start(cell)) {
      changedInPlace(p.blk)
      return // a table cell is edited in place
    }
    o.startEdit(p.blk, p.location)
  })
  docEl.addEventListener('contextmenu', (event) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>('td, th')
    if (cell && !file.editing && o.tables.menu(cell, event.clientX, event.clientY)) {
      changedInPlace(cell.closest('.blk'))
      event.preventDefault()
    }
  })

  return {
    /** Forgets a press: the page was drawn again under it. */
    cancel: (): void => { pressed = null }
  }
}
