// The items of a list in its Markdown: which one the cursor is in, the start of a new one, and moving one, with the
// items under it, to another place in the list.
import { listItems, type ListItem } from './vendor/render.js'

/** An item's place: the list it is in (the whole one, or one under another item) and which one it is there. */
export type Place = { list: ListItem[]; index: number }
export type Found = Place & { items: ListItem[]; item: ListItem }

const HEAD = /^([ \t]*)([-*+]|\d{1,9}[.)])(?=[ \t]|$)/
const TASK = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\[[ xX]\](?=[ \t])/
/** An item with nothing in it. The space after its marker is not part of the list for a parser, but without it what is
 *  typed next would make a text of the item. */
const EMPTY = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]+\[[ xX]\])?$/
/** Whether the last line of `text` is an empty item without that space. */
export const endsEmpty = (text: string): boolean => EMPTY.test(text.slice(text.lastIndexOf('\n') + 1))
/** Whether `text` starts with an item of a list. */
export const isList = (text: string): boolean => HEAD.test(lineAt(text, 0))
const isBlank = (line: string): boolean => line.trim() === ''
const indentOf = (line: string): number => /^[ \t]*/.exec(line)![0].length
const lineAt = (text: string, at: number): string => text.slice(at, (text.indexOf('\n', at) + 1 || text.length + 1) - 1)
const lineStartAt = (text: string, at: number): number => (at <= 0 ? 0 : text.lastIndexOf('\n', at - 1) + 1)

/** Where the line is that starts the item with the cursor, in the text of a list being edited. Read from the lines
 *  alone, as the grip asks for it while you type. */
export function itemLineAt(text: string, cursor: number): number | undefined {
  let start = lineStartAt(text, cursor)
  let line = lineAt(text, start)
  let indent = isBlank(line) ? cursor - start : indentOf(line)
  let isCut = false // a blank line above: what is not indented is no item's any more
  while (!HEAD.test(line) || isCut && indentOf(line) >= indent) {
    if (isBlank(line)) isCut = true
    else if (isCut) indent = Math.min(indent, indentOf(line))
    if (start === 0 || isCut && indent === 0) return undefined
    start = lineStartAt(text, start - 1)
    line = lineAt(text, start)
  }
  return start
}

function placeAt(list: ListItem[], at: number): Place | undefined {
  const index = list.findIndex(({ from, to }) => at >= from && at <= to)
  if (index < 0) return undefined
  if (list[index].from < at) {
    for (const nested of list[index].lists()) {
      if (nested.length === 0) return undefined // it could be in this one
      const found = placeAt(nested, at)
      if (found) return found
    }
  }
  return { list, index }
}

/** The item of the list `raw` that starts at `at`, or else the innermost one there. None if that cannot be told. */
export function itemAt(raw: string, at: number): Found | undefined {
  const items = listItems(raw.trimEnd())
  const place = placeAt(items, at)
  return place && { ...place, items, item: place.list[place.index] }
}

/** `item`, the Markdown of an item, with another indentation and marker: the lines under the first go along. */
function withHead(item: string, indent: string, marker: string): string {
  const [first, ...rest] = item.split('\n')
  const [head, was, old] = HEAD.exec(first)!
  const wider = marker.length - old.length
  if (was !== indent || wider !== 0) {
    rest.forEach((line, i) => {
      if (isBlank(line)) return
      const own = line.startsWith(was) ? line.slice(was.length) : line.trimStart()
      rest[i] = indent + (wider > 0 ? ' '.repeat(wider) + own : own.slice(Math.min(-wider, /^ */.exec(own)![0].length)))
    })
  }
  return [indent + marker + first.slice(head.length), ...rest].join('\n')
}

/** Where a list's numbers start and how they go on (0: all are the same). Null for bullets. */
function numbersOf(raw: string, list: ListItem[]): { start: number; step: number } | null {
  const numbers = list.map(({ from }) => parseInt(HEAD.exec(lineAt(raw, from))?.[2] ?? '', 10))
  if (Number.isNaN(numbers[0])) return null
  return { start: numbers[0], step: numbers.length > 1 && numbers.every((n) => n === numbers[0]) ? 0 : 1 }
}

export type Moved = { text: string; items: ListItem[]; at: number }
/** The items of a list, in the order they are to have. */
type Order = (list: ListItem[]) => ListItem[]
const asTheyAre: Order = (list) => list

