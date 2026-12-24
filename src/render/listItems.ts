// Where each item of a list is in its Markdown, so one item can be edited on its own.
import { Marked, type Tokens } from 'marked'

type ListParent = { item: number; list: number }

// Marked removes a parent's marker and indentation before parsing a nested list. Map the
// remaining text back to the original line ends, refusing anything rewritten rather than removed.
function listOffsets(raw: string, text: string): ((at: number, lineStart: boolean) => number) | undefined {
  const original = raw.split('\n')
  const lines = text.split('\n')
  if (lines.some((line, i) => !original[i]?.endsWith(line)) || original.slice(lines.length).some((line) => line.trim())) return
  return (at, lineStart) => {
    let start = 0
    for (let i = 0; i < lines.length; i++) {
      if (at <= lines[i].length) {
        const removed = original[i].length - lines[i].length
        // A nested marker can be on its parent's own line ("- - child"). Keep that parent marker.
        return lineStart && at === 0 && original[i].slice(0, removed).trim() === '' ? start : start + removed + at
      }
      start += original[i].length + 1
      at -= lines[i].length + 1
    }
    return raw.length
  }
}

/** Source ranges of the items in a list, optionally nested. Refuse ranges if tokens don't fit. */
export function listItemRanges(source: string, parents: ListParent[] = []): { from: number; to: number }[] {
  const md = new Marked({ gfm: true })
  const [first, ...rest] = new md.Lexer(md.defaults).blockTokens(source)
  if (first?.type !== 'list' || first.raw !== source || rest.length > 0) return []
  let list = first as Tokens.List
  let text = source
  let start = 0
  let position = (at: number, _lineStart: boolean): number => at
  for (const parent of parents) {
    const item = list.items[parent.item]
    const nested = item?.tokens.filter((token): token is Tokens.List => token.type === 'list')[parent.list]
    if (!nested) return []
    const itemStart = start + list.items.slice(0, parent.item).reduce((at, sibling) => at + sibling.raw.length, 0)
    if (!text.startsWith(item.raw, itemStart)) return []
    // Find the nested list in the parent's parsed text without mistaking a matching code sample for it.
    let at = 0
    for (const token of item.tokens) {
      if (token.type === 'checkbox') continue // marked leaves a task's box out of the item's text
      const raw = item.task && at === 0 ? token.raw.replace(/^\[[ xX]\] +/, '') : token.raw
      const found = item.text.indexOf(raw, at)
      if (found < 0 || item.text.slice(at, found).trim() !== '') return []
      at = found
      if (token === nested) break
      at += raw.length
    }
    const offsets = listOffsets(item.raw, item.text)
    if (!offsets) return []
    const previous = position
    position = (offset, lineStart) => previous(itemStart + offsets(offset, lineStart), lineStart)
    list = nested
    text = item.text
    start = at
  }
  const ranges: { from: number; to: number }[] = []
  let from = start
  for (const item of list.items) {
    if (!text.startsWith(item.raw, from)) return []
    ranges.push({ from: position(from, true), to: position(from + item.raw.trimEnd().length, false) })
    from += item.raw.length
  }
  return from <= start + list.raw.length && text.slice(from, start + list.raw.length).trim() === '' ? ranges : []
}
