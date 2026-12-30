import { listItemRanges } from './vendor/render.js'

/** The most Markdown there can be between two letters that are side by side on the page. */
const MAX_MARKS = 120

export type PartHit = { from: number; cursor: number } & (
  { kind: 'code' } | { kind: 'list'; item: HTMLElement; length: number }
)

type EditPart = {
  from: number
  to: number
  cursor: number
  codeLang?: string
  codeIndent?: string
  mount: () => { host: HTMLElement; restore: () => void }
}

type ListParent = NonNullable<Parameters<typeof listItemRanges>[1]>[number]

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

const caretIn = (root: HTMLElement, x: number, y: number): Range | null => {
  const caret = caretAtPoint(x, y)
  return caret && root.contains(caret.startContainer) ? caret : null
}

const beforeCaret = (root: HTMLElement, caret: Range): Range => {
  const before = document.createRange()
  before.setStart(root, 0)
  before.setEnd(caret.startContainer, caret.startOffset)
  return before
}

const space = /\s/

/** Matches visible text back to a source position, keeping the caret out of hidden link URLs.
 *  Undefined when the place cannot be told. */
export function sourceOffsetAt(root: HTMLElement, raw: string, x: number, y: number): number | undefined {
  if (root.querySelector('.codeblock, .table-wrap, .diagram, .katex-display, .math-block')) return undefined
  const caret = caretIn(root, x, y)
  if (!caret) return undefined
  const before = beforeCaret(root, caret)
  let at = 0
  if (root.querySelector('.callout')) {
    // The title is drawn from the [!NOTE] line, so it does not match it: compare from the body on.
    const title = root.querySelector(':scope > .callout > .callout-title')
    const body = raw.indexOf('\n') + 1
    if (!title || body === 0 || root.querySelectorAll('.callout').length > 1) return undefined
    if (title.contains(caret.startContainer)) return body - 1
    before.setStartAfter(title)
    at = body
  }
  const links = Array.from(root.querySelectorAll('a:not(.anchor), [data-img]'))
  if (links.some((link) => before.intersectsNode(link))) {
    // A prefix match might skip from a label into its URL. An exact visible suffix, with whitespace
    // ignored (Range joins paragraphs), can still locate the caret safely after the link.
    const after = document.createRange()
    after.selectNodeContents(root)
    after.setStart(caret.startContainer, caret.startOffset)
    if (links.some((link) => after.intersectsNode(link))) return undefined
    const suffix = after.toString()
    let end = raw.length
    for (let i = suffix.length - 1; i >= 0; i--) {
      if (space.test(suffix[i])) continue
      while (end > 0 && space.test(raw[end - 1])) end--
      if (end === 0 || raw[end - 1] !== suffix[i]) return undefined
      end--
    }
    return end
  }
  for (const ch of before.toString()) {
    if (space.test(ch)) continue
    const next = raw.indexOf(ch, at)
    if (next < 0 || next - at > MAX_MARKS) return undefined
    at = next + ch.length
  }
  return at
}

type CodePreview = { host: HTMLElement; from: number; to: number; length: number }
const activeCode = new WeakMap<HTMLElement, CodePreview>()
/** The indentation a code block uses: a tab if any line starts with one, else its smallest
 *  indent of two or more spaces (one space is usually alignment, as in a doc comment). */
export function codeIndentOf(code: string): string {
  let spaces = 0
  for (const m of code.matchAll(/^([ \t]+)\S/gm)) {
    if (m[1].startsWith('\t')) return '\t'
    if (m[1].length >= 2 && (spaces === 0 || m[1].length < spaces)) spaces = m[1].length
  }
  return ' '.repeat(spaces === 0 ? 2 : Math.min(spaces, 8))
}

