// Turns Markdown (or MDX) text into colored HTML, in blocks that know their place in the file. Bundled by
// tools/build.mjs into editor/vendor/render.js, because a plugin has no network and no bundler at run
// time. The parts are in render/.
import type { Links, Marked, Token, Tokens } from 'marked'
import { commonEnds } from '../editor/commonEnds'
import { FRONT_MATTER } from '../editor/frontMatter'
import { cachedBlockHtml, makeRoomFor } from './render/blockCache'
import { definitionPicker } from './render/definitions'
import { scanNotes } from './render/extensions'
import { frontMatterHtml } from './render/frontMatter'
import { openTags } from './render/html'
import { splitMdx, type Segment } from './render/mdx'
import { addHeadingText, formatHeading, plainText, withMarked, type TocEntry } from './render/page'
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

type InlineQueue = { src: string; tokens: Token[] }[]
type Piece = {
  from: number
  to: number
  source: string
  html?: boolean
  defs?: boolean
  token?: Token
  tokenType?: string
  inlineQueue?: InlineQueue
  cacheTag?: string
  /** Known heading presence when reused from an incremental snapshot (without `token`). */
  knownHasHeading?: boolean
  knownSingleHeading?: boolean
  hasUnclosedHtml?: boolean
  /** The link definitions this piece holds: a `defs` piece, HTML joined around some, or a quote or list. */
  defSources?: string[]
  defLinks?: Links
}

type Snapshot = {
  text: string
  base: number
  mask: number
  notesKey: string
  pieces: Piece[]
  /** Index of the first piece with an unclosed HTML tag, or Infinity. */
  firstUnclosedHtml: number
}

let lastSnapshot: Snapshot | null = null

