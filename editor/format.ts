// Bold, italic and the other inline formats, as edits to Markdown text: which formats a selection
// has, how to put one on or take it off, and where text selected on the drawn page is in the source.
import { allBracketMath, isBracketBlock } from './bracketMath'

export type Format = 'bold' | 'italic' | 'strike' | 'mark' | 'code' | 'link'
/** Replace from..to with `insert`, then select selFrom..selTo of the new text. */
export type FormatEdit = { from: number; to: number; insert: string; selFrom: number; selTo: number }

type Marker = [from: number, to: number]
type Span = { kind: Format; open: Marker; close: Marker }

const MARK: Record<Exclude<Format, 'link'>, string> = { bold: '**', italic: '*', strike: '~~', mark: '==', code: '`' }
/** Only a few markers can be between two letters that are side by side on the page. */
const MAX_MARKERS = 12
const FILL = '\uFFFC' // stands for text that holds no markers, but is not a space either
// What starts a line before its text: quote marks, then a heading or list mark, then a task box.
export const LINE_START = /^[ \t]*(?:>[ \t]?)*[ \t]*(?:(?:#{1,6}|[-*+]|\d{1,9}[.)])[ \t]+)?(?:\[[ xX]\][ \t]+)?/
/** Where a link goes, after its text: `(address)`, with brackets in it or not, or `[name]`. */
export const LINK_TARGET = String.raw`(?:\([^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)|\[[^\]\n]*\])`
const LINK = new RegExp(String.raw`(!?)\[((?:[^[\]\n]|\[[^\]\n]*\])*)\](${LINK_TARGET})`, 'g')
const MATH = /\$\$[^\n]+?\$\$|\$(?!\s)(?:\\.|[^\\$\n])+?(?<!\s)\$(?!\d)/g

/** How much of the Markdown `raw` stands before its text: the marks of LINE_START, but not a task box alone, which is text. */
export function markLength(raw: string): number {
  const [mark] = LINE_START.exec(raw)!
  return /^[ \t]*\[/.test(mark) ? 0 : mark.length
}

/** Whether `text` is a web address and nothing else. */
export const isWebAddress = (text: string): boolean => /^https?:\/\/\S+$/.test(text)

const blank = (text: string, from: number, to: number, fill: string): string =>
  text.slice(0, from) + fill.repeat(to - from) + text.slice(to)

/** Every inline format in `source`, with the place of its markers. */
function spansOf(source: string): Span[] {
  const spans: Span[] = []
  let text = source
  for (const { from, to } of allBracketMath(source)) text = blank(text, from, to, FILL)
  text = text.replace(/\\[^\w\s]/g, FILL + FILL)
  for (const m of text.matchAll(/(?<!`)(`+)(?!`)((?:(?!\n[ \t]*\n)[\s\S])*?[^`])\1(?!`)/g)) {
    const end = m.index + m[0].length
    spans.push({ kind: 'code', open: [m.index, m.index + m[1].length], close: [end - m[1].length, end] })
    text = blank(text, m.index, end, FILL)
  }
  for (const m of text.matchAll(MATH)) text = blank(text, m.index, m.index + m[0].length, FILL)
  for (const m of text.matchAll(LINK)) {
    const end = m.index + m[0].length
    const close = end - m[3].length - 1
    if (!m[1]) spans.push({ kind: 'link', open: [m.index, m.index + 1], close: [close, end] })
    text = blank(text, m[1] ? m.index : close, end, FILL)
  }
  for (const m of text.matchAll(/<[^<>\n]+>|https?:\/\/[^\s*~<>]+/g)) text = blank(text, m.index, m.index + m[0].length, FILL)
  for (const [kind, mark] of [['strike', '~~'], ['mark', '==']] as const) {
    for (const m of text.matchAll(new RegExp(`${mark}(?=\\S)(?:(?!${mark}|\\n[ \\t]*\\n)[\\s\\S])+?(?<=\\S)${mark}`, 'g'))) {
      const end = m.index + m[0].length
      spans.push({ kind, open: [m.index, m.index + 2], close: [end - 2, end] })
    }
  }
  for (const char of ['*', '_']) {
    const runs = [...text.matchAll(char === '*' ? /\*+/g : /_+/g)].map((m) => ({ from: m.index, to: m.index + m[0].length }))
    for (const kind of ['bold', 'italic'] as const) {
      let open: Marker | null = null
      for (const { from, to } of runs) {
        if (kind === 'bold' ? to - from < 2 : (to - from) % 2 === 0) continue
        if (open && /\n[ \t]*\n/.test(text.slice(open[1], from))) open = null
        const before = text[from - 1] ?? ' '
        const after = text[to] ?? ' '
        const word = char === '_' // snake_case is not emphasis
        if (open && /\S/.test(before) && !(word && /\w/.test(after))) {
          // In ***x*** the outer two are the bold ones.
          spans.push({ kind, open, close: kind === 'bold' ? [to - 2, to] : [from, from + 1] })
          open = null
        } else if (/\S/.test(after) && !(word && /\w/.test(before))) {
          open = kind === 'bold' ? [from, from + 2] : [to - 1, to]
        }
      }
    }
  }
  return spans
}

type Found = { from: number; to: number; spans: Span[]; on: (kind: Format) => Span | undefined }

/** The selection as whole pieces of Markdown, or null when inline formats cannot cover it. */
function resolve(text: string, from: number, to: number): Found | null {
  const trim = (): void => {
    while (from < to && /\s/.test(text[from])) from++
    while (to > from && /\s/.test(text[to - 1])) to--
  }
  trim()
  const lineFrom = text.lastIndexOf('\n', from - 1) + 1
  from = Math.max(from, lineFrom + LINE_START.exec(text.slice(lineFrom))![0].length)
  trim()
  // A format ends with its paragraph or list item.
  if (from >= to || /\n[ \t]*(?:\n|>|#{1,6}[ \t]|[-*+][ \t]|\d{1,9}[.)][ \t]|\|)/.test(text.slice(from, to))) return null
  const spans = spansOf(text)
  const around = (s: Span): boolean => s.open[1] <= from && to <= s.close[0]
  // A selection across one end of a format takes all of it in, so formats never cross.
  for (let grew = true; grew;) {
    grew = false
    for (const s of spans) {
      const inside = from <= s.open[0] && s.close[1] <= to
      if (inside || around(s) || s.close[1] <= from || to <= s.open[0]) continue
      from = Math.min(from, s.open[0])
      to = Math.max(to, s.close[1])
      grew = true
    }
  }
  const on = (kind: Format): Span | undefined => {
    const outer = spans.find((s) => s.kind === kind && around(s))
    if (outer) return outer
    // Selected with its markers, maybe inside those of another format: ~~**x**~~
    let [a, b] = [from, to]
    for (;;) {
      const layer = spans.filter((s) => s.open[0] === a && s.close[1] === b)
      const found = layer.find((s) => s.kind === kind)
      if (found || !layer.length) return found
      ;[a, b] = [layer[0].open[1], layer[0].close[0]]
    }
  }
  return { from, to, spans, on }
}

/** The formats the selection has, or null when it cannot be formatted. */
export function formatsAt(text: string, from: number, to: number): Set<Format> | null {
  const found = resolve(text, from, to)
  if (!found) return null
  return new Set((['bold', 'italic', 'strike', 'mark', 'code', 'link'] as const).filter((kind) => found.on(kind)))
}

/** Puts `kind` on the selection, or takes it off when it is on. */
export function formatRange(text: string, from: number, to: number, kind: Format): FormatEdit | null {
  const found = resolve(text, from, to)
  if (!found) return null
  /** from..to of the text without `cuts`, set between `before` and `after`; selects what `sel` covers. */
  const rewrite = (a: number, b: number, cuts: Marker[], sel: Marker, before = '', after = ''): FormatEdit => {
    const kept = (start: number, end: number): string => {
      let out = ''
      for (let i = start; i < end; i++) if (!cuts.some(([x, y]) => i >= x && i < y)) out += text[i]
      return out
    }
    const selFrom = a + before.length + kept(a, sel[0]).length
    return { from: a, to: b, insert: before + kept(a, b) + after, selFrom, selTo: selFrom + kept(sel[0], sel[1]).length }
  }
  const on = found.on(kind)
  if (on) {
    const a = Math.min(on.open[0], found.from)
    const b = Math.max(on.close[1], found.to)
    return rewrite(a, b, [on.open, on.close], [found.from, found.to])
  }
  let { from: a, to: b } = found
  const { spans } = found
  // Nothing inside `code` is formatted, so other formats go around it.
  const code = spans.find((s) => s.kind === 'code' && s.open[1] <= a && b <= s.close[0])
  if (code) [a, b] = [code.open[0], code.close[1]]
  const inner = spans.filter((s) => a <= s.open[0] && s.close[1] <= b)
  if (kind === 'link') {
    // No link inside another.
    if (inner.some((s) => s.kind === 'link')) return null
    const at = a + 1 + (b - a) + 2
    return { from: a, to: b, insert: `[${text.slice(a, b)}]()`, selFrom: at, selTo: at }
  }
  if (kind === 'code') {
    const cuts = inner.filter((s) => s.kind !== 'link' && s.kind !== 'code').flatMap((s) => [s.open, s.close])
    const ticks = Math.max(0, ...[...text.slice(a, b).matchAll(/`+/g)].map((m) => m[0].length))
    const mark = '`'.repeat(ticks + 1)
    return rewrite(a, b, cuts, [a, b], ticks ? `${mark} ` : mark, ticks ? ` ${mark}` : mark)
  }
  const cuts = inner.filter((s) => s.kind === kind).flatMap((s) => [s.open, s.close])
  return rewrite(a, b, cuts, [a, b], MARK[kind], MARK[kind])
}

export const hasFormat = (text: string): boolean => spansOf(text).length > 0

/** `a` and `b` as they are to follow each other: two formats of a kind that meet there become one. **a** and **b**
 *  are **ab**: with their marks side by side neither would be read as a format. */
export function joined(a: string, b: string): [string, string] {
  for (;;) {
    const opens = spansOf(b).filter((s) => s.open[0] === 0)
    const closes = spansOf(a).filter((s) => s.close[1] === a.length)
    const pair = closes.flatMap((c) => opens.filter((o) => o.kind === c.kind &&
      a.slice(...c.close) === (c.kind === 'link' ? b.slice(...o.close) : b.slice(...o.open))).map((o) => [c, o]))[0]
    if (!pair) return [a, b]
    a = a.slice(0, pair[0].close[0])
    b = b.slice(pair[1].open[1])
  }
}

/** Whether a pasted text begins with what starts a block of its own. */
export const startsBlock = (text: string): boolean => BLOCK_START.test(text) || isBracketBlock(text)
/** Its mark is in the first group. */
export const BLOCK_START = /^ {0,3}(#{1,6} |[-*+] |\d{1,9}[.)] |>|`{3}|~{3}|\||\$\$|!\[)/

/**
 * `source` without the text from..to; `at` is where that was. A format it cuts through keeps what is left of its
 * text: half of a bold word is still bold. With `tidy`, for when nothing takes its place, a format left without
 * text goes, and so do spaces left at its edge, where it would no longer be read as one.
 */
export function cutText(source: string, from: number, to: number, tidy: boolean): { text: string; at: number } {
  if (/(?<!\\)(?:\\\\)*\\$/.test(source.slice(0, from)) && /[^\w\s]/.test(source[from])) from-- // \* is one character
  if (source[to - 1] === '&') to += /^#?\w+;/.exec(source.slice(to))?.[0].length ?? 0 // and so is &amp;
  const spans = spansOf(source)
  const stays = new Array<boolean>(source.length).fill(true).fill(false, from, to)
  const set = ([a, b]: Marker, on: boolean): void => { stays.fill(on, a, b) }
  const isCut = ([a, b]: Marker): boolean => a >= from && b <= to
  const closing = spans.filter((s) => isCut(s.close) && !isCut(s.open) && s.open[1] < from)
  const opening = spans.filter((s) => isCut(s.open) && !isCut(s.close) && s.close[0] > to)
  // Cut together with something beside it, a format is gone when all of its text is.
  for (const s of spans) if (isCut(s.close) !== isCut(s.open) && !closing.includes(s) && !opening.includes(s)) set(isCut(s.close) ? s.open : s.close, false)
  for (const s of closing) set(s.close, true)
  for (const s of opening) set(s.open, true)
  const spaceBefore = new Set<number>()
  if (tidy) {
    const inner = [...spans].sort((a, b) => a.close[0] - a.open[1] - (b.close[0] - b.open[1]))
    for (const { kind, open, close } of inner) {
      if (!stays[open[0]] || !stays[close[0]] || close[0] < from || open[1] > to) continue
      const left: number[] = []
      for (let i = open[1]; i < close[0]; i++) if (stays[i]) left.push(i)
      if (left.every((i) => /\s/.test(source[i]))) {
        set(open, false)
        set(close, false)
      } else if (kind !== 'code' && kind !== 'link') {
        const letters = left.filter((i) => /\S/.test(source[i]))
        for (const i of left) {
          if (i > letters[0] && i < letters[letters.length - 1] || !/\s/.test(source[i])) continue
          stays[i] = false
          spaceBefore.add(i < letters[0] ? open[0] : close[1])
        }
      }
    }
  }
  const split = Math.max(from, ...closing.map((s) => s.close[1])) // the marks that stay for the text above
  let text = ''
  let at = 0
  let end = 0
  for (let i = 0; i <= source.length; i++) {
    if (i === from) at = text.length
    if (i === split) end = text.length
    if (spaceBefore.has(i) && /\S$/.test(text) && /\S/.test(source[i] ?? ' ')) text += ' '
    if (i < source.length && stays[i]) text += source[i]
  }
  const [head, tail] = joined(text.slice(0, end), text.slice(end))
  return { text: head + tail, at: tidy ? head.length : Math.min(at, head.length) }
}

/** Only from..to of `source`, with the marks of a format it is all of, and with those it cuts through made whole. */
export function onlyText(source: string, from: number, to: number): string {
  const spans = spansOf(source)
  for (let all; (all = spans.find((s) => s.open[1] === from && s.close[0] === to));) [from, to] = [all.open[0], all.close[1]]
  // What is all in one format is taken from in there, without its marks.
  const around = spans.find((s) => s.open[1] <= from && to <= s.close[0])
  if (around) return onlyText(source.slice(around.open[1], around.close[0]), from - around.open[1], to - around.open[1])
  const cutsThrough = spans.some(({ open, close }) => open[0] < from !== close[1] > to && open[0] < to && close[1] > from)
  return cutsThrough ? cutText(cutText(source, to, source.length, true).text, 0, from, true).text : source.slice(from, to)
}

/**
 * Where text selected on the drawn page is in its block's Markdown: `before` is the drawn text in
 * front of it. Null when the two do not match closely, rather than a guess.
 */
export function sourceRange(raw: string, before: string, selected: string): { from: number; to: number } | null {
  // Markdown that is not drawn as its own text is blanked, so no letter is found in a web address.
  let text = raw
  for (const { from, to } of allBracketMath(raw)) text = blank(text, from, to, ' ')
  for (const m of text.matchAll(MATH)) text = blank(text, m.index, m.index + m[0].length, ' ')
  for (const m of text.matchAll(LINK)) {
    const end = m.index + m[0].length
    text = blank(text, m[1] ? m.index : end - m[3].length, end, ' ')
  }
  text = text.replace(/\[\^[^\]\n]+\]:?|<\/?[a-zA-Z][^<>\n:]*>/g, (m) => ' '.repeat(m.length))
  text = text.replace(/^[ \t]*>[ \t]*\[![^\]\n]+\].*/, (m) => ' '.repeat(m.length)) // a callout's title
  text = text.split('\n').map((line) => line.replace(LINE_START, (m) => ' '.repeat(m.length))).join('\n')

  let at = 0
  const next = (ch: string): number => {
    const i = text.indexOf(ch, at)
    if (i < 0 || text.slice(at, i).replace(/\s/g, '').length > MAX_MARKERS) return -1
    at = i + ch.length
    return i
  }
  for (const ch of before) {
    if (/\s/.test(ch) || next(ch) >= 0) continue
    if (!/\p{Extended_Pictographic}|\uFE0F/u.test(ch)) return null // an emoji can be written :smile:
  }
  let from = -1
  for (const ch of selected) {
    if (/\s/.test(ch)) continue
    const i = next(ch)
    if (i < 0) return null
    if (from < 0) from = i
  }
  const plain = (t: string): string => t.replace(/[\s*_~=`\\[\]]/g, '')
  return from >= 0 && plain(text.slice(from, at)) === plain(selected) ? { from, to: at } : null
}
