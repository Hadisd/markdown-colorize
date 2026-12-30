// Where each item of a list is in its Markdown, so one item can be edited on its own.
import { Marked, type Token, type Tokens } from 'marked'

type ListParent = { item: number; list: number }

const listMd = new Marked({ gfm: true })

/** Where offset `at` of a text is in the Markdown; at the start of a line, before its indentation with `lineStart`. */
type Position = (at: number, lineStart: boolean) => number

// Marked removes a parent's marker and indentation before parsing a nested list, and makes spaces of tabs. Map the
// remaining text back to the original line ends, refusing anything rewritten in another way.
function listOffsets(raw: string, text: string): Position | undefined {
  const original = raw.split('\n')
  const lines = text.split('\n')
  const isSame = (line: string, i: number): boolean =>
    original[i] !== undefined && (original[i].endsWith(line) || /^ *\t/.test(original[i]) && original[i].trimStart() === line.trimStart())
  if (!lines.every(isSame) || original.slice(lines.length).some((line) => line.trim())) return
  const starts: { raw: number; text: number }[] = []
  let [rawAt, textAt] = [0, 0]
  for (let i = 0; i < lines.length; i++) {
    starts.push({ raw: rawAt, text: textAt })
    rawAt += original[i].length + 1
    textAt += lines[i].length + 1
  }
  return (at, lineStart) => {
    let lo = 0
    let hi = lines.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (starts[mid].text + lines[mid].length < at) lo = mid + 1
      else hi = mid
    }
    if (lo >= lines.length) return raw.length
    const inLine = at - starts[lo].text
    const removed = original[lo].length - lines[lo].length // less than none where a tab became spaces
    // A nested marker can be on its parent's own line ("- - child"). Keep that parent marker.
    if (lineStart && inLine === 0 && (removed < 0 || original[lo].slice(0, removed).trim() === '')) return starts[lo].raw
    return starts[lo].raw + removed + inLine
  }
}

/** An item of a list: where it is in the Markdown the list was read from, the lists in it, and what else it says. */
export type ListItem = { from: number; to: number; text: () => string; lists: () => ListItem[][] }
const once = <T>(make: () => T): (() => T) => {
  let made: { value: T } | undefined
  return () => (made ??= { value: make() }).value
}

/** The items of `list`, which is at `start` of `text`. None if they don't fit. */
function itemsOf(list: Tokens.List, text: string, start: number, position: Position): ListItem[] {
  const items: ListItem[] = []
  let at = start
  for (const item of list.items) {
    if (!text.startsWith(item.raw, at)) return []
    const itemAt = at
    const read = once(() => readItem(item, (offset, lineStart) => position(itemAt + offset, lineStart)))
    items.push({ from: position(at, true), to: position(at + item.raw.trimEnd().length, false), text: () => read().text, lists: () => read().lists })
    at += item.raw.length
  }
  const end = start + list.raw.length
  return at <= end && text.slice(at, end).trim() === '' ? items : []
}

/** What `tokens` say, the same however they are indented and spaced; code as it is. */
const wordsOf = (tokens: Token[]): string =>
  tokens
    .map((token) =>
      token.type === 'list' ? `(${(token as Tokens.List).items.map((item) => wordsOf(item.tokens)).join('|')})`
      : token.type === 'code' ? token.text : token.raw.replace(/\s+/g, ' ').trim())
    .filter((words) => words !== '')
    .join(' ')

/** The lists right in `item`, and what it says besides them. A list whose place cannot be told, and those after it, have
 *  no items here and are part of what it says. */
function readItem(item: Tokens.ListItem, position: Position): { text: string; lists: ListItem[][] } {
  const lists: ListItem[][] = []
  const others: Token[] = []
  const offsets = listOffsets(item.raw, item.text)
  // Find each list in the item's parsed text without mistaking a matching code sample for it.
  let at = offsets ? 0 : -1
  for (const token of item.tokens) {
    let list: ListItem[] = []
    if (at >= 0 && token.type !== 'checkbox') { // marked leaves a task's box out of the item's text
      const raw = item.task && at === 0 ? token.raw.replace(/^\[[ xX]\][ \t]+/, '') : token.raw
      const start = item.text.indexOf(raw, at)
      const isFound = start >= 0 && item.text.slice(at, start).trim() === ''
      if (isFound && token.type === 'list') {
        list = itemsOf(token as Tokens.List, item.text, start, (offset, lineStart) => position(offsets!(offset, lineStart), lineStart))
      }
      at = isFound ? start + raw.length : -1
    }
    if (token.type === 'list') lists.push(list)
    if (list.length === 0) others.push(token)
  }
  return { text: wordsOf(others), lists }
}

/** The items of the list `source` is. None if it is something else, or its parts don't fit. */
export function listItems(source: string): ListItem[] {
  const [first, ...rest] = new listMd.Lexer(listMd.defaults).blockTokens(source)
  return first?.type === 'list' && first.raw === source && rest.length === 0 ? itemsOf(first as Tokens.List, source, 0, (at) => at) : []
}

/** Where the items of a list are, or those of one nested in it. */
export const listItemRanges = (source: string, parents: ListParent[] = []): ListItem[] =>
  parents.reduce((items, { item, list }) => items[item]?.lists()[list] ?? [], listItems(source))