type Shape = (string | Shape)[]
/** What the items of `list` say, and what is under each. */
const shapeOf = (list: ListItem[], order: Order): Shape[] =>
  order(list).map((item) => [item.text(), ...item.lists().map((nested) => shapeOf(nested, order)).filter((nested) => nested.length > 0)])
/** The items of `list` and all under them, as they follow each other on the page. */
const inARow = (list: ListItem[], order: Order): ListItem[] =>
  order(list).flatMap((item) => [item, ...item.lists().flatMap((nested) => inARow(nested, order))])

/** Whether an item put at `to` would be where it is now. */
export const isSamePlace = (from: Place, to: Place): boolean =>
  from.list === to.list && (to.index === from.index || to.index === from.index + 1)

/**
 * The list `raw` with the item `from`, and all under it, moved above the item now at `to`, or to the end of that list:
 * it takes the marker and the indentation the items there have, and numbers stay in order. `at` is where it starts
 * then, `items` what the list then holds. Null when it would not read as meant.
 */
export function moveItem(raw: string, { items, list: home, item: moved, index }: Found, to: Place): Moved | null {
  const beside = to.list[to.index] ?? to.list[to.index - 1]
  const [, newIndent] = HEAD.exec(lineAt(raw, beside.from)) ?? []
  const isOnLine = ({ from }: ListItem): boolean => from === 0 || raw[from - 1] === '\n' // not in "- - text"
  if (newIndent === undefined || !isOnLine(beside) || !isOnLine(moved) || isSamePlace({ list: home, index }, to)) return null

  const order: Order = (list) => {
    const rest = list.filter((item) => item !== moved)
    if (list === to.list) rest.splice(to.index - (list === home && to.index > index ? 1 : 0), 0, moved)
    return rest
  }
  const itemText = (item: ListItem): string => {
    let text = ''
    let at = item.from
    for (const nested of item.lists()) {
      if (nested.length === 0) continue
      text += raw.slice(at, nested[0].from)
      text = order(nested).length > 0 ? text + listText(nested) : text.trimEnd()
      at = nested[nested.length - 1].to
    }
    return text + raw.slice(at, item.to)
  }
  const listText = (list: ListItem[]): string => {
    const isChanged = list === home || list === to.list
    const gaps = list.slice(1).map((item, i) => raw.slice(list[i].to, item.from).replace(isChanged ? /[ \t]/g : /$^/, ''))
    if (home !== to.list) {
      if (list === home) gaps.splice(Math.min(index, gaps.length - 1), 1)
      if (list === to.list) gaps.splice(to.index, 0, gaps[0] ?? '\n')
    }
    const numbers = isChanged ? numbersOf(raw, list) : null
    const [, , mark] = HEAD.exec(lineAt(raw, list[0].from)) ?? []
    return order(list).map((item, i) => {
      const [, indent = '', marker = ''] = HEAD.exec(lineAt(raw, item.from)) ?? []
      const text = numbers ? withHead(itemText(item), item === moved ? newIndent : indent, `${numbers.start + i * numbers.step}${mark.slice(-1)}`)
        : item === moved ? withHead(itemText(item), newIndent, mark ?? marker) : itemText(item)
      return text + (isChanged && EMPTY.test(text) ? ' ' : '') + (gaps[i] ?? '')
    }).join('')
  }
  const text = listText(items) + raw.slice(items[items.length - 1].to)
  const now = listItems(text.trimEnd())
  if (JSON.stringify(shapeOf(now, asTheyAre)) !== JSON.stringify(shapeOf(items, order))) return null
  return { text, items: now, at: inARow(now, asTheyAre)[inARow(items, order).indexOf(moved)].from }
}

/** The start of a new item under the item `found`, or above it, and the line breaks between the two. */
export function newItem(raw: string, { list, index, item }: Found, above: boolean): { head: string; gap: string } {
  const line = lineAt(raw, item.from)
  const [head, indent, marker] = HEAD.exec(line) ?? ['', '', '-']
  const step = above ? 0 : numbersOf(raw, list)?.step ?? 0
  const next = /^\d/.test(marker) ? parseInt(marker, 10) + step + marker.slice(-1) : marker
  const space = /^[ \t]{1,4}(?=\S)/.exec(line.slice(head.length))?.[0] ?? ' '
  const other = list[index + 1] ?? list[index - 1]
  const between = !other ? '\n' : other.from > item.from ? raw.slice(item.to, other.from) : raw.slice(other.to, item.from)
  return { head: indent + next + space + (TASK.test(line) ? '[ ] ' : ''), gap: '\n'.repeat(between.split('\n').length - 1) }
}
