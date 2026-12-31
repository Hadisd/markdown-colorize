// Syntax marked does not know: math (drawn by math/renderMath.ts), ==highlighted== text, :emoji: shortcodes and footnotes.
import type { TokenizerAndRendererExtension, Tokens } from 'marked'
import { bracketBlockAt, bracketMathAt } from '../../editor/bracketMath'
import { EMOJI, MAX_EMOJI_NAME } from '../emoji'
import { ANCHOR_PREFIX } from './text'

// ---- math: $inline$, $$display$$, \(…\), \[…\] and ```math blocks ----

type MathToken = Tokens.Generic & { text: string; display: boolean }

// Same rules as most Markdown tools: the opening $ is not followed by a space, the closing $ is
// not preceded by a space or followed by a digit, so "costs $5 and $6" stays text.
export const mathInline: TokenizerAndRendererExtension = {
  name: 'mathInline',
  level: 'inline',
  start: (src) => src.indexOf('$'),
  tokenizer(src): MathToken | undefined {
    if (src.charCodeAt(0) !== 36) return undefined
    const double = /^\$\$([^\n]+?)\$\$/.exec(src)
    if (double) {
      return { type: 'mathInline', raw: double[0], text: double[1].trim(), display: true }
    }
    const single = /^\$(?!\s)((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)/.exec(src)
    if (single) {
      return { type: 'mathInline', raw: single[0], text: single[1], display: false }
    }
    return undefined
  }
}

/** What a formula without $ starts with, or a \eqref to an equation. */
export const BRACKET_START = /\\(?:[([]|eqref\{)/
/** \(…\), \[…\], and \eqref{…}, in a sentence. */
export const bracketMathInline: TokenizerAndRendererExtension = {
  name: 'mathInline',
  level: 'inline',
  start: (src) => src.search(BRACKET_START),
  tokenizer(src, before): MathToken | undefined {
    const found = bracketMathAt(src, 0, before.length === 0 || before.at(-1)!.raw.endsWith('\n'))
    if (found) return { type: 'mathInline', raw: found.raw, text: found.tex, display: found.display }
    const raw = /^\\eqref\{[^{}\n]+\}/.exec(src)?.[0]
    return raw === undefined ? undefined : { type: 'mathInline', raw, text: raw, display: false }
  }
}

// $$, the formula and $$, with nothing after the closing $$ on its line. The formula holds no $$, so
// "$$a$$ and text" cannot run on to the next $$ further down.
const MATH_BLOCK = /^\$\$[ \t]*\n?((?:(?!\$\$)[\s\S])+?)\n?\$\$[ \t]*(?:\n|$)/
const MATH_BLOCK_AT = /\$\$[ \t]*\n?((?:(?!\$\$)[\s\S])+?)\n?\$\$[ \t]*(?:\n|$)/y

/** O(1) check before running MATH_BLOCK_AT: avoids copying src and scanning to EOF on unclosed $$. */
const isMathBlockAt = (src: string, at: number): boolean => {
  const close = src.indexOf('$$', at + 2)
  if (close < 0) return false
  let end = close + 2
  while (end < src.length && (src.charCodeAt(end) === 32 || src.charCodeAt(end) === 9)) end++
  if (end < src.length && src.charCodeAt(end) !== 10) return false
  MATH_BLOCK_AT.lastIndex = at
  return MATH_BLOCK_AT.test(src)
}

export const mathBlock: TokenizerAndRendererExtension = {
  name: 'mathBlock',
  level: 'block',
  // Only where a whole block starts a line: stopping at any $$ would cut a sentence in two, and
  // "$$x$$" inside a sentence is mathInline's.
  start(src) {
    // The first $$ is usually the block. If it is inline, skip straight to line starts.
    const first = src.indexOf('$$', 1)
    if (first < 0) return undefined
    if (src.charCodeAt(first - 1) === 10 && isMathBlockAt(src, first)) return first
    for (let i = src.indexOf('\n$$', first); i >= 0; i = src.indexOf('\n$$', i + 1)) {
      if (isMathBlockAt(src, i + 1)) {
        return i + 1
      }
    }
    return undefined
  },
  tokenizer(src): MathToken | undefined {
    if (src.charCodeAt(0) !== 36 || src.charCodeAt(1) !== 36 || !isMathBlockAt(src, 0)) return undefined
    const m = MATH_BLOCK.exec(src)
    return m ? { type: 'mathBlock', raw: m[0], text: m[1].trim(), display: true } : undefined
  }
}

/** \[…\] on lines of its own. */
export const bracketMathBlock: TokenizerAndRendererExtension = {
  name: 'mathBlock',
  level: 'block',
  start(src) {
    for (let i = src.indexOf('\n\\['); i >= 0; i = src.indexOf('\n\\[', i + 1)) if (bracketBlockAt(src, i + 1)) return i + 1
    return undefined
  },
  tokenizer(src): MathToken | undefined {
    const found = bracketBlockAt(src, 0)
    return found ? { type: 'mathBlock', raw: found.raw, text: found.tex, display: true } : undefined
  }
}

/** Draws the formulas with `draw`. */
export const mathRenderers = (draw: (tex: string, display: boolean, inParagraph: boolean) => string): TokenizerAndRendererExtension[] => [
  { name: 'mathInline', renderer: (token) => draw((token as MathToken).text, (token as MathToken).display, true) },
  { name: 'mathBlock', renderer: (token) => draw((token as MathToken).text, true, false) }
]

// ---- ==highlighted== text and :emoji: shortcodes ----

type InlineToken = Tokens.Generic & { text: string }

export const markInline: TokenizerAndRendererExtension = {
  name: 'markInline',
  level: 'inline',
  start: (src) => src.indexOf('=='),
  tokenizer(src): InlineToken | undefined {
    if (src.charCodeAt(0) !== 61 || src.charCodeAt(1) !== 61) return undefined
    const m = /^==(?=\S)((?:\\.|[^=\n\\]|=(?!=))+?)(?<=\S)==/.exec(src)
    return m ? { type: 'markInline', raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) } : undefined
  },
  renderer(token): string {
    return `<mark>${this.parser.parseInline(token.tokens ?? [])}</mark>`
  }
}

const isShortcodeChar = (c: number): boolean =>
  (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95 || c === 43 || c === 45

export const emojiInline: TokenizerAndRendererExtension = {
  name: 'emojiInline',
  level: 'inline',
  // Only at a known shortcode: stopping at every ":" would cut "https://…" in two before marked
  // could make it a link.
  start(src) {
    let i = src.indexOf(':')
    while (i >= 0) {
      let j = i + 1
      const limit = Math.min(src.length, j + MAX_EMOJI_NAME)
      while (j < limit && isShortcodeChar(src.charCodeAt(j))) j++
      if (j > i + 1 && j < src.length && src.charCodeAt(j) === 58) {
        if (EMOJI[src.slice(i + 1, j)] !== undefined) return i
        i = j // the closing ":" may begin the next shortcode (e.g. :nope:rocket:)
        continue
      }
      i = src.indexOf(':', i + 1)
    }
    return undefined
  },
  tokenizer(src): InlineToken | undefined {
    if (src.charCodeAt(0) !== 58) return undefined
    let j = 1
    const limit = Math.min(src.length, 1 + MAX_EMOJI_NAME)
    while (j < limit && isShortcodeChar(src.charCodeAt(j))) j++
    if (j > 1 && j < src.length && src.charCodeAt(j) === 58) {
      const emoji = EMOJI[src.slice(1, j)]
      if (emoji !== undefined) return { type: 'emojiInline', raw: src.slice(0, j + 1), text: emoji }
    }
    return undefined
  },
  renderer: (token) => (token as InlineToken).text
}

// ---- footnotes: text[^1] and, anywhere in the file, [^1]: the note ----

export type Notes = { number: Map<string, number>; seenRef: Set<string> }
const noteId = (label: string): string => label.replace(/[^\p{L}\p{N}_-]/gu, '_')

const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const NOTE_DEF_LINE = /^\[\^([^\]\s]+)\]:/
const NOTE_REF_RE = /\[\^([^\]\s]+)\]/g

const stripInlineCode = (line: string): string => {
  if (!line.includes('`')) return line
  let out = ''
  let i = 0
  while (i < line.length) {
    if (line.charCodeAt(i) !== 96) {
      const next = line.indexOf('`', i)
      if (next < 0) return out + line.slice(i)
      out += line.slice(i, next)
      i = next
    }
    let ticks = 1
    while (i + ticks < line.length && line.charCodeAt(i + ticks) === 96) ticks++
    let search = i + ticks
    let close = -1
    while (search < line.length) {
      const at = line.indexOf('`', search)
      if (at < 0) break
      let run = 1
      while (at + run < line.length && line.charCodeAt(at + run) === 96) run++
      if (run === ticks) {
        close = at + run
        break
      }
      search = at + run
    }
    if (close >= 0) {
      i = close
    } else {
      out += line.slice(i, i + ticks)
      i += ticks
    }
  }
  return out
}

/** Numbers the footnotes in the order they are first used. Needs the whole file, so it runs once up front. */
export const scanNotes = (text: string): Notes => {
  const number = new Map<string, number>()
  const seenRef = new Set<string>()
  if (!text.includes('[^')) return { number, seenRef }
  const defined = new Set<string>()
  const refs: string[] = []
  let fenceChar = ''
  let fenceLen = 0
  for (let start = 0; start <= text.length; ) {
    const nl = text.indexOf('\n', start)
    const end = nl < 0 ? text.length : nl
    const line = text.slice(start, end)
    start = nl < 0 ? text.length + 1 : nl + 1
    const f = FENCE_LINE.exec(line)
    if (fenceChar) {
      if (f && f[1][0] === fenceChar && f[1].length >= fenceLen && f[2].trim() === '') {
        fenceChar = ''
        fenceLen = 0
      }
      continue
    }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fenceChar = f[1][0]
      fenceLen = f[1].length
      continue
    }
    if (!line.includes('[^')) continue
    let rest = line
    const def = NOTE_DEF_LINE.exec(line)
    if (def) {
      defined.add(def[1])
      rest = line.slice(def[0].length)
      if (!rest.includes('[^')) continue
    }
    const clean = stripInlineCode(rest)
    NOTE_REF_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = NOTE_REF_RE.exec(clean)) !== null) refs.push(m[1])
  }
  if (defined.size === 0) return { number, seenRef }
  for (const label of refs) {
    if (defined.has(label) && !number.has(label)) {
      number.set(label, number.size + 1)
    }
  }
  for (const label of defined) {
    if (!number.has(label)) {
      number.set(label, number.size + 1) // a note nobody points to still gets a number
    }
  }
  return { number, seenRef }
}

