// Turns Markdown (or MDX) text into colored HTML, in blocks that know their place in the file. Bundled by
// tools/build.mjs into editor/vendor/render.js, because a plugin has no network and no bundler at run
// time. The parts are in render/.
import type { Token, Tokens } from 'marked'
import { FRONT_MATTER } from '../editor/frontMatter'
import { cachedBlockHtml, makeRoomFor } from './render/blockCache'
import { definitionPicker } from './render/definitions'
import { scanNotes } from './render/extensions'
import { frontMatterHtml } from './render/frontMatter'
import { openTags } from './render/html'
import { splitMdx, type Segment } from './render/mdx'
import { makeMarked, plainText, type TocEntry } from './render/page'
import { escapeHtml } from './render/text'
import { countFileWords } from './render/words'

export { highlight as highlightCode } from './render/highlight'
export { listItemRanges } from './render/listItems'
export { ANCHOR_PREFIX } from './render/text'
export { countBlockWords } from './render/words'

export type RenderOptions = {
  mdx?: boolean
  /** The file's link reference definitions, for a piece of it drawn on its own (one edited block). */
  definitions?: string
  /** Return source ranges, outline, word count and definitions without generating HTML. */
  metaOnly?: boolean
}

/** One top-level piece of the page. `from` and `to` are offsets into the normalized text (line
 *  endings as \n), where text.slice(from, to) is exactly the Markdown that produced `html`. */
export type Block = { from: number; to: number; html: string }
export type BlockRender = {
  blocks: Block[]
  toc: TocEntry[]
  /** Of the whole text; 0 for a piece drawn with `RenderOptions.definitions`. */
  words: number
  /** The text's own link reference definitions ([id]: url), for `RenderOptions.definitions`. */
  definitions: string
}

// ---- HTML that wraps blocks: <p align="center"> or <details> with blank lines inside ----

type Piece = { from: number; to: number; source: string; html?: boolean; defs?: boolean }

/**
 * Markdown cuts `<p align="center">`, a blank line, an image, a blank line and `</p>` into three
 * pieces; GitHub joins their HTML back into one element. Drawn as separate blocks the browser would
 * close the tag at once and lose the centering, so from an HTML piece that opens a tag to the piece
 * that closes it is kept as one block. A tag that is never closed is left as it was.
 */
const joinWrappingHtml = (pieces: Piece[], text: string): Piece[] => {
  const out: Piece[] = []
  for (let i = 0; i < pieces.length; i++) {
    let depth = pieces[i].html ? openTags(pieces[i].source) : 0
    let j = i
    while (depth > 0 && j + 1 < pieces.length && j - i < 200) {
      j++
      if (pieces[j].html) {
        depth += openTags(pieces[j].source)
      }
    }
    if (j > i && depth <= 0) {
      out.push({ from: pieces[i].from, to: pieces[j].to, source: text.slice(pieces[i].from, pieces[j].to) })
      i = j
    } else {
      out.push(pieces[i])
    }
  }
  return out
}

type HeadingText = { plain: string; depth: number }

/** Walks marked's tokens in page order and lists each heading, as the renderer would. */
const collectHeadings = (tokens: Token[], out: HeadingText[] = []): HeadingText[] => {
  for (const t of tokens) {
    if (t.type === 'heading') {
      out.push({ plain: plainText((t as Tokens.Heading).tokens), depth: (t as Tokens.Heading).depth })
      continue
    }
    if (t.type === 'list') {
      for (const item of (t as Tokens.List).items) {
        collectHeadings(item.tokens, out)
      }
    } else if ('tokens' in t && Array.isArray(t.tokens)) {
      collectHeadings(t.tokens, out)
    }
  }
  return out
}

// The headings of a block, by its Markdown, so the outline pass after each edit parses only the
// blocks that changed. Their ids are still given page by page (addHeadingText).
const MAX_HEADING_BLOCKS = 4096
const blockHeadings = new Map<string, HeadingText[]>()

// A line that can be a heading: an ATX mark or a setext underline after any quote marks, list
// markers and indentation. A `#` in code or a link is not one, so such blocks are cached too.
const HEADING_START = /(?:[ \t>]|[*+-](?=[ \t])|\d{1,9}[.)](?=[ \t])|\[[ xX]\](?=[ \t]))*#|[ \t>]*(?:=+|-+)[ \t]*(?:\n|$)/y

/** Whether a line of `text` can be a heading. Tried at line starts only: an /m regex would try
 *  every character of a long line, such as an image written in as data. */
const hasHeadingLine = (text: string): boolean => {
  for (let at = 0; at <= text.length; ) {
    HEADING_START.lastIndex = at
    if (HEADING_START.test(text)) return true
    const next = text.indexOf('\n', at)
    if (next < 0) return false
    at = next + 1
  }
  return false
}

/**
 * Renders the page as blocks, so the editor can swap one block for an editable copy of its own
 * Markdown. Each block is parsed on its own; the link reference definitions are put in front of
 * every block that may use them, so reference links still work.
 */
