// LaTeX's own marks for formulas, \(…\) in a line and \[…\] on its own. In Markdown they are also brackets that are
// not a link, as in \[1\], so what is between them has to look like a formula.

/** Only a formula has a command, a power, or a letter with an index or a prime. */
const SURE = /\\[a-zA-Z]|[\p{L}\p{N})}\]]\^|(?:^|[^\p{L}\p{N}_'"])\p{L}(?:_[\p{L}\p{N}{\\]|')/u
/** One of these in it makes it a formula too, unless there are words: \[--port=80\] is none. */
const SIGN = /[\p{L}\p{N})}\]|]\s*[=<>+≤≥≈≠×→]=?\s*[-\p{L}\p{N}({\[|\\]/u
const WORD = /\p{Ll}{2}\p{L}|\p{L}\p{Ll}{2}/u
/** Markdown or HTML: tools that put a backslash before every bracket put one before other signs too. After \\, the end
 *  of a row, a sign is one of the formula. */
const MARKDOWN = /(?<!\\)(?:\\\\)*\\[-.*+#<>`"]|`|<\/?[a-z]+>/i
const isFormula = (tex: string): boolean => !MARKDOWN.test(tex) && (SURE.test(tex) || (SIGN.test(tex) && !WORD.test(tex)))
/** Letters and numbers alone, such as n, 0.5, AB, 2x and f(x), are one in round brackets. Not v2, 2162 (an issue) or 1.34.0. */
const SHORT = /^(?:(?<!\p{L})[A-Z]{2,4}(?!\p{L})|(?<!\p{L})\p{L}(?![\p{L}\d])|(?<![\d.])\d{1,3}(?:\.\d+)?(?![\d.])|[-+*/|,()[\]!\s])+$/u
const isShortFormula = (tex: string): boolean => isFormula(tex) || (tex.length < 40 && SHORT.test(tex))
/** (a), (1) and (iv) at the start of a line count what follows, but not in "\(a\) is the length". */
const COUNTER = /^(?:[a-ivx]|\d{1,2})$/
const COUNTED = /[ \t]+(?!(?:is|are|denotes|represents|and|to)\b|[=,])\S/y

const ROUND = String.raw`\\\(((?:\\[^()]|[^\\])+?)\\\)`
const SQUARE = String.raw`\\\[((?:\\[^[\]]|[^\\])+?)\\\]`
const INLINE = new RegExp(`${ROUND}|${SQUARE}`, 'y')

export type BracketMath = { raw: string; tex: string; display: boolean }

/** The formula in brackets that starts at `at`; `isFirst` when only marks such as a bullet are before it on its line. */
export function bracketMathAt(text: string, at: number, isFirst: boolean): BracketMath | null {
  if (text.charCodeAt(at) !== 92) return null
  INLINE.lastIndex = at
  const m = INLINE.exec(text)
  if (!m) return null
  const display = m[2] !== undefined
  const tex = (m[1] ?? m[2]).trim()
  if (tex === '' || /\n[ \t]*\n/.test(m[0]) || !(display ? isFormula : isShortFormula)(tex)) return null
  COUNTED.lastIndex = INLINE.lastIndex
  if (!display && isFirst && COUNTER.test(tex) && COUNTED.test(text)) return null
  return { raw: m[0], tex, display }
}

// On lines of its own, up to a blank line. With the brackets on their own lines, any text is a formula.
const BLOCK = /\\\[[ \t]*(\n?)((?:(?!\\\]|\n[ \t]*\n)(?:\\[^[\]]|[^\\]))+?)(\n?)[ \t]*\\\][ \t]*(?:\n|$)/y

/** The formula in square brackets on lines of its own that starts at `at`. */
export function bracketBlockAt(text: string, at: number): BracketMath | null {
  if (text.charCodeAt(at) !== 92 || text.charCodeAt(at + 1) !== 91) return null
  BLOCK.lastIndex = at
  const m = BLOCK.exec(text)
  if (!m) return null
  const tex = m[2].trim()
  return tex !== '' && ((m[1] && m[3]) || isFormula(tex)) ? { raw: m[0], tex, display: true } : null
}

/** Whether `text` begins with one. */
export const isBracketBlock = (text: string): boolean => bracketBlockAt(text, text.search(/\S|$/)) !== null

/** The most characters looked at for the marks before a formula. */
const MARKS = 40
/** Every formula in brackets in `text`; a backslash that is escaped starts none. */
export function* allBracketMath(text: string): Generator<{ from: number; to: number }> {
  for (let at = text.indexOf('\\'); at >= 0; at = text.indexOf('\\', at)) {
    const before = at > MARKS ? text.slice(at - MARKS, at) : `\n${text.slice(0, at)}`
    const found = bracketMathAt(text, at, /\n[ \t>*+-]*$/.test(before))
    if (found) yield { from: at, to: at + found.raw.length }
    at += found ? found.raw.length : 2
  }
}
