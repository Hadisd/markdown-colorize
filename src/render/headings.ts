// The headings in a block: whether it has any, their texts for the outline, and those already read.
import type { Token, Tokens } from 'marked'
import { plainText } from './page'

type HeadingText = { plain: string; depth: number }
/** A block that is one heading; `inner` is its HTML without the tag, which has its id. */
type SingleHeading = { depth: number; plain: string; inner: string }

/** Walks marked's tokens in page order and lists each heading, as the renderer would. */
export const collectHeadings = (tokens: Token[], out: HeadingText[] = []): HeadingText[] => {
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
export const tokenHasHeading = (token: Token): boolean => {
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

// A line that can be a heading: an ATX mark or a setext underline after any quote marks, list
// markers and indentation. A `#` in code or a link is not one, so such blocks are cached too.
const HEADING_START = /(?:[ \t>]|[*+-](?=[ \t])|\d{1,9}[.)](?=[ \t])|\[[ xX]\](?=[ \t]))*#|[ \t>]*(?:=+|-+)[ \t]*(?:\n|$)/y

/** Whether a line of `text` can be a heading. Tried at line starts only: an /m regex would try
 *  every character of a long line, such as an image written in as data. */
export const hasHeadingLine = (text: string): boolean => {
  for (let at = 0; at <= text.length; ) {
    HEADING_START.lastIndex = at
    if (HEADING_START.test(text)) return true
    const next = text.indexOf('\n', at)
    if (next < 0) return false
    at = next + 1
  }
  return false
}

// Kept by the block's Markdown, so the outline pass after each edit parses only the blocks that changed.
// Their ids are still given page by page (addHeadingText).
const MAX_KEPT = 4096
const MAX_KEY_CHARS = 100_000
const blockHeadings = new Map<string, HeadingText[]>()
const singleHeadings = new Map<string, SingleHeading>()
/** Keeps `value` under `key`; the oldest one goes when there are too many. */
const keep = <T>(kept: Map<string, T>, key: string, value: T): void => {
  if (key.length >= MAX_KEY_CHARS) return
  if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value!)
  kept.set(key, value)
}

/** The headings of the block kept under `key`, or what `find` gives, which is then kept. */
export const cachedHeadings = (key: string, find: () => HeadingText[]): HeadingText[] => {
  const single = singleHeadings.get(key)
  if (single) return [single]
  let found = blockHeadings.get(key)
  if (!found) keep(blockHeadings, key, (found = find()))
  return found
}

/** The same for a block that is one heading, with its HTML. */
export const cachedSingleHeading = (key: string, draw: () => SingleHeading | null): SingleHeading | null => {
  const cached = singleHeadings.get(key)
  if (cached) return cached
  const drawn = draw()
  if (drawn) keep(singleHeadings, key, drawn)
  return drawn
}