const fence = (raw: string): RegExpExecArray | null => /^(?: {0,3})(`{3,}|~{3,})([^\n]*)\n/.exec(raw)

/** The text of a block that is just fenced code, and where it starts in the block. */
export function codeIn(block: HTMLElement, raw: string): { el: HTMLElement; from: number } | undefined {
  const el = block.querySelector<HTMLElement>(':scope > .codeblock > pre > code')
  const from = fence(raw)?.[0].length
  return el && from !== undefined && raw.startsWith(el.textContent ?? '', from) ? { el, from } : undefined
}

/** Find DOM bounds for a line without rebuilding the highlighting on either side. */
function codeRange(code: HTMLElement, from: number, to: number): Range {
  const range = document.createRange()
  range.selectNodeContents(code)
  if (from === to && from === 0) {
    range.collapse(true)
    return range
  }
  let at = 0
  let started = false
  const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const end = at + (node as Text).length
    if (!started && from <= end) {
      range.setStart(node, from - at)
      started = true
    }
    if (to <= end) {
      range.setEnd(node, to - at)
      break
    }
    at = end
  }
  return range
}

/** The same for a line of a long block, whose lines are in boxes (src/render/lineBoxes.ts): it starts where its
 *  own box does, not at the end of the one above. */
function lineRange(code: HTMLElement, from: number, to: number): Range {
  const boxes = Array.from(code.querySelectorAll<HTMLElement>(':scope > .lines > span'))
  let start = 0
  for (const box of boxes) {
    const end = start + (box.textContent ?? '').length
    if (from < end || box === boxes[boxes.length - 1]) return codeRange(box, from - start, to - start)
    start = end
  }
  return codeRange(code, from, to)
}

function codeHit(block: HTMLElement, target: HTMLElement, raw: string, x: number, y: number): PartHit | undefined {
  const pre = target.closest('pre')
  const group = pre?.closest('.codeblock')
  if (!pre || group?.parentElement !== block || block.childElementCount !== 1) return
  const code = pre.querySelector<HTMLElement>(':scope > code')
  let origin = fence(raw)?.[0].length
  if (!code || origin === undefined) return
  const caret = caretIn(code, x, y)
  const active = activeCode.get(code)
  let text: string
  let before = ''
  if (active) {
    if (!caret || active.host.contains(caret.startContainer)) return
    const prefix = beforeCaret(code, caret)
    if (prefix.intersectsNode(active.host)) {
      prefix.setStartAfter(active.host)
      text = raw.slice(origin + active.to, origin + active.length)
      origin += active.to
    } else {
      text = raw.slice(origin, origin + active.from)
    }
    before = prefix.toString()
    if (!text.startsWith(before)) return
  } else {
    text = code.textContent ?? ''
    if (!raw.startsWith(text, origin) || (!caret && text !== '')) return // Marked can dedent a fence.
    if (caret) before = beforeCaret(code, caret).toString()
  }
  const at = before.length
  const line = at === 0 ? 0 : text.lastIndexOf('\n', at - 1) + 1
  return { kind: 'code', from: origin + line, cursor: at - line }
}

function codePart(block: HTMLElement, raw: string, hit: PartHit): EditPart | undefined {
  const pre = block.querySelector<HTMLElement>(':scope > .codeblock > pre')
  const code = pre?.querySelector<HTMLElement>(':scope > code')
  const open = fence(raw)
  if (!pre || !code || !open || linelessAt(raw) !== undefined) return
  const start = open[0].length
  const text = code.textContent ?? ''
  if (!raw.startsWith(text, start)) return
  const length = text.length
  const from = hit.from - start
  if (from < 0 || from > length || (from > 0 && raw[hit.from - 1] !== '\n')) return
  const next = raw.indexOf('\n', hit.from)
  const to = next < 0 ? length : Math.min(length, next - start)
  return {
    from: hit.from,
    to: start + to,
    cursor: Math.min(hit.cursor, to - from),
    codeLang: open[2].trim(),
    codeIndent: codeIndentOf(text),
    mount() {
      const host = document.createElement('span')
      host.className = 'code-line-editor'
      const range = lineRange(code, from, to)
      const line = range.extractContents()
      range.insertNode(host)
      activeCode.set(code, { host, from, to, length })
      pre.classList.add('code-line-preview')
      return {
        host,
        restore() {
          activeCode.delete(code)
          host.replaceWith(line)
          pre.classList.remove('code-line-preview')
        }
      }
    }
  }
}

/** The lists right in `parent`, an item of a drawn list. */
export const lists = (parent: Element): Element[] => Array.from(parent.children).filter((el) => el.matches('ul, ol'))

function listHit(block: HTMLElement, target: HTMLElement, raw: string, x: number, y: number): PartHit | undefined {
  const list = block.firstElementChild
  if (!list?.matches('ul, ol') || block.childElementCount !== 1) return
  const item = target.closest('li')
  const containing = item?.parentElement
  if (!item || !containing?.matches('ul, ol')) return
  const parents: ListParent[] = []
  let level: Element = containing
  while (level !== list) {
    const parent = level.parentElement
    const outer = parent?.parentElement
    if (!parent?.matches('li') || !outer?.matches('ol, ul')) return
    parents.unshift({ item: Array.from(outer.children).indexOf(parent), list: lists(parent).indexOf(level) })
    level = outer
  }
  const ranges = listItemRanges(raw, parents)
  if (ranges.length !== containing.children.length || (ranges.length === 1 && parents.length === 0)) return
  const range = ranges[Array.from(containing.children).indexOf(item)]
  if (!range) return
  const { from, to } = range
  return { kind: 'list', from, item, length: to - from, cursor: sourceOffsetAt(item, raw.slice(from, to), x, y) ?? to - from }
}

const editItem = (item: HTMLElement, from: number, to: number, cursor: number): EditPart => ({
  from,
  to,
  cursor: Math.min(cursor, to - from),
  mount() {
    const children = Array.from(item.childNodes)
    item.classList.add('list-item-editor')
    item.replaceChildren()
    return {
      host: item,
      restore: () => {
        item.classList.remove('list-item-editor')
        item.replaceChildren(...children)
      }
    }
  }
})

function listPart(list: Element, raw: string, hit: PartHit, parents: ListParent[] = []): EditPart | undefined {
  if (!list.matches('ul, ol')) return
  const ranges = listItemRanges(raw, parents)
  if (ranges.length !== list.children.length) return
  const index = ranges.findIndex(({ from, to }) => hit.from >= from && hit.from < to)
  const item = list.children[index]
  if (!(item instanceof HTMLElement)) return
  const { from, to } = ranges[index]
  if (from !== hit.from) {
    const nested = lists(item)
    for (let i = 0; i < nested.length; i++) {
      const part = listPart(nested[i], raw, hit, [...parents, { item: index, list: i }])
      if (part) return part
    }
    return
  }
  return editItem(item, from, to, hit.cursor)
}

export function partAtPoint(block: HTMLElement, target: HTMLElement, raw: string, x: number, y: number): PartHit | undefined {
  try {
    return codeHit(block, target, raw, x, y) ?? listHit(block, target, raw, x, y)
  } catch {
    return undefined // Fall back to the whole block if a smaller part cannot be located.
  }
}

/** Where the first line of an empty code block goes, when its fences are on lines one after the other. */
export const linelessAt = (raw: string): number | undefined => /^ {0,3}(`{3,}|~{3,}).*\n(?=[ \t]*\1[`~]*$)/.exec(raw)?.[0].length

/** Where text goes on at the end of a block: before a last line that closes or underlines it. */
export const textEnd = (raw: string): number =>
  linelessAt(raw) ?? (/\n[ \t>]*(?:`{3,}|~{3,}|\$\$|=+|-{2,})[ \t]*$/.exec(raw) ?? /(?<=^\$\$[^$]+)\$\$$/.exec(raw))?.index ?? raw.length

