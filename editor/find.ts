// Find in the page: Ctrl/Cmd+F or the Find button opens a bar; matches are marked with the browser's
// highlight feature, so the text itself is never changed. Matches that span bold or link markup are
// found too, because each block's text is searched as one string.

import { blocksOf, countBefore } from './blocks'
import { el } from './dom'
import { icon } from './icon'
import { jump } from './inView'

type HighlightRegistry = { set(name: string, value: unknown): void; delete(name: string): void }
const registry = (): HighlightRegistry | null => {
  const css = (globalThis as unknown as { CSS?: { highlights?: HighlightRegistry } }).CSS
  const Highlight = (globalThis as unknown as { Highlight?: unknown }).Highlight
  return css?.highlights && typeof Highlight === 'function' ? css.highlights : null
}
const makeHighlight = (ranges: AbstractRange[]): unknown => {
  const Highlight = (globalThis as unknown as { Highlight: new (...r: AbstractRange[]) => unknown }).Highlight
  return new Highlight(...ranges)
}

const MAX_MATCHES = 5000
/** A longer selection is not something to look for. */
const MAX_PICKED = 80
// Text you cannot see (.katex-mathml is KaTeX's hidden copy of each formula, for screen readers;
// .anchor is the display:none "#" inside each heading) or that is not the file's.
const NOT_TEXT = '.copy, .anchor, script, style, .katex-mathml'

/** The text of a block as one string, and the text nodes it is made of, each with where it starts. */
type BlockText = { text: string; lower: string | null; nodes: Text[]; starts: number[] }

function readText(block: Element): BlockText {
  const nodes: Text[] = []
  const starts: number[] = []
  let text = ''
  const skips = block.querySelector(NOT_TEXT) !== null
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | (skips ? NodeFilter.SHOW_ELEMENT : 0), skips
    ? (n) => (n.nodeType === Node.TEXT_NODE ? NodeFilter.FILTER_ACCEPT : (n as Element).matches(NOT_TEXT) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP)
    : null)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    nodes.push(n as Text)
    starts.push(text.length)
    text += (n as Text).data
  }
  const lower = text.toLowerCase()
  return { text, lower: lower.length === text.length ? lower : null, nodes, starts } // some letters change length when lowercased
}

/** Every case-insensitive occurrence of `query`, block by block. Reads block text lazily so hitting
 *  MAX_MATCHES on a short query stops without walking the rest of a huge page. */
function findRanges(blocks: Element[], textOf: (block: Element) => BlockText, query: string): StaticRange[] {
  const out: StaticRange[] = []
  if (query === '') {
    return out
  }
  const lowerQuery = query.toLowerCase()
  for (const block of blocks) {
    if (out.length >= MAX_MATCHES) break
    const { text, lower, nodes, starts } = textOf(block)
    const hay = lower ?? text
    const needle = lower === null ? query : lowerQuery
    /** The node that holds the character at `p`, and the offset of `pos` in it. */
    const locate = (pos: number, p: number): [Text, number] => {
      const at = countBefore(starts, (start) => start > p) - 1
      return [nodes[at], pos - starts[at]]
    }
    for (let at = hay.indexOf(needle); at >= 0 && out.length < MAX_MATCHES; at = hay.indexOf(needle, at + needle.length)) {
      const [startContainer, startOffset] = locate(at, at)
      const [endContainer, endOffset] = locate(at + needle.length, at + needle.length - 1)
      out.push(new StaticRange({ startContainer, startOffset, endContainer, endOffset }))
    }
  }
  return out
}

export type Find = { refresh(): void }

