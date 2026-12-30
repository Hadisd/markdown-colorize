// The text selected on the drawn page as a place in the file, to take it out or type over it.
import { spanOf } from './blocks'
import { isInline, textOffsets } from './drawnText'
import { cutText, LINE_START, LINK_TARGET, onlyText, sourceRange } from './format'
import { codeIn } from './partialEdit'

type Place = { from: number; to: number }
/** Whole blocks from..to, or `text` that stands for from..to once the selection is out of it, with the cursor `at`
 *  an offset in it. */
export type Change = (Place & { blocks: true }) | (Place & { blocks?: undefined; text: string; at: number })
/** The selection taken out of the file, with its own Markdown, or a part of the text drawn in a table cell. */
export type Selected = { change: Change; taken: string } | { cell: HTMLElement; before: string; drawn: string }

/** What ends formats and links between a word and the space after it. */
const CLOSING_MARKS = new RegExp(String.raw`^(?:[*_~=\`]|\]${LINK_TARGET})+(?=[ \t])`)

const FOLDED = 'Not changed: some of the selected text is folded'
const PARTLY = 'Not changed: select all of the code block, table or formula'
const INSIDE = 'Not changed: open the block to change this part'

/** Whether `range` holds nothing of the file one can see. */
function isBlank(range: Range): boolean {
  const part = range.cloneContents()
  for (const el of part.querySelectorAll('.copy, .anchor, .fold, .code-head, button.task')) el.remove()
  return part.textContent!.trim() === '' && !part.querySelector('img, svg, hr')
}

/** `el` cut in three: before `range`, in it and after it. */
function cut(el: Element, range: Range): { before: Range; within: Range; after: Range } {
  const [before, within, after] = [0, 1, 2].map(() => {
    const all = document.createRange()
    all.selectNodeContents(el)
    return all
  })
  if (range.compareBoundaryPoints(Range.START_TO_START, within) > 0) within.setStart(range.startContainer, range.startOffset)
  if (range.compareBoundaryPoints(Range.END_TO_END, within) < 0) within.setEnd(range.endContainer, range.endOffset)
  before.setEnd(within.startContainer, within.startOffset)
  after.setStart(within.endContainer, within.endOffset)
  return { before, within, after }
}

/** Where the drawn text `drawn`, after `before`, is in its Markdown `raw`, with the spaces at its ends; null when
 *  that cannot be told. */
