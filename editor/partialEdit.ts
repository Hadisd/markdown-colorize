import { listItemRanges } from './vendor/render.js'
import { isBracketBlock } from './bracketMath'
import { beforeCaret, caretIn, sourceOffsetAt } from './sourceOffset'

export type PartHit = { from: number; cursor: number } & (
  { kind: 'code' } | { kind: 'list'; item: HTMLElement; length: number }
)

type EditPart = {
  from: number
  to: number
  cursor: number
  codeLang?: string
  codeIndent?: string
  isLoose?: boolean
  mount: () => { host: HTMLElement; restore: () => void }
}

type ListParent = NonNullable<Parameters<typeof listItemRanges>[1]>[number]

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
  return { kind: 'list', from, item, length: to - from, cursor: sourceOffsetAt(item, raw.slice(from, to), x, y) ?? textEnd(raw.slice(from, to)) }
}

/** The space above or below an item: also that of what stands at its edge, which goes when the item is opened. */
function spaceAt(item: Element, side: 'top' | 'bottom'): number {
  let space = 0
  for (let el: Element | null = item; el; ) {
    const style = getComputedStyle(el)
    space = Math.max(space, parseFloat(side === 'top' ? style.marginTop : style.marginBottom))
    const inside: ChildNode[] = el.matches('li, ul, ol') ? Array.from(el.childNodes).filter((node) => node.textContent!.trim() !== '') : []
    const edge = inside.at(side === 'top' ? 0 : -1)
    el = edge instanceof Element ? edge : null
  }
  return space
}

const editItem = (item: HTMLElement, from: number, to: number, cursor: number): EditPart => ({
  from,
  to,
  cursor: Math.min(cursor, to - from),
  isLoose: item.querySelector(':scope > p') !== null,
  mount() {
    const children = Array.from(item.childNodes)
    item.style.marginBlock = `${spaceAt(item, 'top')}px ${spaceAt(item, 'bottom')}px`
    item.classList.add('list-item-editor')
    item.replaceChildren()
    return {
      host: item,
      restore: () => {
        item.classList.remove('list-item-editor')
        item.style.marginBlock = ''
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
  linelessAt(raw) ?? (/\n[ \t>]*(?:`{3,}|~{3,}|\$\$|\\\]|=+|-{2,})[ \t]*$/.exec(raw) ?? /(?<=^\$\$[^$]+)\$\$$/.exec(raw) ?? (isBracketBlock(raw) ? /\\\]$/.exec(raw) : null))?.index ?? raw.length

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
