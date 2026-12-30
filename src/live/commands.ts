// What the block editor's keys and paste do to the Markdown.
import { EditorSelection, type StateCommand } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { indentLess, indentMore } from '@codemirror/commands'
import { insertNewlineContinueMarkupCommand } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import type { SyntaxNode } from '@lezer/common'
import { BLOCK_START, formatRange, isWebAddress, joined } from '../../editor/format'

/** Ctrl/Cmd+B and +I: puts the format on the selection or takes it off, as the format bar does. With
 *  nothing selected, types the marks around the cursor, or removes them when nothing is between them. */
export const toggleFormat =
  (kind: 'bold' | 'italic', mark: string) =>
  (view: EditorView): boolean => {
    const text = view.state.doc.toString()
    const len = mark.length
    view.dispatch(
      view.state.changeByRange((range) => {
        const { from, to } = range
        if (!range.empty) {
          const edit = formatRange(text, from, to, kind)
          return edit ? { changes: edit, range: EditorSelection.range(edit.selFrom, edit.selTo) } : { range }
        }
        return text.slice(from - len, from) === mark && text.slice(from, from + len) === mark
          ? { changes: { from: from - len, to: from + len }, range: EditorSelection.cursor(from - len) }
          : { changes: { from, insert: mark + mark }, range: EditorSelection.cursor(from + len) }
      })
    )
    return true
  }

const LIST_LINE = /^\s*(?:[-*+]|\d+[.)])\s/

/** Tab and Shift+Tab indent or outdent a list item; elsewhere they are left to the browser. */
export const listIndent =
  (more: boolean) =>
  (view: EditorView): boolean =>
    LIST_LINE.test(view.state.doc.lineAt(view.state.selection.main.head).text)
      ? more
        ? indentMore(view)
        : indentLess(view)
      : false

const continueMarkup = insertNewlineContinueMarkupCommand({ nonTightLists: false })

/** Enter continues a list or quote. On an empty item it ends the list, with a blank line before the
 *  cursor: without one, Markdown reads what is typed next as more of the last item. Exported for tests. */
export const continueOrLeave: StateCommand = ({ state, dispatch }) =>
  continueMarkup({
    state,
    dispatch: (tr) => {
      const { main } = state.selection
      const line = tr.newDoc.lineAt(tr.newSelection.main.head)
      const left = LIST_LINE.test(state.doc.lineAt(main.head).text.replace(/^[\s>]*(?=\S)/, '')) &&
        tr.newDoc.lines <= state.doc.lines && /^[\s>]*$/.test(line.text)
      if (!left || state.selection.ranges.length > 1 || line.number === 1 || /^[\s>]*$/.test(tr.newDoc.line(line.number - 1).text)) {
        dispatch(tr)
        return
      }
      const gap = line.text.trimEnd() + state.lineBreak
      dispatch(state.update({
        changes: tr.changes.compose(tr.state.changes({ from: line.from, insert: gap })),
        selection: { anchor: tr.newSelection.main.head + gap.length },
        scrollIntoView: true,
        userEvent: 'input'
      }))
    }
  })

const TABLE_ROW = /^\s*\|.*\|\s*$/
const TABLE_RULE = /^\s*\|[\s:|-]*-[\s:|-]*\|\s*$/

/** The text between each pair of unescaped pipes in a table row, as offsets into the line. Exported for tests. */
export function tableCells(line: string): { from: number; to: number }[] {
  const pipes: number[] = []
  let code = false
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') {
      i++
    } else if (line[i] === '`') {
      code = !code
    } else if (line[i] === '|' && !code) {
      pipes.push(i)
    }
  }
  const cells: { from: number; to: number }[] = []
  for (let k = 0; k + 1 < pipes.length; k++) {
    cells.push({ from: pipes[k] + 1, to: pipes[k + 1] })
  }
  return cells
}

