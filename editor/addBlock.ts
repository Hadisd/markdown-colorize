// Adding a block: the + beside the grip opens a menu of kinds of block, and the one picked is put
// under the active block (above it with Alt). While a list is edited it adds an item there.
import { icon } from './icon'
import { openMenu, type Menu } from './menu'

type Kind = { label: string; text: string; /** The cursor, from the start of `text`; its end if not given. */ cursor?: number; table?: boolean }

export const KINDS: Kind[] = [
  { label: 'Text', text: '' },
  { label: 'Heading', text: '## ' },
  { label: 'List', text: '- ' },
  { label: 'Task list', text: '- [ ] ' },
  { label: 'Table', text: '|  |  |\n| --- | --- |\n|  |  |', table: true },
  { label: 'Code block', text: '```\n\n```', cursor: 4 },
  { label: 'Quote', text: '> ' },
  { label: 'Callout', text: '> [!NOTE]\n> ' }
]

/** The blank line a block put at the end of `text` needs before it. */
const gapAfter = (text: string): string => (text === '' || text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n')

/** The line breaks that set off a new block put at `at`, before and after it. */
export function gapsAt(text: string, at: number): { prefix: string; suffix: string } {
  const rest = text.slice(at)
  const suffix = rest.trim() === '' || /^\n[ \t]*\n/.test(rest) ? '' : rest.startsWith('\n') ? '\n' : '\n\n'
  return { prefix: gapAfter(text.slice(0, at)), suffix }
}

export function mountBlockAdding(o: {
  /** The block the + is for, if there is one. */
  active: () => HTMLElement | null
  /** Adds an item to the list being edited, under the one with the cursor or above it. False when there is none. */
  addItem: (above: boolean) => boolean
  /** Closes whatever is being edited and gives the place for a new block under (or above) `blk`. */
  begin: (blk: HTMLElement, above: boolean) => number
  add: (at: number, kind: Kind) => void
  /** The menu was closed without a pick. */
  cancelled: (at: number) => void
}): {
  button: HTMLButtonElement
  /** Opens the menu for `blk`. */
  open(blk: HTMLElement, above?: boolean): void
  close(): void
} {
  const button = document.createElement('button')
  button.type = 'button'
  button.id = 'add-block'
  button.tabIndex = -1 // the keyboard has Shift+Enter
  button.innerHTML = icon('<path d="M8 3.5v9M3.5 8h9"/>')
  button.hidden = true

  let menu: Menu | null = null
  const close = (): void => {
    menu?.close()
    menu = null
  }

  const open = (blk: HTMLElement, above = false): void => {
    close()
    const mark = (button.hidden ? blk : button).getBoundingClientRect()
    const at = o.begin(blk, above)
    menu = openMenu({
      label: above ? 'Add a block above' : 'Add a block below',
      items: KINDS.map((kind) => ({ label: kind.label, run: () => o.add(at, kind) })),
      at: (_width, height) => {
        const under = mark.top + Math.min(mark.height, 28) + 2
        return { x: mark.left, y: under + height > innerHeight - 4 ? mark.top - height - 2 : under }
      },
      cancelled: () => o.cancelled(at)
    })
    menu.focus()
  }

  button.addEventListener('mousedown', (event) => event.preventDefault()) // the block being edited stays open until the click
  button.addEventListener('click', (event) => {
    const blk = o.active()
    if (blk && !o.addItem(event.altKey)) open(blk, event.altKey)
  })
  return { button, open, close }
}