export function placeIn(raw: string, before: string, drawn: string): Place | null {
  const isSpace = (at: number): boolean => raw[at] === ' ' || raw[at] === '\t'
  if (drawn.trim() === '') {
    // Only spaces: they follow the last letter before them.
    const shown = before.trimEnd()
    const letter = shown === '' ? null : sourceRange(raw, shown.slice(0, -1), shown.slice(-1))
    if (!letter) return null
    const from = letter.to + before.length - shown.length
    const to = from + drawn.length
    for (let at = letter.to; at < to; at++) if (!isSpace(at)) return null
    return { from, to }
  }
  const at = sourceRange(raw, before, drawn)
  if (!at) return null
  let { from, to } = at
  // Marks can be between a word and the space beside it.
  const [leading, trailing] = [/^[ \t]*/, /[ \t]*$/].map((spaces) => spaces.exec(drawn)![0].length)
  if (leading > 0) from -= /(?<=[ \t])[*_~=`[]+$/.exec(raw.slice(0, from))?.[0].length ?? 0
  if (trailing > 0) to += CLOSING_MARKS.exec(raw.slice(to))?.[0].length ?? 0
  for (let n = leading; n > 0 && isSpace(from - 1); n--) from--
  for (let n = trailing; n > 0 && isSpace(to); n--) to++
  return { from, to }
}

/** Whether some HTML element starts in `raw` and does not end in it, or the other way round. */
const cutsHtml = (raw: string): boolean => {
  const tags = raw.match(/<\/?[a-z][^<>\n:]*>/gi) ?? []
  const pairs = tags.filter((tag) => !/^<(?:br|hr|img|wbr)\b|\/>$/i.test(tag))
  return pairs.filter((tag) => tag.startsWith('</')).length * 2 !== pairs.length
}

/** What `range` covers of the file `text`, or why it cannot be changed; null when that is nothing. With `erase`
 *  nothing takes its place, so a block or a format left with no text goes too. */
export function selectedText(docEl: Element, range: Range, text: string, erase: boolean): Selected | string | null {
  const covered = (el: Element): boolean => range.intersectsNode(el) && !isBlank(cut(el, range).within)
  const touched = (el: Element): HTMLElement[] => Array.from(el.children as HTMLCollectionOf<HTMLElement>).filter((child) => range.intersectsNode(child))
  const blocks = touched(docEl).flatMap(touched) // the parts, then their blocks
  while (blocks.length > 1 && !covered(blocks[0])) blocks.shift()
  while (blocks.length > 1 && !covered(blocks[blocks.length - 1])) blocks.pop()
  // Only spaces count when they are inside one block, not the space between two.
  if (blocks.length === 0 || !covered(blocks[0]) && !blocks[0].contains(range.commonAncestorContainer)) return null
  if (blocks.some((b) => b.classList.contains('fold-hidden'))) return FOLDED
  const first = blocks[0]
  const last = blocks[blocks.length - 1]
  const one = first === last
  const { from, to } = spanOf(first)
  const raw = text.slice(from, to)

  if (one) {
    const cells = Array.from(first.querySelectorAll<HTMLElement>('td, th')).filter(covered)
    const drawn = cells.length === 1 && textOffsets(cells[0], range)
    if (drawn) return { cell: cells[0], before: drawn.text.slice(0, drawn.from), drawn: drawn.text.slice(drawn.from, drawn.to) }
    const code = codeIn(first, raw)
    if (code) {
      const { before, within } = cut(code.el, range)
      const at = code.from + before.toString().length
      const end = at + within.toString().length
      return { change: { from, to, text: raw.slice(0, at) + raw.slice(end), at }, taken: raw.slice(at, end) }
    }
  }

  const rawOf = (blk: Element): string => text.slice(spanOf(blk).from, spanOf(blk).to)
  const whole = (to: number): Selected => ({ change: { from, to, blocks: true }, taken: text.slice(from, to) })
  const startsIt = isBlank(cut(first, range).before)
  const endsIt = isBlank(cut(last, range).after)
  if (startsIt && endsIt && (!one || erase || !isInline(first, raw))) return whole(spanOf(last).to)

  const isList = (blk: Element): boolean => blk.firstElementChild?.matches('ul, ol') === true
  /** All of an item, or of a line of a quote: its mark goes too. */
  const withMark = (start: number): number => {
    const line = raw.lastIndexOf('\n', start - 1) + 1
    return line > 0 && LINE_START.exec(raw.slice(line))![0].length >= start - line ? raw.slice(0, line).trimEnd().length : start
  }
  const inSource = (blk: Element): Place | null => {
    const drawn = isInline(blk, rawOf(blk)) ? textOffsets(blk, range) : null
    return drawn && placeIn(rawOf(blk), drawn.text.slice(0, drawn.from), drawn.text.slice(drawn.from, drawn.to))
  }
  if (one) {
    const at = inSource(first)
    if (!at || cutsHtml(raw.slice(at.from, at.to))) return INSIDE
    if (at.from === 0 && at.to === raw.length) return whole(to)
    // An item selected from the end of the one above.
    if (isList(first) && /^\s*\n/.test(cut(first, range).within.toString())) at.from = withMark(at.from)
    return { change: { from, to, ...cutText(raw, at.from, at.to, erase) }, taken: onlyText(raw, at.from, at.to).replace(/^\n+/, '') }
  }
  // The first and the last block, as if there were nothing between them; a format never goes over a blank line.
  const end = rawOf(last)
  const source = `${raw}\n\n${end}`
  let start = startsIt ? 0 : inSource(first)?.from
  const stopAt = endsIt ? end.length : inSource(last)?.to
  if (start === undefined || stopAt === undefined) return PARTLY
  start = withMark(start)
  const stop = raw.length + 2 + stopAt
  if (cutsHtml(source.slice(start, stop))) return INSIDE
  const left = cutText(source, start, stop, erase)
  // A numbered list goes on after a blank line only: it cannot start at 2 right under a text.
  if (isList(last) && !isList(first)) left.text = left.text.slice(0, left.at) + left.text.slice(left.at).replace(/\n(?=[ \t]*\d{1,9}[.)][ \t])/, '\n\n')
  return {
    change: { from, to: spanOf(last).to, ...left },
    taken: (onlyText(raw, start, raw.length) + text.slice(to, spanOf(last).from) + onlyText(end, 0, stopAt)).replace(/^\n+/, '')
  }
}
