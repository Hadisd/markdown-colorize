import type { LiveEditor } from './vendor/live.js'
import { spanOf } from './blocks'
import { isBracketBlock } from './bracketMath'
import { drawnSelection, selectDrawn, textOffsets } from './drawnText'
import { sourceRange, type FormatEdit } from './format'
import type { SelectionTarget } from './selectionBar'

/** What the bar formats: the selection in the block being edited, in a table cell or on the drawn page. */
export function formatTarget(o: {
  /** The block being edited, if any. */
  editing: { host: HTMLElement; editor: LiveEditor } | null
  /** The table cell being edited, if any. */
  cell: HTMLElement | null
  /** The file. */
  text: string
  /** Opens `blk` for editing and makes `edit` there. */
  replaceIn: (blk: HTMLElement, edit: FormatEdit) => void
  /** Changes the file, draws it, and gives the block then at `at`. */
  write: (next: string, at: number) => HTMLElement | undefined
}): SelectionTarget | null {
  const selection = getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  if (o.editing) {
    const { editor, host } = o.editing
    const selected = host.contains(range.commonAncestorContainer) ? editor.selection() : null
    const text = editor.getText()
    // Nothing is formatted in code, formulas, HTML and front matter.
    if (!selected || /^\s*(?:```|~~~|\$\$|<|---[ \t]*\n)/.test(text) || isBracketBlock(text)) return null
    return { text, ...selected, apply: (edit) => editor.replace(edit) }
  }
  const { cell } = o
  if (cell) {
    const at = cell.contains(range.commonAncestorContainer) ? textOffsets(cell, range) : null
    return at && {
      text: at.text,
      from: at.from,
      to: at.to,
      apply: (edit) => {
        selectDrawn(cell, edit.from, edit.to)
        document.execCommand('insertText', false, edit.insert) // typed, so the browser's undo knows it
        selectDrawn(cell, edit.selFrom, edit.selTo)
      }
    }
  }
  const drawnAt = drawnSelection(range)
  if (!drawnAt) return null
  const { blk, text: shown } = drawnAt
  const { from, to } = spanOf(blk)
  const text = o.text.slice(from, to)
  const at = /^\s*</.test(text) ? null : sourceRange(text, shown.slice(0, drawnAt.from), shown.slice(drawnAt.from, drawnAt.to))
  return at && {
    text,
    ...at,
    apply: (edit, kind) => {
      if (kind === 'link' && edit.selFrom === edit.selTo) {
        // The address is still to be typed: open the block with the cursor there.
        o.replaceIn(blk, edit)
        return
      }
      const now = o.write(o.text.slice(0, from + edit.from) + edit.insert + o.text.slice(from + edit.to), from)
      if (now) selectDrawn(now, drawnAt.from, drawnAt.to) // the same words, for another format
    }
  }
}
