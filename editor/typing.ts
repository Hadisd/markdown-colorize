// Typing, erasing, cutting and pasting on the page while nothing is open: the block it is for is opened, and the browser then does
// what the key does at the cursor there, as it would have if the block had been open already.
import { blocksInView } from './blocks'

/** Whether the key puts a character in a text. On some keyboards AltGr, which reads as Ctrl+Alt, is part of that. */
const writes = (event: KeyboardEvent): boolean =>
  (event.key.length === 1 || event.key === 'Dead') &&
  (!(event.ctrlKey || event.metaKey || event.altKey) || event.getModifierState('AltGraph'))

export function mountTyping(o: {
  scroll: HTMLElement
  docEl: HTMLElement
  /** Whether `blk` is ordinary text: typing never starts by itself in a picture, code or raw HTML. */
  isText: (blk: HTMLElement) => boolean
  /** Whether something is being edited, or nothing can be. */
  busy: () => boolean
  /** The block that was left last. */
  last: () => HTMLElement | undefined
  /** Opens `blk` with the cursor where typing goes on. */
  open: (blk: HTMLElement, erase: boolean) => void
  /** Takes out the selected text and leaves the cursor in its place; with `erase`, nothing is typed there. Gives
   *  its Markdown, or null when it cannot be taken out. */
  takeOut: (erase: boolean) => string | null
  /** Puts `text` in `blk`, or in place of what is selected. */
  paste: (text: string, blk: HTMLElement | null) => void
  /** There is no telling where to paste. */
  nowhere: () => void
}): void {
  const { scroll, docEl } = o
  /** With no block in focus: the one left last if it can be seen, else the first text that ends in view. Nothing
   *  is erased there, where no cursor has been. */
  const target = (erase: boolean): HTMLElement | undefined => {
    const view = scroll.getBoundingClientRect()
    const seen = blocksInView(docEl, view)
    const last = o.last()
    if (last && seen.includes(last)) return last
    if (erase) return undefined
    const text = seen.filter(o.isText)
    return text.find((b) => {
      const { bottom } = b.getBoundingClientRect()
      return bottom >= view.top + 24 && bottom <= view.bottom
    }) ?? text[0]
  }
  /** The block an event is for, null for the page; undefined when it is for something else on it: links and
   *  buttons, menus and text fields have their own use for keys. */
  const blockFor = (event: Event): HTMLElement | null | undefined => {
    const on = document.activeElement // the target of a cut or a paste is where the selection is
    if (event.defaultPrevented || o.busy() || !(on instanceof HTMLElement)) return undefined
    if (on.classList.contains('blk')) return on
    return on.closest('#doc, input, textarea, select, [contenteditable], [role=menu]') ? undefined : null
  }
  const isSelected = (): boolean => getSelection()?.isCollapsed === false
  document.addEventListener('keydown', (event) => {
    const erase = (event.key === 'Backspace' || event.key === 'Delete') && !event.altKey
    const blk = erase || writes(event) ? blockFor(event) : undefined
    if (blk === undefined) return
    const selected = isSelected()
    if (event.key === ' ' && (!blk || selected)) return // scrolls the page, or presses a button
    if (selected) {
      if (erase) event.preventDefault()
      o.takeOut(erase)
      return
    }
    const to = blk ?? target(erase)
    if (to) o.open(to, erase)
  })
  document.addEventListener('cut', (event) => {
    if (blockFor(event) === undefined || !isSelected()) return
    event.preventDefault()
    const markdown = o.takeOut(true)
    if (markdown !== null) event.clipboardData?.setData('text/plain', markdown)
  })
  document.addEventListener('paste', (event) => {
    const text = event.clipboardData?.getData('text/plain') ?? ''
    const blk = text === '' ? undefined : blockFor(event)
    if (blk === undefined) return
    event.preventDefault()
    const to = isSelected() ? null : blk ?? target(true) ?? docEl.querySelector<HTMLElement>('.blk-empty')
    if (to || isSelected()) o.paste(text, to)
    else o.nowhere()
  })
}
