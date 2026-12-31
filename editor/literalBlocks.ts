// The parts of a list item or a quote that are not text: code, formulas and tables.
import { bracketBlockAt } from './bracketMath'

export type LiteralBlock = { kind: 'code' | 'math' | 'table'; from: number; to: number }

/** What can come before the text of a line: indentation, the bars of quotes and the markers of items. */
const LEAD = /^(?:[ \t>]|(?:[-*+]|\d{1,9}[.)])[ \t]+)*/
const FENCE = /^(`{3,}|~{3,})([^\n]*)$/
const RULE = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/

/** The blocks of code, formulas and tables in `raw`, whole lines without what comes before them on the first one. */
export function literalBlocks(raw: string): LiteralBlock[] {
  const found: LiteralBlock[] = []
  let at = 0
  const lines = raw.split('\n').map((line) => {
    const text = line.replace(LEAD, '')
    const from = at + line.length - text.length
    at += line.length + 1
    return { text, from, to: from + text.length, inner: line.replace(/^[ \t>]*/, '') }
  })
  for (let i = 0; i < lines.length; i++) {
    const { text, from } = lines[i]
    const fence = FENCE.exec(text)
    let kind: LiteralBlock['kind'] | undefined
    let last = i
    if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
      kind = 'code'
      do last++
      while (last < lines.length && !(lines[last].inner.startsWith(fence[1]) && /^(`+|~+)[ \t]*$/.test(lines[last].inner)))
    } else if (text.startsWith('$$') || bracketBlockAt(raw, from)) {
      kind = 'math'
      const end = text.startsWith('$$') ? /\$\$[ \t]*$/ : /\\\][ \t]*$/
      if (!end.test(text.slice(2)) || text.length < 5) do last++
      while (last < lines.length && !end.test(lines[last].inner))
    } else if (text.includes('|') && lines[i + 1]?.inner.includes('-') && RULE.test(lines[i + 1].inner)) {
      kind = 'table'
      while (last + 1 < lines.length && lines[last + 1].inner !== '') last++
    }
    if (kind) {
      last = Math.min(last, lines.length - 1)
      found.push({ kind, from, to: lines[last].to })
      i = last
    }
  }
  return found
}
