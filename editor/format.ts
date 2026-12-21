// Bold, italic and the other inline formats, as edits to Markdown text: which formats a selection
// has, how to put one on or take it off, and where text selected on the drawn page is in the source.

export type Format = 'bold' | 'italic' | 'strike' | 'mark' | 'code' | 'link'
/** Replace from..to with `insert`, then select selFrom..selTo of the new text. */
export type FormatEdit = { from: number; to: number; insert: string; selFrom: number; selTo: number }

type Marker = [from: number, to: number]
type Span = { kind: Format; open: Marker; close: Marker }

const MARK: Record<Exclude<Format, 'link'>, string> = { bold: '**', italic: '*', strike: '~~', mark: '==', code: '`' }
const FILL = '\uFFFC' // stands for text that holds no markers, but is not a space either
// What starts a line before its text: quote marks, then a heading or list mark, then a task box.
const LINE_START = /^[ \t]*(?:>[ \t]?)*[ \t]*(?:(?:#{1,6}|[-*+]|\d{1,9}[.)])[ \t]+)?(?:\[[ xX]\][ \t]+)?/
const LINK = /(!?)\[((?:[^[\]\n]|\[[^\]\n]*\])*)\](\([^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)|\[[^\]\n]*\])/g
const MATH = /\$\$[^\n]+?\$\$|\$(?!\s)(?:\\.|[^\\$\n])+?(?<!\s)\$(?!\d)/g

const blank = (text: string, from: number, to: number, fill: string): string =>
  text.slice(0, from) + fill.repeat(to - from) + text.slice(to)

/** Every inline format in `source`, with the place of its markers. */
function spansOf(source: string): Span[] {
  const spans: Span[] = []
  let text = source.replace(/\\[^\w\s]/g, FILL + FILL)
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

/**
 * Where text selected on the drawn page is in its block's Markdown: `before` is the drawn text in
 * front of it. Null when the two do not match closely, rather than a guess.
 */
export function sourceRange(raw: string, before: string, selected: string): { from: number; to: number } | null {
  // Markdown that is not drawn as its own text is blanked, so no letter is found in a web address.
  let text = raw
  for (const m of raw.matchAll(MATH)) text = blank(text, m.index, m.index + m[0].length, ' ')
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
    // Only a few markers can be between two letters that are side by side on the page.
    if (i < 0 || text.slice(at, i).replace(/\s/g, '').length > 12) return -1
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
