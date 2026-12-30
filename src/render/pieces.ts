// Cuts a file into the pieces that are drawn on their own: marked's blocks, HTML joined with the blocks it goes around,
// link definitions, and in MDX the code. After an edit, only what is near it is read again.
import type { Links, Marked, Token, Tokens } from 'marked'
import { commonEnds } from '../../editor/commonEnds'
import { tokenHasHeading } from './headings'
import { openTags } from './html'
import type { InlineQueue } from './inline'
import { splitMdx, type Segment } from './mdx'

/** A piece of the file that is drawn on its own. */
export type Piece = {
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

/** The pieces of a text, with the link definitions in them. */
type Cut = { pieces: Piece[]; defs: string[]; links: Links }

type Snapshot = {
  text: string
  base: number
  mask: number
  notesKey: string
  pieces: Piece[]
  /** Index of the first piece with an unclosed HTML tag, or Infinity. */
  firstUnclosedHtml: number
}

/** The last whole file, so that after an edit only what is near it is read again. */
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
): Cut | null => {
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

/** Adds the links in `more` to `links`; the first one of a name wins. */
export const addLinks = (links: Links, more: Links): void => {
  for (const tag in more) if (!(tag in links)) links[tag] = more[tag]
}

/** A part of an MDX file that is code: an import, an export or a component. */
const codePiece = ({ text, hoist, offset }: Segment, base: number): Piece => {
  const raw = text.trimEnd()
  const lang = hoist === 'module' ? 'js mdx-module' : 'jsx mdx-jsx'
  const token: Tokens.Code = { type: 'code', raw: '', lang, text: raw }
  return {
    from: base + offset,
    to: base + offset + raw.length,
    source: raw,
    token,
    tokenType: 'code',
    cacheTag: `${lang}\n`,
    knownHasHeading: false,
    knownSingleHeading: false
  }
}

const cutAll = (md: Marked, text: string, base: number, mdx: boolean): Cut => {
  const cut: Cut = { pieces: [], defs: [], links: Object.create(null) }
  const body = base === 0 ? text : text.slice(base)
  const segments: Segment[] = mdx ? splitMdx(body) : [{ text: body, offset: 0 }]
  for (const segment of segments) {
    if (segment.hoist) {
      cut.pieces.push(codePiece(segment, base))
      continue
    }
    const { pieces, defs, links } = lexSegment(md, segment.text, base + segment.offset, text)
    for (const p of pieces) cut.pieces.push(p)
    for (const def of defs) cut.defs.push(def)
    addLinks(cut.links, links)
  }
  return cut
}

/** The pieces of `text` from `base` on, where its front matter ends, with the link definitions in them. */
export function cutIntoPieces(md: Marked, o: {
  text: string
  base: number
  /** What else changes how a text is read: the extensions turned on, and the numbers of the notes. */
  mask: number
  notesKey: string
  mdx: boolean
  /** Whether this is the whole file, not a part of it. */
  isFile: boolean
}): Cut {
  const { text, base, mask, notesKey } = o
  if (!o.isFile || o.mdx) return cutAll(md, text, base, o.mdx)
  const cut = tryIncremental(md, text, base, mask, notesKey) ?? cutAll(md, text, base, false)
  const firstUnclosed = cut.pieces.findIndex((p) => p.hasUnclosedHtml)
  lastSnapshot = {
    text, base, mask, notesKey,
    pieces: cut.pieces.map(stripForSnapshot),
    firstUnclosedHtml: firstUnclosed < 0 ? Infinity : firstUnclosed
  }
  return cut
}
