// The lines of a list: which item each one is in, how far in that is, and where its text starts.

const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:([ \t]+)(\[[ xX]\][ \t]+)?|$)/
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const FENCE = /^[ \t]*(`{3,}|~{3,})/
const TAB = 4
/** Whether `line` starts an item. */
export const isItem = (line: string): boolean => ITEM.test(line) && !RULE.test(line)

export type ListLine = {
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

/** What each line of a list is; null for one that is in no item. */
export function listLines(lines: Iterable<string>): (ListLine | null)[] {
  /** The items the line is in, outermost first: the column their text starts at, and whether they are tasks. */
  const open: { column: number; isTask: boolean }[] = []
  let fence = ''
  let isAfterBlank = false
  const out: (ListLine | null)[] = []
  for (const line of lines) {
    const blanks = /^[ \t]*/.exec(line)![0]
    const column = columnAfter(blanks)
    const item = fence === '' && isItem(line) ? ITEM.exec(line) : null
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
