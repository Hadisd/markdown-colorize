// Tables edited in place. Click a cell and type: the cell shows its Markdown, and the table is
// written to the file as you go. Tab and Shift+Tab move between cells (Tab in the last cell adds a
// row), the up and down arrows move between rows, Enter or Esc leaves. A right-click (or Shift+F10)
// opens a menu to add or delete rows and columns, or to edit the whole table as Markdown. Everything
// between entering a table and leaving it is one undo step.
import { setSpan, shiftBlocksAfter, spanOf } from './blocks'
import { openMenu, type Menu } from './menu'
import { addColumn, addRow, cellText, deleteColumn, deleteRow, parseTable, serializeTable, setCell, type Table } from './table'

type Session = {
  blk: HTMLElement
  table: Table
  from: number
  length: number
  before: string
  row: number
  col: number
  /** The cell being typed in; the rest of the table is as the page shows it. */
  cell: HTMLElement | null
  /** Rows or columns came or went since the table was drawn. */
  reshaped: boolean
}

type TableEditing = {
  /** Starts editing `cell`; false when its table cannot be edited in place (the caller edits the block). */
  start(cell: HTMLElement): boolean
  /** Opens the row and column menu for `cell` at (x, y); false when it is not an editable table. */
  menu(cell: HTMLElement, x: number, y: number): boolean
  /** Writes what was typed as one undo step and shows the table again. */
  finish(): void
  /** Forgets the session without writing (the file changed somewhere else and the page was redrawn). */
  drop(): void
  /** The table being edited, where it is in the text now, and that text as it was before the session. */
  open(): { blk: HTMLElement; from: number; to: number; before: string } | null
  /** Another tool changed text outside the table: it now starts at `from`, in a file that was `before`. */
  movedTo(from: number, before: string): void
  /** A table is being edited. */
  busy(): boolean
  /** The cell being typed in. */
  cell(): HTMLElement | null
  /** The block's current source range, including any table edit still in progress. */
  sourceRange(blk: HTMLElement): { from: number; to: number }
}

