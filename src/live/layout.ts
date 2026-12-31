// An open list or quote laid out as the page draws it, so that its text stays where it was when it is opened.
// The marks go where the bullet or the bar was; the indentation in the file is not shown as such. The styles
// are in editor/styles.ts.
import { StateField, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { isItem, listLines, type ListLine } from './listLines'

const QUOTE = /^ {0,3}>(?:[ \t]? {0,3}>)*[ \t]?/
const CALLOUT = /^ {0,3}>[ \t]*\[!\w+\]/
/** Longer texts stay as they are written, so that typing stays fast. */
const MAX_LINES = 5000

type Line = {
  classes: string[]
  style?: string
  /** How many characters come before the text, the class of what is around them, and its style. */
  before: number
  mark?: string
  markStyle?: string
}

const isBlank = (text: string): boolean => text.trim() === ''
const inList = ({ level }: ListLine): string => `${level} * var(--li-in)`
/** A long number needs more room, which it takes on its left; a task's box does on its right. */
const roomFor = (line: ListLine | null): string | undefined =>
  line?.isItem ? `--more: ${line.digits * 0.6}em; --box: ${line.isTask ? 'var(--task-in)' : '0em'}` : undefined

// The space the page has around texts, in em: a paragraph's, an item's.
const PARAGRAPH = 0.75
const ITEM = 0.25
/** The space above an item right under another line of the list, `above`. */
const spaceUnder = (above: ListLine | null | undefined, item: ListLine): number =>
  item.list.isLoose || above?.list.isLoose ? PARAGRAPH : ITEM

const list = (isLoose: boolean) => (texts: string[]): Line[] =>
  listLines(texts, isLoose).map((line, i, lines): Line => {
    if (isBlank(texts[i]) && i < texts.length - 1) return { classes: ['cm-gap'], before: 0 }
    if (!line) return { classes: [], before: 0 }
    const isNext = line.isItem && i > 0 && !isBlank(texts[i - 1])
    return {
      classes: ['cm-in'],
      style: `--in: calc(${inList(line)})${isNext ? `; --over: ${spaceUnder(lines[i - 1], line)}em` : ''}`,
      before: line.before,
      mark: 'cm-in-mark',
      markStyle: roomFor(line)
    }
  })

// And in a quote: a list's, the quote's own inside, and what a quote in a quote adds.
const LIST = 1
const INSIDE = 0.1
const NESTED = LIST + INSIDE
const CALLOUT_END = 1

const quote = (texts: string[]): Line[] => {
  const isCallout = CALLOUT.test(texts[0])
  const marks = texts.map((text) => QUOTE.exec(text)?.[0] ?? '')
  const inner = texts.map((text, i) => text.slice(marks[i].length))
  const lists = listLines(inner)
  const depths = marks.map((mark) => Math.max(1, mark.split('>').length - 1))
  const last = texts.length - 1
  /** The space between line `i` and the one beside it, `other`; at the edge there is none. */
  const spaceTo = (i: number, other: number): number => {
    const own = lists[i] ? LIST : PARAGRAPH
    if (other < 0 || other > last) return (isCallout && other > last ? CALLOUT_END : INSIDE + own) + (depths[i] - 1) * NESTED
    const deeper = depths[i] - depths[other]
    const given = isBlank(inner[other]) ? PARAGRAPH : 0 // the blank line's height
    if (deeper > 0) return LIST + INSIDE + own + (deeper - 1) * NESTED - given
    return given > 0 && lists[i] && !lists[other + other - i] ? LIST - PARAGRAPH : 0
  }
  return texts.map((_, i): Line => {
    const line = lists[i]
    const isGap = isBlank(inner[i]) && i > 0 && i < last
    const isNext = line?.isItem === true && lists[i - 1] !== undefined && lists[i - 1] !== null
    const [above, below] = isGap ? [0, 0] : [spaceTo(i, i - 1), spaceTo(i, i + 1)]
    return {
      classes: ['cm-in', ...(isCallout ? ['cm-callout'] : []), ...(isGap ? ['cm-gap'] : [])],
      style: `--in: calc(${depths[i]} * 1em + ${depths[i] - 1} * 3px${line ? ` + ${inList(line)}` : ''});` +
        `--over: ${isNext && above === 0 ? spaceUnder(lists[i - 1], line) : above}em; --under: ${below}em`,
      before: marks[i].length + (line?.before ?? 0),
      mark: 'cm-in-mark',
      markStyle: roomFor(line)
    }
  })
}

function layOut(state: EditorState, isLoose: boolean): DecorationSet {
  const { doc } = state
  const first = doc.line(1).text
  const make = isItem(first) ? list(isLoose) : QUOTE.test(first) ? quote : null
  if (!make || doc.lines > MAX_LINES) return Decoration.none
  const found: Range<Decoration>[] = []
  const texts = [...doc.iterLines()]
  let at = 0
  const styled = (style: string | undefined): { style: string } | undefined => (style === undefined ? undefined : { style })
  make(texts).forEach(({ classes, style, before, mark, markStyle }, i) => {
    if (classes.length > 0) found.push(Decoration.line({ class: classes.join(' '), attributes: styled(style) }).range(at))
    if (before > 0) found.push(Decoration.mark({ class: mark, attributes: styled(markStyle) }).range(at, at + before))
    at += texts[i].length + 1
  })
  return Decoration.set(found)
}

/** `isLoose`: the item being edited is one of a list with blank lines between its items. */
export const layout = (isLoose: boolean): StateField<DecorationSet> => StateField.define<DecorationSet>({
  create: (state) => layOut(state, isLoose),
  update: (value, tr) => (tr.docChanged ? layOut(tr.state, isLoose) : value),
  provide: (field) => EditorView.decorations.from(field)
})