/** Tab and Shift+Tab move between table cells; Tab in the last cell adds a row. Elsewhere they are left alone. */
export const tableTab =
  (forward: boolean) =>
  (view: EditorView): boolean => {
    const { doc } = view.state
    const line = doc.lineAt(view.state.selection.main.head)
    if (!TABLE_ROW.test(line.text)) {
      return false
    }
    const selectCell = (lineFrom: number, text: string, index: number): void => {
      const cell = tableCells(text)[index]
      if (!cell) {
        return
      }
      const raw = text.slice(cell.from, cell.to)
      const lead = raw.length - raw.trimStart().length
      const body = raw.trim()
      const anchor = lineFrom + cell.from + (body === '' ? Math.min(1, raw.length) : lead)
      view.dispatch({ selection: EditorSelection.range(anchor, anchor + body.length), scrollIntoView: true })
    }
    const cells = tableCells(line.text)
    const head = view.state.selection.main.head - line.from
    const here = Math.max(0, cells.filter((c) => c.from <= head).length - 1)
    const next = here + (forward ? 1 : -1)
    if (next >= 0 && next < cells.length) {
      selectCell(line.from, line.text, next)
      return true
    }
    let n = line.number + (forward ? 1 : -1)
    if (n >= 1 && n <= doc.lines && TABLE_RULE.test(doc.line(n).text)) {
      n += forward ? 1 : -1
    }
    if (n >= 1 && n <= doc.lines && TABLE_ROW.test(doc.line(n).text)) {
      const target = doc.line(n)
      selectCell(target.from, target.text, forward ? 0 : tableCells(target.text).length - 1)
    } else if (forward) {
      const row = `\n|${'   |'.repeat(cells.length)}`
      view.dispatch({ changes: { from: line.to, insert: row }, selection: { anchor: line.to + 3 }, scrollIntoView: true })
    }
    return true
  }

/** Pasting a web address over selected text makes it a link. */
export const pasteLink = (event: ClipboardEvent, view: EditorView): boolean => {
  const range = view.state.selection.main
  const pasted = event.clipboardData?.getData('text/plain').trim() ?? ''
  const label = view.state.sliceDoc(range.from, range.to)
  if (range.empty || label.includes('\n') || !isWebAddress(pasted)) {
    return false
  }
  for (let node: SyntaxNode | null = syntaxTree(view.state).resolveInner(range.from, 1); node; node = node.parent) {
    if (/^(FencedCode|CodeBlock|InlineCode|Link|URL|Autolink)$/.test(node.name)) {
      return false // pasting into code or an existing link stays a plain paste
    }
  }
  event.preventDefault()
  const insert = `[${label}](${pasted})`
  view.dispatch({ changes: { from: range.from, to: range.to, insert }, selection: { anchor: range.from + insert.length } })
  return true
}

/** Puts pasted Markdown at the cursor: blocks after a text go on lines of their own, an item right under an item,
 *  and a format that meets one of its kind goes on in it. False when the text can go in just as it is. */
export const pasteMarkdown = (text: string, view: EditorView): boolean => {
  const { doc, selection: { main: { empty, from, to } } } = view.state
  const put = (start: number, end: number, insert: string): true => {
    view.dispatch({ changes: { from: start, to: end, insert }, selection: { anchor: start + insert.length }, scrollIntoView: true, userEvent: 'input.paste' })
    return true
  }
  const line = doc.lineAt(from)
  const mark = BLOCK_START.exec(text)?.[1]
  if (mark && empty && from === line.to && line.text.trim() !== '') {
    const above = BLOCK_START.exec(line.text.trimStart())?.[1]
    const isMore = /^[-*+\d>|]/.test(mark) && above?.replace(/\d+/, '1') === mark.replace(/\d+/, '1')
    return put(from, to, (isMore ? '\n' : '\n\n') + text.trimEnd())
  }
  const [before, start] = joined(doc.sliceString(0, from), text)
  const [insert, after] = joined(start, doc.sliceString(to))
  return insert !== text && put(before.length, doc.length - after.length, insert)
}