export function mountTableEditing(o: {
  docEl: HTMLElement
  canEdit: () => boolean
  /** Runs `close` now, or once the mouse button is released: leaving a table moves the page. */
  whenReleased: (close: () => void) => void
  text: () => string
  /** Replaces the file's text (and saves it). `pre`, `piece` and `post` split `next` for fast line-ending saves. */
  write: (next: string, pre?: string, piece?: string, post?: string) => void
  /** One undo step from `before` to `after`. */
  record: (before: string, after: string) => void
  /** The HTML of a block of Markdown. */
  render: (markdown: string) => string
  /** After a table or a cell was drawn again, and when a table is left (`finished`): images, the outline, find. */
  rendered: (finished?: boolean) => void
  /** Edit the whole block as Markdown. */
  editMarkdown: (blk: HTMLElement) => void
  /** A table is left; `cell` counts its cells row by row up to the one edited last. */
  left: (blk: HTMLElement, cell: number) => void
  /** Undo the last step of the page. */
  undoPage: () => void
}): TableEditing {
  let s: Session | null = null
  let redrawing = false
  let menu: Menu | null = null

  const tableOf = (blk: HTMLElement): HTMLTableElement | null => {
    const tables = blk.querySelectorAll('table')
    return tables.length === 1 ? tables[0] : null
  }

  /** A session for the table in `blk`, when the block is just that table and it matches the page. */
  const open = (blk: HTMLElement): Session | null => {
    if (s?.blk === blk) {
      return s
    }
    finish()
    const { from, to } = spanOf(blk)
    const text = o.text()
    const dom = tableOf(blk)
    const table = from >= 0 && to <= text.length ? parseTable(text.slice(from, to)) : null
    if (!dom || !table || dom.rows.length !== table.rows.length || dom.rows[0].cells.length !== table.aligns.length) {
      return null
    }
    s = { blk, table, from, length: to - from, before: text, row: 0, col: 0, cell: null, reshaped: false }
    return s
  }

  const position = (cell: HTMLElement): { row: number; col: number } | null => {
    const tr = cell.parentElement as HTMLTableRowElement | null
    return tr?.closest('table') ? { row: tr.rowIndex, col: (cell as HTMLTableCellElement).cellIndex } : null
  }

  /** Writes the table into the file, keeping the block's place in step. */
  const store = (): void => {
    if (!s) return
    const text = o.text()
    const pre = text.slice(0, s.from)
    const post = text.slice(s.from + s.length)
    const markdown = serializeTable(s.table)
    o.write(pre + markdown + post, pre, markdown, post)
    s.length = markdown.length
  }

  /** The cell being edited as the page shows it: drawn in a table of just its row, not all the others again. */
  const drawnCell = ({ table, row, col }: Session): HTMLElement | undefined => {
    const holder = document.createElement('div')
    const rows = row === 0 ? [table.rows[0]] : [table.rows[0], table.rows[row]]
    holder.innerHTML = o.render(serializeTable({ ...table, rows }))
    return tableOf(holder)?.rows[rows.length - 1]?.cells[col]
  }

  /** Shows the cell being edited, or all of a table that has other rows and columns now, as the page does. */
  const redraw = (session: Session, finished = false): void => {
    const { cell, reshaped } = session
    if (cell || reshaped) {
      const fresh = reshaped ? undefined : drawnCell(session)
      redrawing = true
      if (cell && fresh) cell.replaceWith(fresh)
      else session.blk.innerHTML = o.render(serializeTable(session.table))
      redrawing = false
      session.cell = null
      session.reshaped = false
    }
    o.rendered(finished)
  }

  /** Puts the cursor in (row, col). */
  const activate = (row: number, col: number): void => {
    if (!s) return
    const session = s
    redraw(session)
    const dom = tableOf(session.blk)
    const cell = dom?.rows[row]?.cells[col] as HTMLElement | undefined
    if (!cell) {
      finish()
      return
    }
    session.row = row
    session.col = col
    session.cell = cell
    cell.textContent = session.table.rows[row].cells[col]
    cell.classList.add('cell-editing')
    cell.contentEditable = 'plaintext-only'
    cell.spellcheck = true
    cell.addEventListener('input', () => {
      if (s === session && session.cell === cell) {
        setCell(session.table, row, col, cellText(cell.textContent ?? ''))
        store()
      }
    })
    cell.focus()
    const range = document.createRange()
    range.selectNodeContents(cell)
    range.collapse(false)
    const selection = getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
  }

  function finish(): void {
    closeMenu()
    if (!s) return
    const session = s
    s = null
    const after = o.text()
    o.record(session.before, after)
    // Blocks after this one moved by however much the table grew or shrank.
    const { from, to } = spanOf(session.blk)
    const delta = session.from + session.length - to
    setSpan(session.blk, from, session.from + session.length)
    shiftBlocksAfter(session.blk, delta)
    if (session.blk.isConnected) {
      const hadFocus = session.blk.contains(document.activeElement)
      redraw(session, true)
      if (hadFocus) {
        session.blk.focus() // Enter and Esc keep you in the keyboard flow
      }
    } else {
      o.rendered(true)
    }
    o.left(session.blk, session.row * session.table.aligns.length + session.col)
  }

  const move = (row: number, col: number): void => {
    if (!s) return
    const rows = s.table.rows.length
    const cols = s.table.aligns.length
    if (col >= cols) {
      row++
      col = 0
    } else if (col < 0) {
      row--
      col = cols - 1
    }
    if (row < 0) return
    if (row >= rows) {
      addRow(s.table, rows) // Tab in the last cell adds a row
      s.reshaped = true
      store()
    }
    activate(row, col)
  }

  // ---- the menu ----
  function closeMenu(): void {
    menu?.close()
    menu = null
  }

  const showMenu = (row: number, col: number, x: number, y: number): void => {
    closeMenu()
    if (!s) return
    const session = s
    const { table, blk } = session
    /** An item that changes the table, which is then written and left. */
    const change = (label: string, edit: () => void, disabled = false) => ({
      label,
      disabled,
      run: () => {
        if (s !== session) return
        edit()
        session.reshaped = true
        store()
        finish()
      }
    })
    menu = openMenu({
      label: 'Rows and columns',
      items: [
        ...(row > 0 ? [change('Add row above', () => addRow(table, row))] : []),
        change('Add row below', () => addRow(table, row + 1)),
        change('Delete row', () => deleteRow(table, row), row === 0),
        change('Add column left', () => addColumn(table, col)),
        change('Add column right', () => addColumn(table, col + 1)),
        change('Delete column', () => deleteColumn(table, col), table.aligns.length <= 1),
        {
          label: 'Edit as Markdown',
          run: () => {
            if (s !== session) return
            finish()
            o.editMarkdown(blk)
          }
        }
      ],
      at: () => ({ x, y }),
      cancelled: () => {
        if (session.cell?.isConnected) session.cell.focus()
        else finish()
      },
      left: (to) => {
        if (!(to && blk.contains(to))) finish()
      }
    })
    menu.focus()
  }

  // ---- keys and focus inside an editing cell ----
  // A cell cannot take focus, so pressing another cell of the table would blur the one being edited
  // and end the session before the click moves there; keep the focus until then.
  o.docEl.addEventListener('mousedown', (e) => {
    const target = e.target as HTMLElement
    if (s?.cell && s.blk.contains(target) && !s.cell.contains(target) && target.closest('td, th')) {
      e.preventDefault()
    }
  })
  o.docEl.addEventListener('keydown', (e) => {
    const cell = e.target as HTMLElement
    if (!s || cell !== s.cell || e.isComposing) return
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
      // The browser undoes typing in this cell. When it had nothing to undo, the page does: the
      // cells edited before this one, or the step before the table.
      let undone = false
      cell.addEventListener('input', () => { undone = true }, { once: true })
      setTimeout(() => {
        if (undone || s?.cell !== cell) return
        finish()
        o.undoPage()
      })
      return
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      move(s.row, s.col + (e.shiftKey ? -1 : 1))
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.shiftKey && !e.altKey) {
      const row = s.row + (e.key === 'ArrowDown' ? 1 : -1)
      if (row >= 0 && row < s.table.rows.length) {
        e.preventDefault()
        move(row, s.col)
      }
    } else if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault()
      finish()
    } else if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') {
      e.preventDefault()
      const r = cell.getBoundingClientRect()
      showMenu(s.row, s.col, r.left, r.bottom + 2)
    }
  })
  o.docEl.addEventListener('focusout', (e) => {
    if (!s || redrawing || !s.blk.contains(e.target as Node)) return
    const to = e.relatedTarget as Node | null
    // Moving to another cell of this table, or to the menu, is not leaving it; nor is leaving the window.
    if ((to && (s.blk.contains(to) || menu?.node.contains(to))) || (to === null && !document.hasFocus())) return
    const session = s
    o.whenReleased(() => {
      if (s === session) finish()
    })
  })

  return {
    start(cell) {
      const blk = cell.closest<HTMLElement>('.blk')
      if (!blk || !o.canEdit()) return false
      if (s && s.cell === cell) return true
      const at = position(cell)
      const session = blk && at ? open(blk) : null
      if (!session || !at) return false
      activate(at.row, at.col)
      return true
    },
    menu(cell, x, y) {
      const blk = cell.closest<HTMLElement>('.blk')
      const at = position(cell)
      if (!blk || !at || !o.canEdit() || !open(blk)) return false
      showMenu(at.row, at.col, x, y)
      return true
    },
    finish,
    open: () => s && { blk: s.blk, from: s.from, to: s.from + s.length, before: s.before },
    movedTo(from, before) {
      if (s) Object.assign(s, { from, before })
    },
    busy: () => s !== null,
    cell: () => s?.cell ?? null,
    sourceRange(blk) {
      const { from, to } = spanOf(blk)
      if (!s) return { from, to }
      const oldEnd = spanOf(s.blk).to
      const newEnd = s.from + s.length
      if (s.blk === blk) return { from, to: newEnd }
      const delta = from >= oldEnd ? newEnd - oldEnd : 0
      return { from: from + delta, to: to + delta }
    },
    drop() {
      closeMenu()
      s = null
    }
  }
}