type NoteDef = Tokens.Generic & { label: string }
const NOTE_START = /^\[\^[^\]\s]+\]:/gm

export const footnoteExtensions = (getNotes: () => Notes): TokenizerAndRendererExtension[] => [
  {
    name: 'footnoteRef',
    level: 'inline',
    start: (src) => src.indexOf('[^'),
    tokenizer(src): NoteDef | undefined {
      if (src.charCodeAt(0) !== 91 || src.charCodeAt(1) !== 94) return undefined
      const notes = getNotes()
      const m = /^\[\^([^\]\s]+)\]/.exec(src)
      return m && notes.number.has(m[1]) ? { type: 'footnoteRef', raw: m[0], label: m[1] } : undefined
    },
    renderer(token): string {
      const notes = getNotes()
      const label = (token as NoteDef).label
      const id = noteId(label)
      const first = !notes.seenRef.has(label)
      notes.seenRef.add(label)
      return (
        `<sup class="fn-ref"${first ? ` id="${ANCHOR_PREFIX}fnref-${id}"` : ''}>` +
        `<a href="#fn-${id}" data-href="#fn-${id}" title="Go to the note">${notes.number.get(label)}</a></sup>`
      )
    }
  },
  {
    name: 'footnoteDef',
    level: 'block',
    start(src) {
      // marked passes src starting at character 1 of the current paragraph, so a definition can only
      // begin after a line break (never at index 0 of src).
      const firstNl = src.indexOf('\n')
      if (firstNl < 0) return undefined
      const end = src.indexOf(']:', firstNl + 1)
      if (end < 0) return undefined
      NOTE_START.lastIndex = Math.max(firstNl + 1, src.lastIndexOf('\n', end) + 1)
      return NOTE_START.exec(src)?.index
    },
    tokenizer(src): NoteDef | undefined {
      if (src.charCodeAt(0) !== 91 || src.charCodeAt(1) !== 94) return undefined
      const notes = getNotes()
      // The first line, then any lines (blank ones allowed) indented by two spaces or a tab.
      const m = /^\[\^([^\]\s]+)\]:[ \t]*([^\n]*(?:\n(?:[ \t]*\n)*(?: {2,}|\t)[^\n]*)*)(?:\n|$)/.exec(src)
      if (!m || !notes.number.has(m[1])) {
        return undefined
      }
      const text = m[2].replace(/\n(?: {1,4}|\t)/g, '\n')
      return { type: 'footnoteDef', raw: m[0], label: m[1], tokens: this.lexer.blockTokens(text, []) }
    },
    renderer(token): string {
      const notes = getNotes()
      const label = (token as NoteDef).label
      const id = noteId(label)
      const back = `<a class="fn-back" href="#fnref-${id}" data-href="#fnref-${id}" title="Back to the text">↩</a>`
      // The link ends the note's last paragraph, as on GitHub. Beside the body it would sit level
      // with the first line, past the widest one, when the note has more than one paragraph.
      const body = this.parser.parse(token.tokens ?? []).trimEnd()
      const end = body.endsWith('</p>') ? `${body.slice(0, -4)} ${back}</p>` : `${body}${back}`
      return (
        `<div class="fn-def" id="${ANCHOR_PREFIX}fn-${id}"><span class="fn-num">${notes.number.get(label)}</span>` +
        `<div class="fn-body">${end}</div></div>\n`
      )
    }
  }
]