export function mountFind(parts: {
  bar: HTMLElement
  before: HTMLElement
  scroll: HTMLElement
  docEl: HTMLElement
  /** Opens a folded section before jumping to a match inside it. */
  reveal?: (node: Node) => void
}): Find {
  const { bar, before, scroll, docEl, reveal } = parts
  const toggle = el('button', { type: 'button', class: 'icon', title: 'Find in this file (Ctrl/Cmd+F)', 'aria-label': 'Find' })
  // A magnifying glass.
  toggle.innerHTML = icon('<circle cx="6.8" cy="6.8" r="4.3"/><path d="M10 10l3.8 3.8"/>')
  const row = el('div', { id: 'find', role: 'search' })
  const input = el('input', { type: 'search', placeholder: 'Find', 'aria-label': 'Find in this file', spellcheck: 'false' })
  const count = el('span', { class: 'count', 'aria-live': 'polite' })
  const button = (title: string, shape: string): HTMLButtonElement => {
    const made = el('button', { type: 'button', class: 'icon', title })
    made.innerHTML = icon(shape)
    return made
  }
  const prev = button('Previous match (Shift+Enter)', '<path d="M8 13.5v-11M3.5 7 8 2.5 12.5 7"/>')
  const next = button('Next match (Enter)', '<path d="M8 2.5v11M3.5 9 8 13.5 12.5 9"/>')
  const close = button('Close (Esc)', '<path d="M4 4l8 8M12 4l-8 8"/>')
  row.append(input, count, prev, next, close)
  row.hidden = true
  bar.insertBefore(toggle, before)
  bar.after(row)

  let matches: StaticRange[] = []
  let index = -1

  // The text of each block, read once while the bar is open: a letter typed in it searches the strings, not
  // the page. The page is watched, as images and diagrams arrive on their own: what changes is read again.
  let read = new WeakMap<Element, BlockText>()
  const forget = (records: MutationRecord[]): void => {
    for (const { target } of records) {
      const blk = (target instanceof Element ? target : target.parentElement)?.closest('.blk')
      if (blk) read.delete(blk)
    }
  }
  const changes = new MutationObserver(forget)
  const textOf = (block: Element): BlockText => {
    const known = read.get(block)
    if (known) return known
    const text = readText(block)
    if (block !== docEl) read.set(block, text)
    return text
  }
  const searchBlocks = (): Element[] => {
    forget(changes.takeRecords())
    const blocks = blocksOf(docEl)
    return blocks.length ? blocks : [docEl]
  }

  /** Scrolls to a match. The element that holds its text can be larger than the screen, such as a long block
   *  of code: then to the match itself, down the page and along the line. */
  const goTo = ({ startContainer, startOffset, endContainer, endOffset }: StaticRange): void => {
    const around = startContainer.parentElement
    if (!around) return
    const match = document.createRange()
    match.setStart(startContainer, startOffset)
    match.setEnd(endContainer, endOffset)
    jump(around, () => {
      around.scrollIntoView({ block: 'center', inline: 'nearest' })
      const at = match.getBoundingClientRect()
      const page = scroll.getBoundingClientRect()
      if (at.top < page.top || at.bottom > page.bottom) scroll.scrollTop += (at.top + at.bottom - page.top - page.bottom) / 2
    })
    const wide = around.closest('pre, .table-wrap, .math-block, .diagram')
    const at = match.getBoundingClientRect()
    const box = wide?.getBoundingClientRect()
    if (wide && box && (at.left < box.left || at.right > box.right)) wide.scrollLeft += (at.left + at.right - box.left - box.right) / 2
  }

  /** Marks the current match and, when they are new, all of them. */
  const paint = (jump: boolean, changed: boolean): void => {
    const hl = registry()
    if (hl && changed) {
      hl.delete('find')
      if (matches.length) hl.set('find', makeHighlight(matches))
    }
    hl?.delete('find-current')
    if (index >= 0) hl?.set('find-current', makeHighlight([matches[index]])) // set last: it is drawn over the others
    count.textContent = input.value === '' ? '' : matches.length ? `${index + 1} / ${matches.length}${matches.length >= MAX_MATCHES ? '+' : ''}` : 'No results'
    if (jump && index >= 0) {
      const { startContainer, startOffset, endContainer, endOffset } = matches[index]
      if (!hl) window.getSelection()?.setBaseAndExtent(startContainer, startOffset, endContainer, endOffset) // select the match instead
      reveal?.(startContainer)
      goTo(matches[index])
    }
  }

  const search = (keepPlace: boolean, jump: boolean): void => {
    const was = index
    matches = input.value === '' ? [] : findRanges(searchBlocks(), textOf, input.value)
    index = matches.length ? (keepPlace && was >= 0 && was < matches.length ? was : 0) : -1
    paint(jump, true)
  }

  const step = (by: number): void => {
    if (!matches.length) {
      search(false, true)
      return
    }
    index = (index + by + matches.length) % matches.length
    paint(true, false)
  }

  const open = (): void => {
    row.hidden = false
    changes.observe(docEl, { childList: true, characterData: true, subtree: true })
    toggle.setAttribute('aria-pressed', 'true')
    const picked = window.getSelection()?.toString().trim() ?? ''
    if (picked && picked.length <= MAX_PICKED && !picked.includes('\n')) {
      input.value = picked
    }
    input.focus()
    input.select()
    search(false, true)
  }

  const shut = (): void => {
    // The keyboard goes on from the match, not from the top of the page.
    matches[index]?.startContainer.parentElement?.closest<HTMLElement>('.blk')?.focus({ preventScroll: true })
    row.hidden = true
    changes.disconnect()
    read = new WeakMap()
    toggle.setAttribute('aria-pressed', 'false')
    matches = []
    index = -1
    const hl = registry()
    hl?.delete('find')
    hl?.delete('find-current')
  }

  toggle.addEventListener('click', () => (row.hidden ? open() : shut()))
  close.addEventListener('click', shut)
  prev.addEventListener('click', () => step(-1))
  next.addEventListener('click', () => step(1))
  input.addEventListener('input', () => search(false, true))
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      step(event.shiftKey ? -1 : 1)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      shut()
    }
  })
  document.addEventListener('keydown', (event) => {
    const mod = event.ctrlKey || event.metaKey
    if (mod && !event.altKey && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      open()
    } else if (!row.hidden && (event.key === 'F3' || (mod && event.key.toLowerCase() === 'g'))) {
      event.preventDefault()
      step(event.shiftKey ? -1 : 1)
    }
  })

  return {
    // The page was redrawn: look again, and keep the current match where it still exists.
    refresh: () => {
      if (!row.hidden && input.value !== '') {
        search(true, false)
      }
    }
  }
}
