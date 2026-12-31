// The lines of an open list, laid out as the page draws them: the text of each item stays where it was, and its marker
// is where the bullet or number was. The indentation in the file is not shown as such.
import { StateField, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'

const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:([ \t]+)(\[[ xX]\][ \t]+)?|$)/
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const FENCE = /^[ \t]*(`{3,}|~{3,})/
const TAB = 4
/** Longer lists stay as they are written, so that typing stays fast. */
const MAX_LINES = 5000

type ListLine = {
  /** The line starts an item; else it is more of one. */
  isItem: boolean
  /** How many lists the item is in. */
  level: number
  /** How many characters come before its text. */
  before: number
  isTask: boolean
  /** How many digits its number has more than one. */
  digits: number
}

/** The column after `text`, which starts at column `from`. */
const columnAfter = (text: string, from = 0): number => {
  let column = from
  for (const char of text) column += char === '\t' ? TAB - (column % TAB) : 1
  return column
}
/** How many of the first characters of `line` are blank and before `column`. */
const blanksBefore = (line: string, column: number): number => {
  let count = 0
  while (/[ \t]/.test(line[count] ?? '') && columnAfter(line.slice(0, count + 1)) <= column) count++
  return count
}

/** What each line of a list is; null for one that is in no item. Exported for tests. */
export function listLines(lines: Iterable<string>): (ListLine | null)[] {
  /** The items the line is in, outermost first: the column their text starts at, and whether they are tasks. */
  const open: { column: number; isTask: boolean }[] = []
  let fence = ''
  let isAfterBlank = false
  const out: (ListLine | null)[] = []
  for (const line of lines) {
    const blanks = /^[ \t]*/.exec(line)![0]
    const column = columnAfter(blanks)
    const item = fence === '' && !RULE.test(line) ? ITEM.exec(line) : null
    const isNew = item !== null && !(open.length > 0 && column >= open[open.length - 1].column + TAB) // else it is code, or more of a text
    if (isNew) {
      while (open.length > 0 && column < open[open.length - 1].column) open.pop()
      const [all, , marker, space = ' ', box] = item
      const isWide = columnAfter(space) > TAB // the item starts with code
      open.push({ column: columnAfter(isWide ? ' ' : space, column + marker.length), isTask: box !== undefined })
      const before = isWide ? blanks.length + marker.length + 1 : all.length
      out.push({ isItem: true, level: open.length, before, isTask: box !== undefined, digits: Math.max(0, marker.length - 2) })
    } else if (line === '') {
      out.push(null)
    } else {
      if (isAfterBlank && fence === '') while (open.length > 0 && column < open[open.length - 1].column) open.pop()
      const last = open[open.length - 1]
      out.push(last ? { isItem: false, level: open.length, before: blanksBefore(line, last.column), isTask: last.isTask, digits: 0 } : null)
    }
    const mark = FENCE.exec(isNew ? line.slice(item[0].length) : line)?.[1]
    if (mark && fence === '') fence = mark
    else if (mark && mark.startsWith(fence)) fence = ''
    isAfterBlank = line === blanks
  }
  return out
}

const lineOf = ({ level, isItem, isTask }: ListLine, isFirst: boolean): Decoration =>
  Decoration.line({ class: `cm-li${isItem && !isFirst ? ' cm-li-next' : ''}`, attributes: { style: `--in: calc(${level} * var(--li-in)${isTask ? ' + var(--task-in)' : ''})` } })
const markOf = (digits: number): Decoration =>
  Decoration.mark({ class: 'cm-li-mark', attributes: digits > 0 ? { style: `--more: ${digits * 0.6}em` } : {} })

function layOut(state: EditorState): DecorationSet {
  const { doc } = state
  const first = doc.line(1).text
  if (!ITEM.test(first) || RULE.test(first) || doc.lines > MAX_LINES) return Decoration.none
  const found: Range<Decoration>[] = []
  let at = 0
  let isFirst = true
  const texts = [...doc.iterLines()]
  listLines(texts).forEach((line, i) => {
    if (line) {
      found.push(lineOf(line, isFirst).range(at))
      if (line.before > 0) found.push(markOf(line.digits).range(at, at + line.before))
    }
    isFirst = false
    at += texts[i].length + 1
  })
  return Decoration.set(found)
}

/** Lays out a text that starts with a list item. */
export const listLayout = StateField.define<DecorationSet>({
  create: layOut,
  update: (value, tr) => (tr.docChanged ? layOut(tr.state) : value),
  provide: (field) => EditorView.decorations.from(field)
})