const SAFE_BOUNDARY_TYPES = new Set(['heading', 'paragraph', 'hr', 'table', 'blockquote', 'mathBlock'])
const isSafeBoundary = (p: Piece): boolean =>
  p.tokenType !== undefined &&
  !p.defs &&
  !p.html &&
  !p.hasUnclosedHtml &&
  (SAFE_BOUNDARY_TYPES.has(p.tokenType) || (p.tokenType === 'code' && /^ {0,3}(?:`{3,}|~{3,})/.test(p.source)))
const hasBlankLineBetween = (text: string, aEnd: number, bStart: number): boolean => {
  const nl1 = text.indexOf('\n', aEnd)
  if (nl1 < 0 || nl1 >= bStart) return false
  const nl2 = text.indexOf('\n', nl1 + 1)
  return nl2 >= 0 && nl2 < bStart
}

/** The link definitions written inside a quote, list or note. They count for the whole page. */
const nestedDefs = (token: Token, out: Tokens.Def[] = []): Tokens.Def[] => {
  const inside = token.type === 'list' ? (token as Tokens.List).items : 'tokens' in token ? (token.tokens ?? []) : []
  for (const child of inside) {
    if (child.type === 'def') out.push(child as Tokens.Def)
    else nestedDefs(child, out)
  }
  return out
}

/** Lexes a single Markdown slice starting at `sliceOffset` in `text`, returning pieces and def links. */
const lexSegment = (
  md: Marked,
  segText: string,
  sliceOffset: number,
  fullText: string
): { pieces: Piece[]; defs: string[]; links: Links; fits: boolean } => {
  const segLexer = new md.Lexer(md.defaults)
  const tokens = segLexer.blockTokens(segText, segLexer.tokens)
  let at = 0
  let fits = true
  const hasLinks = Object.keys(segLexer.tokens.links).length > 0
  const found: Piece[] = []
  const defs: string[] = []
  let defStart = -1
  let defEnd = -1
  let defLinks: Links | undefined
  const flushDefs = (): void => {
    if (defStart < 0) return
    const raw = segText.slice(defStart, defEnd)
    const written = raw.trim()
    if (written !== '') {
      const from = sliceOffset + defStart + raw.length - raw.trimStart().length
      found.push({ from, to: from + written.length, source: written, defs: true, defSources: [written], defLinks })
      defs.push(written)
    }
    defStart = defEnd = -1
    defLinks = undefined
  }
  for (const token of tokens) {
    const start = segText.startsWith(token.raw, at) ? at : segText.indexOf(token.raw, at)
    if (start < 0 || (start > at && segText.slice(at, start).trim() !== '')) {
      fits = false
      break
    }
    if (token.type === 'def') {
      if (defStart < 0) {
        defStart = start
        defLinks = Object.create(null) as Links
      }
      const d = token as Tokens.Def
      if (!(d.tag in defLinks!)) defLinks![d.tag] = { href: d.href, title: d.title }
      defEnd = start + token.raw.length
    } else if (token.type !== 'space') {
      flushDefs()
      const trimmed = token.raw.trimEnd()
      const from = sliceOffset + start
      const isHtml = token.type === 'html'
      // Blocks are kept by their trimmed text. One whose token also holds the space after it is read
      // again from that text, or its HTML would depend on which draw came first.
      const holdsSpace =
        /[ \t]/.test(token.raw.slice(trimmed.length)) || (token.type === 'code' && (token as Tokens.Code).text.endsWith('\n'))
      const inner = hasLinks ? nestedDefs(token) : []
      const innerSources = inner.map((d) => d.raw.trim())
      defs.push(...innerSources)
      found.push({
        from,
        to: from + trimmed.length,
        source: trimmed,
        html: isHtml,
        ...(!holdsSpace && { token, inlineQueue: segLexer.inlineQueue }),
        tokenType: token.type,
        knownHasHeading: tokenHasHeading(token),
        knownSingleHeading: token.type === 'heading',
        hasUnclosedHtml: isHtml && openTags(trimmed) !== 0,
        ...(inner.length > 0 && {
          defSources: innerSources,
          defLinks: Object.fromEntries(inner.map((d) => [d.tag, segLexer.tokens.links[d.tag]]))
        })
      })
    }
    at = start + token.raw.length
  }
  if (fits) {
    flushDefs()
    if (at < segText.length && segText.slice(at).trim() !== '') fits = false
  }
  if (fits) {
    return { pieces: joinWrappingHtml(found, fullText), defs, links: segLexer.tokens.links, fits: true }
  }
  const whole = segText.trimEnd()
  const pieces = whole.trim() !== '' ? [{ from: sliceOffset, to: sliceOffset + whole.length, source: whole }] : []
  return { pieces, defs: [], links: segLexer.tokens.links, fits: false }
}

/** Strips transient lexer references so a snapshot holds only compact metadata. */
const stripForSnapshot = (p: Piece): Piece => ({
  from: p.from,
  to: p.to,
  source: p.source,
  html: p.html,
  defs: p.defs,
  tokenType: p.tokenType,
  knownHasHeading: p.knownHasHeading,
  knownSingleHeading: p.knownSingleHeading,
  hasUnclosedHtml: p.hasUnclosedHtml,
  defSources: p.defSources,
  defLinks: p.defLinks
})

/** Each $$ in `text`, with whether it starts and ends its line: all that decides which ones pair up. */
const dollarMarks = (text: string): string =>
  text.includes('$$') ? Array.from(text.matchAll(/(^|\n)?\$\$([ \t]*(?:\n|$))?/g), (m) => `${m[1] !== undefined}${m[2] !== undefined}`).join() : ''

/** The link definitions in `pieces`, in page order; the first one of a name wins. */
const definitionsOf = (pieces: Piece[]): { defs: string[]; links: Links } => {
  const defs: string[] = []
  const links: Links = Object.create(null)
  for (const { defSources, defLinks } of pieces) {
    if (defSources) for (const source of defSources) defs.push(source)
    for (const tag in defLinks) if (!(tag in links)) links[tag] = defLinks[tag]
  }
  return { defs, links }
}

/** Reuses unchanged prefix and suffix block lexing from the last whole-file render when safe. */
const tryIncremental = (
  md: Marked,
  text: string,
  base: number,
  mask: number,
  notesKey: string
): { pieces: Piece[]; defs: string[]; links: Links } | null => {
  const prev = lastSnapshot
  if (!prev || prev.mask !== mask || prev.notesKey !== notesKey || prev.base !== base) return null
  if (text === prev.text) {
    return { pieces: prev.pieces, ...definitionsOf(prev.pieces) }
  }
  const { start, end } = commonEnds(prev.text, text)
  // Front matter changes or edits near column 0 that could create/break front matter lex in full.
  if (start < base || (base === 0 && start < 4 && (text.startsWith('---') || prev.text.startsWith('---')))) return null
  const oldPieces = prev.pieces
  if (oldPieces.length < 4) return null

  const oldEnd = prev.text.length - end
  const delta = text.length - prev.text.length

  // Find prefix: pieces strictly before the edited block, backed up 1 extra block, separated by a blank line.
  let lo = 0
  let hi = oldPieces.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (oldPieces[mid].to < start) lo = mid + 1
    else hi = mid
  }
  let prefixCount = Math.min(Math.max(0, lo - 1), prev.firstUnclosedHtml)
  while (prefixCount > 0) {
    const last = oldPieces[prefixCount - 1]
    const next = oldPieces[prefixCount]
    if (isSafeBoundary(last) && next !== undefined && hasBlankLineBetween(prev.text, last.to, next.from)) {
      break
    }
    prefixCount--
  }
  const midFrom =
    prefixCount === 0
      ? base
      : Math.max(oldPieces[prefixCount - 1].to + 1, text.lastIndexOf('\n', oldPieces[prefixCount].from - 1) + 1)

  // Find sentinel in suffix: at least 1 block past oldEnd, separated by blank lines, safe self-delimiting block.
  let sLo = prefixCount
  let sHi = oldPieces.length
  while (sLo < sHi) {
    const mid = (sLo + sHi) >> 1
    if (oldPieces[mid].from <= oldEnd) sLo = mid + 1
    else sHi = mid
  }
  let sentinel = sLo + 1
  while (sentinel < oldPieces.length) {
    const cur = oldPieces[sentinel]
    const before = oldPieces[sentinel - 1]
    const after = oldPieces[sentinel + 1]
    if (
      isSafeBoundary(cur) &&
      hasBlankLineBetween(prev.text, before.to, cur.from) &&
      (after === undefined || hasBlankLineBetween(prev.text, cur.to, after.from))
    ) {
      break
    }
    sentinel++
  }

  const hasSuffix = sentinel < oldPieces.length
  // If we'd re-lex almost the whole file anyway, just do a normal full lex.
  if (prefixCount === 0 && !hasSuffix) return null

  const midTo = hasSuffix ? oldPieces[sentinel].to + delta : text.length
  if (midTo < midFrom) return null
  const midSlice = text.slice(midFrom, midTo)
  // A $$ block runs to the next $$, however far away, so one that comes, goes or moves on its line can
  // change any block.
  if (dollarMarks(midSlice) !== dollarMarks(prev.text.slice(midFrom, midTo - delta))) return null
  const relexed = lexSegment(md, midSlice, midFrom, text)
  if (!relexed.fits) return null
  // Any unclosed/unbalanced HTML tag in the edited region could pair with tags in prefix or suffix.
  // So could a $$ that no formula here has used.
  for (const p of relexed.pieces) {
    if (p.tokenType !== 'mathBlock' && p.source.includes('$$')) return null
    if (p.hasUnclosedHtml || (p.html && openTags(p.source) !== 0)) return null
  }
  if (hasSuffix) {
    const s = oldPieces[sentinel]
    const last = relexed.pieces.at(-1)
    if (!last || last.from !== s.from + delta || last.to !== s.to + delta || last.tokenType !== s.tokenType || last.defs) {
      return null
    }
  }

  const pieces = oldPieces.slice(0, prefixCount)
  for (const p of relexed.pieces) pieces.push(p)
  if (hasSuffix) {
    for (let i = sentinel + 1; i < oldPieces.length; i++) {
      const p = oldPieces[i]
      pieces.push({ ...p, from: p.from + delta, to: p.to + delta })
    }
  }
  return { pieces, ...definitionsOf(pieces) }
}

/** A tag that is not closed within this many pieces is taken as never closed. */
const MAX_WRAPPED = 200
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
    while (depth > 0 && j + 1 < pieces.length && j - i < MAX_WRAPPED) {
      j++
      if (pieces[j].html) {
        depth += openTags(pieces[j].source)
      }
    }
    if (j > i && depth <= 0) {
      const source = text.slice(pieces[i].from, pieces[j].to)
      const { defs, links } = definitionsOf(pieces.slice(i, j + 1))
      out.push({
        from: pieces[i].from,
        to: pieces[j].to,
        source,
        ...(defs.length > 0 && { defSources: defs, defLinks: links })
      })
      i = j
    } else {
      out.push(pieces[i])
    }
  }
  return out
}

type HeadingText = { plain: string; depth: number }
type CachedHeading = { depth: number; plain: string; inner: string }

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

/** Fast structural check on already-lexed block tokens: never false-positives on `# comment` inside code. */
const tokenHasHeading = (token: Token): boolean => {
  if (token.type === 'heading') return true
  if (token.type === 'list') {
    for (const item of (token as Tokens.List).items) {
      for (const child of item.tokens) if (tokenHasHeading(child)) return true
    }
    return false
  }
  if ((token.type === 'blockquote' || token.type === 'footnoteDef') && 'tokens' in token && Array.isArray(token.tokens)) {
    for (const child of token.tokens) if (tokenHasHeading(child)) return true
  }
  return false
}

/** Hydrates only the inline tokens belonging to a single uncached block token, skipping re-block-lexing. */
const fillInline = (token: Token, lexer: InstanceType<Marked['Lexer']>, inlineSrc: Map<Token[], string>): void => {
  if (token.type === 'table') {
    const t = token as Tokens.Table
    for (const cell of t.header) {
      const src = inlineSrc.get(cell.tokens)
      if (src !== undefined) {
        inlineSrc.delete(cell.tokens)
        lexer.inlineTokens(src, cell.tokens)
      }
    }
    for (const row of t.rows) {
      for (const cell of row) {
        const src = inlineSrc.get(cell.tokens)
        if (src !== undefined) {
          inlineSrc.delete(cell.tokens)
          lexer.inlineTokens(src, cell.tokens)
        }
      }
    }
    return
  }
  if (token.type === 'list') {
    for (const item of (token as Tokens.List).items) {
      for (const child of item.tokens) fillInline(child, lexer, inlineSrc)
    }
    return
  }
  if ('tokens' in token && Array.isArray(token.tokens)) {
    const src = inlineSrc.get(token.tokens)
    if (src !== undefined) {
      inlineSrc.delete(token.tokens)
      lexer.inlineTokens(src, token.tokens)
    } else {
      for (const child of token.tokens) fillInline(child, lexer, inlineSrc)
    }
  }
}

/** Fills in one block. The lexer is shared by the page, so what a block leaves open (an <a> or <pre>
 *  without its closing tag) is forgotten first: it would stop the links in every block after it. */
const hydrateToken = (token: Token, lexer: InstanceType<Marked['Lexer']>, inlineSrc: Map<Token[], string>): void => {
  lexer.state.inLink = false
  lexer.state.inRawBlock = false
  fillInline(token, lexer, inlineSrc)
}

// The headings of a block, by its Markdown, so the outline pass after each edit parses only the
// blocks that changed. Their ids are still given page by page (addHeadingText).
const MAX_HEADING_BLOCKS = 4096
const blockHeadings = new Map<string, HeadingText[]>()
const singleHeadings = new Map<string, CachedHeading>()

// Cache parsed link reference definitions for `options.definitions` across repeated single-block renders.
let cachedExternalDefs = { source: '', links: Object.create(null) as Links }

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
  const text = source.includes('\r') ? source.replace(/\r\n?/g, '\n') : source
  makeRoomFor(text.length)
  const toc: TocEntry[] = []
  const notes = scanNotes(text)
  return withMarked(toc, new Map(), mdx, notes, text, ({ md, parser, mask }) => {
    const blocks: Block[] = []
    const front = text.startsWith('---') ? FRONT_MATTER.exec(text) : null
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
    const body = base === 0 ? text : text.slice(base)
    const defs: string[] = []
    const pending: Piece[] = []
    const inlineLexer = new md.Lexer(md.defaults)
    const links = inlineLexer.tokens.links

    // External definitions (from `options.definitions`) come first so first-definition-wins holds.
    const extDefs = options.definitions ?? ''
    if (extDefs.trim() !== '') {
      if (cachedExternalDefs.source !== extDefs) {
        const defLexer = new md.Lexer(md.defaults)
        defLexer.blockTokens(extDefs, defLexer.tokens)
        cachedExternalDefs = { source: extDefs, links: defLexer.tokens.links }
      }
      Object.assign(links, cachedExternalDefs.links)
    }

    const notesKey = notes.number.size === 0 ? '' : Array.from(notes.number.entries(), ([k, v]) => `${k}=${v}`).join('\u0001')
    const canSnapshot = !mdx && options.definitions === undefined
    const reused = canSnapshot ? tryIncremental(md, text, base, mask, notesKey) : null
    if (reused) {
      pending.push(...reused.pieces)
      defs.push(...reused.defs)
      for (const tag in reused.links) {
        if (!(tag in links)) links[tag] = reused.links[tag]
      }
    } else {
      const segments: Segment[] = mdx ? splitMdx(body) : [{ text: body, offset: 0 }]
      for (const seg of segments) {
        if (seg.hoist) {
          const raw = seg.text.trimEnd()
          const lang = seg.hoist === 'module' ? 'js mdx-module' : 'jsx mdx-jsx'
          const codeToken: Tokens.Code = { type: 'code', raw: '', lang, text: raw }
          pending.push({
            from: base + seg.offset,
            to: base + seg.offset + raw.length,
            source: raw,
            token: codeToken,
            tokenType: 'code',
            cacheTag: `${lang}\n`,
            knownHasHeading: false,
            knownSingleHeading: false
          })
          continue
        }
        const lexed = lexSegment(md, seg.text, base + seg.offset, text)
        for (const tag in lexed.links) {
          if (!(tag in links)) links[tag] = lexed.links[tag]
        }
        defs.push(...lexed.defs)
        pending.push(...lexed.pieces)
      }
    }

    if (canSnapshot) {
      let firstUnclosedHtml = Infinity
      const snapPieces = pending.map((p, i) => {
        if (p.hasUnclosedHtml && firstUnclosedHtml === Infinity) firstUnclosedHtml = i
        return stripForSnapshot(p)
      })
      lastSnapshot = { text, base, mask, notesKey, pieces: snapPieces, firstUnclosedHtml }
    }

    const own = defs.join('\n')
    const all = extDefs.trim() !== '' ? (own !== '' ? `${extDefs}\n${own}` : extDefs) : own
    const hasDefs = all !== ''
    const usedBy = hasDefs ? definitionPicker(all) : null
    // What else changes how a block is drawn: MDX, and which extensions this page turned on (without notes bit).
    const switches = `${mask & 31}\n`
    const hasNotes = notes.number.size > 0
    const queueMaps = new WeakMap<InlineQueue, Map<Token[], string>>()
    const getInlineSrc = (queue: InlineQueue): Map<Token[], string> => {
      let map = queueMaps.get(queue)
      if (!map) {
        map = new Map()
        for (const entry of queue) map.set(entry.tokens, entry.src)
        queueMaps.set(queue, map)
      }
      return map
    }
    const defsFor = (p: Piece): string => {
      if (!usedBy) return ''
      const t = p.tokenType
      if (t === 'code' || t === 'hr' || t === 'mathBlock') return ''
      return usedBy(p.source)
    }

    for (const p of pending) {
      if (p.defs) {
        const html = options.metaOnly ? '' : `<div class="link-defs">${escapeHtml(p.source)}</div>\n`
        blocks.push({ from: p.from, to: p.to, html })
        continue
      }
      if (options.metaOnly) {
        const hasHead =
          p.knownHasHeading !== undefined
            ? p.knownHasHeading
            : hasHeadingLine(p.source) || (hasNotes && p.source.includes('[^'))
        if (hasHead) {
          const used = defsFor(p)
          const markdown = used ? `${used}\n\n${p.source}` : p.source
          const key = hasNotes && markdown.includes('[^') ? null : switches + markdown
          const single = key !== null && p.knownSingleHeading ? singleHeadings.get(key) : undefined
          if (single) {
            addHeadingText(single.plain, single.depth)
          } else {
            let found = key === null ? undefined : blockHeadings.get(key)
            if (!found) {
              if (p.token && p.inlineQueue) {
                hydrateToken(p.token, inlineLexer, getInlineSrc(p.inlineQueue))
                found = collectHeadings([p.token])
              } else {
                found = collectHeadings(md.lexer(markdown))
              }
              if (key !== null && key.length < 100_000) {
                if (blockHeadings.size >= MAX_HEADING_BLOCKS) blockHeadings.delete(blockHeadings.keys().next().value!)
                blockHeadings.set(key, found)
              }
            }
            for (const h of found) addHeadingText(h.plain, h.depth)
          }
        }
        blocks.push({ from: p.from, to: p.to, html: '' })
        continue
      }

      const used = defsFor(p)
      const markdown = used ? `${used}\n\n${p.source}` : p.source
      const hasNote = hasNotes && markdown.includes('[^')

      // Standalone heading blocks: cache their parsed inner HTML and plain text so redraws only renumber ids.
      if (p.knownSingleHeading && !hasNote) {
        const key = switches + markdown
        let cached = singleHeadings.get(key)
        if (!cached) {
          let h: Tokens.Heading | undefined
          if (p.token) {
            if (p.inlineQueue) hydrateToken(p.token, inlineLexer, getInlineSrc(p.inlineQueue))
            h = p.token as Tokens.Heading
          } else {
            const lexed = md.lexer(markdown)
            h = lexed.find((t): t is Tokens.Heading => t.type === 'heading')
          }
          if (h) {
            cached = { depth: h.depth, plain: plainText(h.tokens), inner: parser.parseInline(h.tokens) }
            if (key.length < 100_000) {
              if (singleHeadings.size >= MAX_HEADING_BLOCKS) singleHeadings.delete(singleHeadings.keys().next().value!)
              singleHeadings.set(key, cached)
            }
          }
        }
        if (cached) {
          const id = addHeadingText(cached.plain, cached.depth)
          blocks.push({ from: p.from, to: p.to, html: formatHeading(cached.depth, id, cached.inner) })
          continue
        }
      }

      const hasHead = p.knownHasHeading !== undefined ? p.knownHasHeading : hasHeadingLine(markdown)
      const pageWide = hasHead || hasNote
      const parse = (): string => {
        if (p.token) {
          if (p.inlineQueue) hydrateToken(p.token, inlineLexer, getInlineSrc(p.inlineQueue))
          return parser.parse([p.token])
        }
        return md.parse(markdown, { async: false }) as string
      }
      const cacheKey = switches + (p.cacheTag ?? '') + markdown
      blocks.push({ from: p.from, to: p.to, html: pageWide ? parse() : cachedBlockHtml(cacheKey, parse) })
    }
    blocks.sort((a, b) => a.from - b.from)
    // A piece of a file is not counted.
    const words = options.definitions === undefined ? countFileWords(body) : 0
    return { blocks, toc, words, definitions: own }
  })
}
