// Syntax marked does not know: math, ==highlighted== text, :emoji: shortcodes and footnotes.
import type { TokenizerAndRendererExtension, Tokens } from 'marked'
import katex from 'katex'
import { EMOJI } from '../emoji'
import { ANCHOR_PREFIX, escapeHtml } from './text'

// ---- math: $inline$, $$display$$ and ```math blocks, drawn by KaTeX ----

export const renderMath = (tex: string, display: boolean, inParagraph = false): string => {
  try {
    const out = katex.renderToString(tex, {
      displayMode: display,
      throwOnError: false,
      errorColor: '#e06c84',
      strict: 'ignore',
      trust: false,
      maxSize: 30,
      maxExpand: 300,
      output: 'htmlAndMathml'
    })
    if (!display) {
      return out
    }
    // $$…$$ inside a sentence: a <div> there would end the paragraph, so the same box as a <span>.
    return inParagraph ? `<span class="math-block">${out}</span>` : `<div class="math-block">${out}</div>\n`
  } catch {
    return `<code class="ic">${escapeHtml(tex)}</code>`
  }
}

type MathToken = Tokens.Generic & { text: string; display: boolean }

// Same rules as most Markdown tools: the opening $ is not followed by a space, the closing $ is
// not preceded by a space or followed by a digit, so "costs $5 and $6" stays text.
export const mathInline: TokenizerAndRendererExtension = {
  name: 'mathInline',
  level: 'inline',
  start: (src) => src.indexOf('$'),
  tokenizer(src): MathToken | undefined {
    const double = /^\$\$([^\n]+?)\$\$/.exec(src)
    if (double) {
      return { type: 'mathInline', raw: double[0], text: double[1].trim(), display: true }
    }
    const single = /^\$(?!\s)((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)/.exec(src)
    if (single) {
      return { type: 'mathInline', raw: single[0], text: single[1], display: false }
    }
    return undefined
  },
  renderer: (token) => renderMath((token as MathToken).text, (token as MathToken).display, true)
}

// $$, the formula and $$, with nothing after the closing $$ on its line. The formula holds no $$, so
// "$$a$$ and text" cannot run on to the next $$ further down.
const MATH_BLOCK = /^\$\$[ \t]*\n?((?:(?!\$\$)[\s\S])+?)\n?\$\$[ \t]*(?:\n|$)/

export const mathBlock: TokenizerAndRendererExtension = {
  name: 'mathBlock',
  level: 'block',
  // Only where a whole block starts a line: stopping at any $$ would cut a sentence in two, and
  // "$$x$$" inside a sentence is mathInline's.
  start(src) {
    // The first $$ is usually the block. If it is inline, skip straight to line starts.
    const first = src.indexOf('$$', 1)
    if (first < 0) return undefined
    if (src[first - 1] === '\n' && MATH_BLOCK.test(src.slice(first))) return first
    for (let i = src.indexOf('\n$$', first); i >= 0; i = src.indexOf('\n$$', i + 1)) {
      if (MATH_BLOCK.test(src.slice(i + 1))) {
        return i + 1
      }
    }
    return undefined
  },
  tokenizer(src): MathToken | undefined {
    const m = MATH_BLOCK.exec(src)
    return m ? { type: 'mathBlock', raw: m[0], text: m[1].trim(), display: true } : undefined
  },
  renderer: (token) => renderMath((token as MathToken).text, true)
}


// ---- ==highlighted== text and :emoji: shortcodes ----

type InlineToken = Tokens.Generic & { text: string }

export const markInline: TokenizerAndRendererExtension = {
  name: 'markInline',
  level: 'inline',
  start: (src) => src.indexOf('=='),
  tokenizer(src): InlineToken | undefined {
    const m = /^==(?=\S)((?:\\.|[^=\n\\]|=(?!=))+?)(?<=\S)==/.exec(src)
    return m ? { type: 'markInline', raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) } : undefined
  },
  renderer(token): string {
    return `<mark>${this.parser.parseInline(token.tokens ?? [])}</mark>`
  }
}

export const emojiInline: TokenizerAndRendererExtension = {
  name: 'emojiInline',
  level: 'inline',
  // Only at a known shortcode: stopping at every ":" would cut "https://…" in two before marked
  // could make it a link.
  start(src) {
    for (const m of src.matchAll(/:(?=([a-z0-9_+-]+):)/g)) {
      if (Object.hasOwn(EMOJI, m[1])) {
        return m.index
      }
    }
    return undefined
  },
  tokenizer(src): InlineToken | undefined {
    const m = /^:([a-z0-9_+-]+):/.exec(src)
    return m && Object.hasOwn(EMOJI, m[1]) ? { type: 'emojiInline', raw: m[0], text: EMOJI[m[1]] } : undefined
  },
  renderer: (token) => (token as InlineToken).text
}

// ---- footnotes: text[^1] and, anywhere in the file, [^1]: the note ----

export type Notes = { number: Map<string, number>; seenRef: Set<string> }
const noteId = (label: string): string => label.replace(/[^\w-]/g, '_')

/** Numbers the footnotes in the order they are first used. Needs the whole file, so it runs once up front. */
export const scanNotes = (text: string): Notes => {
  const number = new Map<string, number>()
  const seenRef = new Set<string>()
  if (!text.includes('[^')) return { number, seenRef }
  const bare = text
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n {0,3}\1[`~]*[ \t]*(?=\n|(?![\s\S]))|(?![\s\S]))/gm, '')
    .replace(/`[^`\n]*`/g, '')
  const defined = new Set<string>()
  const defs = bare.replace(/^\[\^([^\]\s]+)\]:/gm, (_all, label: string) => {
    defined.add(label)
    return ''
  })
  for (const m of defs.matchAll(/\[\^([^\]\s]+)\]/g)) {
    if (defined.has(m[1]) && !number.has(m[1])) {
      number.set(m[1], number.size + 1)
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

export const footnoteExtensions = (notes: Notes): TokenizerAndRendererExtension[] => notes.number.size === 0 ? [] : [
  {
    name: 'footnoteRef',
    level: 'inline',
    start: (src) => src.indexOf('[^'),
    tokenizer(src): NoteDef | undefined {
      const m = /^\[\^([^\]\s]+)\]/.exec(src)
      return m && notes.number.has(m[1]) ? { type: 'footnoteRef', raw: m[0], label: m[1] } : undefined
    },
    renderer(token): string {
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
      // A definition cannot start before the line with the first `]:`. Skip that prose
      // with a literal search, even if there are note references spread throughout it.
      const end = src.indexOf(']:')
      if (end < 0) return undefined
      NOTE_START.lastIndex = src.lastIndexOf('\n', end) + 1
      return NOTE_START.exec(src)?.index
    },
    tokenizer(src): NoteDef | undefined {
      // The first line, then any lines (blank ones allowed) indented by two spaces or a tab.
      const m = /^\[\^([^\]\s]+)\]:[ \t]*([^\n]*(?:\n(?:[ \t]*\n)*(?: {2,}|\t)[^\n]*)*)(?:\n|$)/.exec(src)
      if (!m || !notes.number.has(m[1])) {
        return undefined
      }
      const text = m[2].replace(/\n(?: {1,4}|\t)/g, '\n')
      return { type: 'footnoteDef', raw: m[0], label: m[1], tokens: this.lexer.blockTokens(text, []) }
    },
    renderer(token): string {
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
