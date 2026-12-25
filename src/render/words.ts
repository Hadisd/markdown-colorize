// Counting words.
import { commonEnds } from '../../editor/commonEnds'
import { FRONT_MATTER } from '../../editor/frontMatter'

// An image written into the file as data (`data:image/png;base64,…`) is not words. Converted
// documents can hold megabytes of it, which would also make counting slow.
const DATA_URL = /\bdata:[\w.+-]+\/[\w.+-]+(?:;[\w.+-]+=[^;,\s)]*)*;base64,[A-Za-z0-9+/=]+/g
const WORD_RE = /[\p{L}\p{N}'’-]+/gu

// Exact ASCII word-character table matching [\p{L}\p{N}'’-]: A-Z, a-z, 0-9, ', -
const ASCII_WORD = new Uint8Array(128)
for (let c = 48; c <= 57; c++) ASCII_WORD[c] = 1
for (let c = 65; c <= 90; c++) ASCII_WORD[c] = 1
for (let c = 97; c <= 122; c++) ASCII_WORD[c] = 1
ASCII_WORD[39] = 1 // '
ASCII_WORD[45] = 1 // -

const countSegmentWords = (part: string): number => {
  let n = 0
  let inWord = false
  let tokenStart = 0
  const len = part.length
  for (let i = 0; i < len; i++) {
    const c = part.charCodeAt(i)
    if (c < 128) {
      if (ASCII_WORD[c] === 1) {
        if (!inWord) {
          n++
          inWord = true
          tokenStart = i
        }
      } else {
        inWord = false
      }
    } else {
      // Non-ASCII character: count from the current token start to the end of this line with Unicode regex.
      const segStart = inWord ? tokenStart : i
      if (inWord) n--
      const nl = part.indexOf('\n', i)
      const segEnd = nl < 0 ? len : nl
      WORD_RE.lastIndex = 0
      const slice = part.slice(segStart, segEnd)
      while (WORD_RE.exec(slice) !== null) n++
      inWord = false
      if (nl < 0) break
      i = nl
    }
  }
  return n
}

export const countWords = (text: string): number => {
  if (!text.includes('data:')) return countSegmentWords(text)
  let n = 0
  let last = 0
  DATA_URL.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = DATA_URL.exec(text)) !== null) {
    if (m.index > last) n += countSegmentWords(text.slice(last, m.index))
    last = m.index + m[0].length
  }
  if (last < text.length) n += countSegmentWords(text.slice(last))
  return n
}

let counted = { body: '', words: 0 }
/** The words of a document without its front matter. Only the lines that changed since the last time are
 *  counted: no word runs over a line break. */
export const countFileWords = (body: string): number => {
  const was = counted.body
  if (body === was) return counted.words
  const { start, end } = commonEnds(was, body)
  const from = start === 0 ? 0 : body.lastIndexOf('\n', start - 1) + 1
  /** Where the changed lines end in `text`, whose last `end` characters are the same in both. */
  const lineEnd = (text: string): number => {
    const at = text.indexOf('\n', text.length - end)
    return at < 0 ? text.length : at
  }
  counted = { body, words: counted.words - countWords(was.slice(from, lineEnd(was))) + countWords(body.slice(from, lineEnd(body))) }
  return counted.words
}

/** The words of a document as the page counts them: front matter is not counted. */
const countBodyWords = (text: string): number => countFileWords(text.slice(FRONT_MATTER.exec(text)?.[0].length ?? 0))

/** Counts a document while one block changes. Keep the adjoining lines in the count in case
 * deleting the block or editing its edges joins words. Count the rest once per editing session.
 * Front matter is left out, as renderBlocks does. */
export function countBlockWords(before: string, after: string): (block: string) => number {
  const start = before.lastIndexOf('\n') + 1
  const nextLine = after.indexOf('\n')
  const end = nextLine < 0 ? after.length : nextLine
  const left = before.slice(start)
  const right = after.slice(0, end)
  // Front matter that closes before the block can be skipped once. If the block may open or
  // close front matter (it is at the top, or the front matter is still open), count it all.
  const front = FRONT_MATTER.exec(before)
  const skip = front?.[0].endsWith('\n') ? front[0].length : 0
  const mayTouchFront = skip === 0 && (before.length < 3 ? '---'.startsWith(before) : before.startsWith('---'))
  let fixed: number | undefined
  return (block) => {
    if (mayTouchFront && (before + block).startsWith('---')) {
      return countBodyWords(before + block + after)
    }
    const words = countWords(left + block + right)
    fixed ??= countFileWords(before.slice(skip) + block + after) - words
    return fixed + words
  }
}
