// A small menu: the kinds of block to add (addBlock.ts), the rows and columns of a table (tableEdit.ts).
import { el } from './dom'

export type Menu = { node: HTMLElement; focus(): void; close(): void }

/** Shows a menu; the caller gives it the focus once it holds it, as the focus moving there can close what
 *  is being edited. Picking an item closes it, then runs the item. */
export function openMenu(o: {
  label: string
  items: { label: string; run: () => void; disabled?: boolean }[]
  /** The top left corner for a menu of this size; it is kept inside the window. */
  at: (width: number, height: number) => { x: number; y: number }
  /** Closed with Esc or Tab. */
  cancelled: () => void
  /** Closed because the focus went to `to`. */
  left?: (to: Node | null) => void
}): Menu {
  const node = el('div', { class: 'table-menu', role: 'menu', 'aria-label': o.label })
  let open = true
  const close = (): void => {
    open = false // first: the focus leaving the removed menu is not a second close
    node.remove()
  }
  const items: HTMLButtonElement[] = []
  for (const { label, run, disabled = false } of o.items) {
    const button = el('button', { type: 'button', role: 'menuitem' }, label)
    button.disabled = disabled
    button.addEventListener('mousedown', (event) => event.preventDefault())
    button.addEventListener('click', () => {
      close()
      run()
    })
    node.append(button)
    if (!disabled) items.push(button)
  }
  node.addEventListener('keydown', (event) => {
    const now = items.indexOf(document.activeElement as HTMLButtonElement)
    const last = items.length - 1
    const to = { ArrowDown: now === last ? 0 : now + 1, ArrowUp: now <= 0 ? last : now - 1, Home: 0, End: last }[event.key]
    if (to !== undefined) items[to]?.focus()
    else if (event.key === 'Escape' || event.key === 'Tab') {
      close()
      o.cancelled()
    } else return
    event.preventDefault()
  })
  node.addEventListener('focusout', (event) => {
    const to = event.relatedTarget as Node | null
    if (!open || node.contains(to) || !document.hasFocus()) return // leaving the window is not leaving the menu
    close()
    o.left?.(to)
  })
  document.body.append(node)
  const { width, height } = node.getBoundingClientRect()
  const { x, y } = o.at(width, height)
  node.style.left = `${Math.max(4, Math.min(x, innerWidth - width - 4))}px`
  node.style.top = `${Math.max(4, Math.min(y, innerHeight - height - 4))}px`
  return { node, focus: () => items[0]?.focus(), close }
}