export function renderBlocks(source: string, options: RenderOptions = {}): BlockRender {
  const mdx = options.mdx === true
  const text = source.replace(/\r\n?/g, '\n')
  makeRoomFor(text.length)
  const toc: TocEntry[] = []
  const { md, addHeadingText } = makeMarked(toc, new Map(), mdx, scanNotes(text), text)
  // Splitting and finding definitions only require block tokens. Inline parsing is done later,
  // with the reference definitions each piece actually uses.
  // marked 16+ gives each definition a `def` token; drop them, as `gap` finds definitions itself.
  const lexBlocks = (src: string): Token[] => new md.Lexer(md.defaults).blockTokens(src).filter((t) => t.type !== 'def')
  const blocks: Block[] = []
  const front = FRONT_MATTER.exec(text)
  let base = 0
  if (front) {
    const raw = front[0].trimEnd()
    blocks.push({
      from: 0,
      to: raw.length,
      html: options.metaOnly ? '' : frontMatterHtml(front[1])
    })
    base = front[0].length
  }
  const body = text.slice(base)
  const segments: Segment[] = mdx ? splitMdx(body) : [{ text: body, offset: 0 }]
  const defs: string[] = []
  const pending: Piece[] = []
  for (const seg of segments) {
    if (seg.hoist) {
      const raw = seg.text.trimEnd()
      const fence = seg.hoist === 'module' ? 'js mdx-module' : 'jsx mdx-jsx'
      // A fence longer than any run of backticks inside, so a ``` in the component cannot close it.
      const ticks = '`'.repeat(Math.max(3, ...Array.from(raw.matchAll(/`+/g), (m) => m[0].length + 1)))
      pending.push({ from: base + seg.offset, to: base + seg.offset + raw.length, source: `${ticks}${fence}\n${raw}\n${ticks}\n` })
      continue
    }
    let at = 0 // where in seg.text the next token may start
    let fits = true
    const found: Piece[] = []
    // marked keeps no token for a link reference definition (only the link, for the parser), so the
    // text up to `end` may be definitions and blank lines; anything else and offsets are off. The
    // definitions draw nothing, so they get a block that shows them as written, to be clicked.
    const gap = (end: number): boolean => {
      const raw = seg.text.slice(at, end)
      const written = raw.trim()
      if (written === '') {
        return true
      }
      if (!lexBlocks(raw).every((t) => t.type === 'space')) {
        return false
      }
      const from = base + seg.offset + at + raw.length - raw.trimStart().length
      found.push({ from, to: from + written.length, source: written, defs: true })
      defs.push(written)
      return true
    }
    for (const token of lexBlocks(seg.text)) {
      const start = seg.text.startsWith(token.raw, at) ? at : seg.text.indexOf(token.raw, at)
      if (start < 0 || !gap(start)) {
        fits = false
        break
      }
      if (token.type !== 'space') {
        const trimmed = token.raw.trimEnd()
        const from = base + seg.offset + start
        found.push({ from, to: from + trimmed.length, source: trimmed, html: token.type === 'html' })
      }
      at = start + token.raw.length
    }
    if (fits && gap(seg.text.length)) {
      pending.push(...joinWrappingHtml(found, text))
    } else {
      // The parser's pieces do not add up to the text, so offsets cannot be trusted: one block.
      const whole = seg.text.trimEnd()
      if (whole.trim() !== '') {
        pending.push({ from: base + seg.offset, to: base + seg.offset + whole.length, source: whole })
      }
    }
  }
  const own = defs.join('\n')
  const all = [options.definitions ?? '', own].filter((d) => d.trim() !== '').join('\n')
  const usedBy = definitionPicker(all)
  // What else changes how a block is drawn: MDX, and which extensions this page turned on.
  const switches = `${mdx ? 1 : 0}${text.includes('$$') ? 1 : 0}${text.includes('$') ? 1 : 0}\n`
  for (const p of pending) {
    if (p.defs) {
      const html = options.metaOnly ? '' : `<div class="link-defs">${escapeHtml(p.source)}</div>\n`
      blocks.push({ from: p.from, to: p.to, html })
      continue
    }
    // In front, a blank line apart, where a code fence left open at the end cannot swallow them; and
    // only the ones this block may use, so a file with many references is not parsed again per block.
    const used = usedBy(p.source)
    const markdown = used ? `${used}\n\n${p.source}` : p.source
    if (options.metaOnly) {
      // A footnote's text can hold a heading too, after its `[^1]:`.
      if (hasHeadingLine(markdown) || markdown.includes('[^')) {
        // Footnote marks change how a heading's text is read, and depend on the page: not kept.
        const key = markdown.includes('[^') ? null : switches + markdown
        let found = key === null ? undefined : blockHeadings.get(key)
        if (!found) {
          found = collectHeadings(md.lexer(markdown))
          if (key !== null && key.length < 100_000) {
            if (blockHeadings.size >= MAX_HEADING_BLOCKS) blockHeadings.delete(blockHeadings.keys().next().value!)
            blockHeadings.set(key, found)
          }
        }
        for (const h of found) addHeadingText(h.plain, h.depth)
      }
      blocks.push({ from: p.from, to: p.to, html: '' })
      continue
    }
    const parse = (): string => md.parse(markdown, { async: false }) as string
    const pageWide = hasHeadingLine(markdown) || markdown.includes('[^')
    blocks.push({ from: p.from, to: p.to, html: pageWide ? parse() : cachedBlockHtml(switches + markdown, parse) })
  }
  blocks.sort((a, b) => a.from - b.from)
  // A piece of a file is not counted.
  const words = options.definitions === undefined ? countFileWords(body) : 0
  return { blocks, toc, words, definitions: own }
}
