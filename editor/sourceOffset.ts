// Where a click on drawn text is in its Markdown.
import { literalBlocks, type LiteralBlock } from './literalBlocks'

/** The most Markdown there can be between two letters that are side by side on the page. */
const MAX_MARKS = 120
/** The longest address of a link that is looked at. */
const MAX_ADDRESS = 4000

/** Caret range at viewport point (x, y), using caretRangeFromPoint or the standard caretPositionFromPoint fallback. */
export const caretAtPoint = (x: number, y: number): Range | null => {
  if (typeof document.caretRangeFromPoint === 'function') {
    return document.caretRangeFromPoint(x, y)
  }
  const pos = (document as unknown as { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null })
    .caretPositionFromPoint?.(x, y)
  if (!pos) return null
  const range = document.createRange()
  range.setStart(pos.offsetNode, pos.offset)
  range.collapse(true)
  return range
}

export const caretIn = (root: HTMLElement, x: number, y: number): Range | null => {
  const caret = caretAtPoint(x, y)
  return caret && root.contains(caret.startContainer) ? caret : null
}

export const beforeCaret = (root: HTMLElement, caret: Range): Range => {
  const before = document.createRange()
  before.setStart(root, 0)
  before.setEnd(caret.startContainer, caret.startOffset)
  return before
}

const space = /\s/

/** The offset in `raw`, from `at` on, after the letters of `shown`, with Markdown between them. */
function afterLetters(shown: string, raw: string, at: number): number | undefined {
  for (const ch of shown) {
    if (space.test(ch)) continue
    const next = raw.indexOf(ch, at)
    if (next < 0 || next - at > MAX_MARKS) return undefined
    at = next + ch.length
  }
  return at
}

/** What follows the text of a link: marks that end in it, and its address or name. A bare address has nothing. */
const LINK_END = /^[^\]\n[]{0,8}\](?:\((?:[ \t]*<[^>\n]*>)?(?:[^()\n]|\([^()\n]*\))*\)|\[[^\]\n]*\])?/
const PICTURE = /!\[[^\]\n]*\](?:\((?:[ \t]*<[^>\n]*>)?(?:[^()\n]|\([^()\n]*\))*\)|\[[^\]\n]*\])?/g

/** The same for text with links and pictures among the `links` before the caret, whose addresses are not shown. */
function afterLinks(links: Element[], before: Range, raw: string, at: number): number | undefined {
  const piece = before.cloneRange()
  for (const link of links) {
    if (!before.intersectsNode(link) || link.contains(before.endContainer)) continue
    let next: number | undefined
    if (link.matches('[data-img]')) {
      PICTURE.lastIndex = at
      next = PICTURE.exec(raw) ? PICTURE.lastIndex : undefined
    } else {
      piece.setEndAfter(link)
      next = afterLetters(piece.toString(), raw, at)
      if (next !== undefined) next += LINK_END.exec(raw.slice(next, next + MAX_ADDRESS))?.[0].length ?? 0
    }
    if (next === undefined) return undefined
    at = next
    piece.setEnd(before.endContainer, before.endOffset)
    piece.setStartAfter(link)
  }
  return afterLetters(piece.toString(), raw, at)
}

const LITERAL = '.codeblock, .table-wrap, .diagram, .katex-display, .math-block'
const kindOf = (el: Element): LiteralBlock['kind'] | 'math' => (el.matches('.codeblock, .diagram') ? 'code' : el.matches('.table-wrap') ? 'table' : 'math')

/** The place of the caret in a block of code, a table or a formula drawn as `el`; `block` is where it is in `raw`. */
function insideLiteral(el: Element, block: LiteralBlock, raw: string, caret: Range): number | undefined {
  const lines = raw.slice(block.from, block.to).split('\n')
  const startOf = (line: number): number => block.from + lines.slice(0, line).join('\n').length + (line > 0 ? 1 : 0)
  const code = el.querySelector<HTMLElement>('pre > code')
  if (block.kind === 'code' && code?.contains(caret.startContainer)) {
    const shown = beforeCaret(code, caret).toString().split('\n')
    const line = (code.textContent ?? '').split('\n')[shown.length - 1]
    const own = lines[shown.length] // the first one is the fence
    return own?.endsWith(line) ? startOf(shown.length) + own.length - line.length + shown[shown.length - 1].length : undefined
  }
  const cell = (caret.startContainer.parentElement ?? el).closest<HTMLTableCellElement>('td, th')
  if (block.kind === 'table' && cell && el.contains(cell)) {
    const rows = Array.from(el.querySelectorAll('tr'))
    const row = rows.indexOf(cell.parentElement as HTMLTableRowElement)
    const line = lines[row === 0 ? 0 : row + 1] ?? ''
    const before = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)?\|?/.exec(line)![0].length
    const cells = line.slice(before).match(/(?:\\.|[^\\|])*\|?/g) ?? []
    const from = startOf(row === 0 ? 0 : row + 1) + before + cells.slice(0, cell.cellIndex).join('').length
    const at = afterLinks(Array.from(cell.querySelectorAll('a, [data-img]')), beforeCaret(cell, caret), raw, from)
    return at === undefined || at > startOf(row === 0 ? 0 : row + 1) + line.length ? undefined : at
  }
  return undefined
}

/** Matches visible text back to a source position, keeping the caret out of hidden link URLs.
 *  Undefined when the place cannot be told. */
export function sourceOffsetAt(root: HTMLElement, raw: string, x: number, y: number): number | undefined {
  const caret = caretIn(root, x, y)
  if (!caret) return undefined
  const before = beforeCaret(root, caret)
  let from = 0
  if (root.querySelector('.callout')) {
    // The title is drawn from the [!NOTE] line, so it does not match it: compare from the body on.
    const title = root.querySelector(':scope > .callout > .callout-title')
    const body = raw.indexOf('\n') + 1
    if (!title || body === 0 || root.querySelectorAll('.callout').length > 1) return undefined
    if (title.contains(caret.startContainer)) return body - 1
    before.setStartAfter(title)
    from = body
  }
  // Code, tables and formulas do not read as text. Each one drawn is one of those in the Markdown: only what is after
  // the last one above the caret is compared.
  const drawn = Array.from(root.querySelectorAll(LITERAL)).filter((el) => !el.parentElement?.closest(LITERAL))
  if (drawn.length > 0) {
    const written = literalBlocks(raw)
    if (written.length !== drawn.length || drawn.some((el, i) => kindOf(el) !== written[i].kind && kindOf(el) !== 'math')) return undefined
    const inside = drawn.findIndex((el) => el.contains(caret.startContainer))
    if (inside >= 0) return insideLiteral(drawn[inside], written[inside], raw, caret)
    const above = drawn.filter((el) => el.compareDocumentPosition(caret.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING).length
    if (above > 0) {
      before.setStartAfter(drawn[above - 1])
      from = written[above - 1].to
    }
  }
  return afterLinks(Array.from(root.querySelectorAll('a:not(.anchor), [data-img]')), before, raw, from)
}