function itemWith(list: Element, raw: string, at: number, parents: ListParent[] = []): PartHit | undefined {
  const ranges = listItemRanges(raw, parents)
  if (ranges.length !== list.children.length) return
  const index = ranges.findIndex(({ from, to }) => at >= from && at <= to)
  const item = list.children[index]
  if (!(item instanceof HTMLElement)) return
  for (const [i, nested] of lists(item).entries()) {
    const hit = itemWith(nested, raw, at, [...parents, { item: index, list: i }])
    if (hit) return hit
  }
  if (ranges.length === 1 && parents.length === 0) return // as for a click: the whole list
  const { from, to } = ranges[index]
  return { kind: 'list', item, from, length: to - from, cursor: at - from }
}

/** The line of code or list item that has offset `at` of the block, when it can be edited on its own. */
export function partWith(block: HTMLElement, raw: string, at: number): PartHit | undefined {
  const line = raw.lastIndexOf('\n', at - 1) + 1
  const code: PartHit = { kind: 'code', from: line, cursor: at - line }
  if (partAtSource(block, raw, code)) return code
  const list = block.firstElementChild
  if (!list?.matches('ul, ol') || block.childElementCount !== 1) return
  try {
    return itemWith(list, raw, at)
  } catch {
    return undefined
  }
}

export function partAtSource(block: HTMLElement, raw: string, hit: PartHit): EditPart | undefined {
  try {
    if (hit.kind === 'code') return codePart(block, raw, hit)
    if (block.contains(hit.item)) return editItem(hit.item, hit.from, hit.from + hit.length, hit.cursor)
    const list = block.firstElementChild
    return list ? listPart(list, raw, hit) : undefined
  } catch {
    return undefined
  }
}
