// The drawn text of a block as one string, and selections as offsets into it. What the page draws
// from something other than the text itself (a formula, a badge, a footnote number) is left out.
import { nextBlock } from './blocks'

const NOT_TEXT = '.copy, .anchor, .fold, .callout-title, .fn-ref, .katex, .badge, .img-ph, [data-img]'
// Blocks whose text is not inline Markdown.
const NOT_INLINE = '.codeblock, .table-wrap, .diagram, .math-block, .mdx-module, .mdx-jsx'

/** Whether a block whose Markdown is `raw` is inline text only. */
export const isInline = (blk: Element, raw: string): boolean => !blk.querySelector(NOT_INLINE) && !/^\s*</.test(raw)

const textNodes = (root: Element): Text[] => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, (n) =>
    n.parentElement?.closest(NOT_TEXT) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
  const out: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text)
  return out
}

/** The text of `root`, and the part of it `range` covers. */
export function textOffsets(root: Element, range: Range): { text: string; from: number; to: number } | null {
  let text = ''
  let from = -1
  let to = -1
  for (const node of textNodes(root)) {
    if (range.intersectsNode(node)) {
      const start = node === range.startContainer ? range.startOffset : 0
      const end = node === range.endContainer ? range.endOffset : node.length
      if (end > start) {
        if (from < 0) from = text.length + start
        to = text.length + end
      }
    }
    text += node.data
  }
  return from < 0 ? null : { text, from, to }
}

/** The block `range` is in, when it is in one block of text only. */
export function drawnSelection(range: Range): { blk: HTMLElement; text: string; from: number; to: number } | null {
  const blockOf = (node: Node): HTMLElement | null | undefined =>
    (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.blk')
  const blk = blockOf(range.startContainer)
  // Selecting a whole paragraph can end at the very start of the next block.
  if (!blk || (blockOf(range.endContainer) !== blk && range.endOffset !== 0)) return null
  if (blockOf(range.endContainer) !== blk && nextBlock(blk) !== blockOf(range.endContainer)) return null
  if (blk.querySelector(NOT_INLINE)) return null
  const at = textOffsets(blk, range)
  return at && { blk, ...at }
}

/** Selects from..to of the text of `root`. */
export function selectDrawn(root: Element, from: number, to: number): void {
  const range = document.createRange()
  range.selectNodeContents(root)
  let at = 0
  let started = false
  for (const node of textNodes(root)) {
    const end = at + node.length
    if (!started && (from < end || (from === to && from === end))) {
      range.setStart(node, from - at)
      started = true
    }
    if (started && to <= end) {
      range.setEnd(node, to - at)
      break
    }
    at = end
  }
  const selection = getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}
