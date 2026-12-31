// marked, set up for one page: its headings get ids and go into the outline, and code, callouts, links,
// images, tables and task boxes are drawn the way the editor expects.
import { Marked, Renderer, type Token, type Tokens } from 'marked'
import { colorCodes, MAY_HAVE_COLOR } from '../colorCodes'
import { isTree } from '../tree'
import {
  BRACKET_START, bracketMathBlock, bracketMathInline, emojiInline, footnoteExtensions, markInline, mathBlock, mathInline, mathRenderers,
  type Notes
} from './extensions'
import { highlight } from './highlight'
import { cleanHtml, imageHtml, safeUrl } from './html'
import { inLineBoxes } from './lineBoxes'
import type { Definition } from './math/arguments'
import { renderMath } from './math/renderMath'
import { JSX_START } from './mdx'
import { ANCHOR_PREFIX, decodeEntities, escapeHtml } from './text'

export type TocEntry = { depth: number; text: string; id: string }

// ---- callouts, like GitHub's  > [!NOTE]  (and Obsidian's extra kinds, with an optional title) ----

// Every kind maps to one of five looks.
const CALLOUT_LOOK: Record<string, string> = {
  note: 'note', info: 'note', abstract: 'note', summary: 'note', tldr: 'note', todo: 'note',
  tip: 'tip', hint: 'tip', success: 'tip', check: 'tip', done: 'tip',
  important: 'important', example: 'important', quote: 'important', cite: 'important',
  warning: 'warning', attention: 'warning', question: 'warning', help: 'warning', faq: 'warning',
  caution: 'caution', danger: 'caution', error: 'caution', failure: 'caution', fail: 'caution',
  missing: 'caution', bug: 'caution'
}
const CALLOUT_HEAD = new RegExp(`^\\s*\\[!(${Object.keys(CALLOUT_LOOK).join('|')})\\][+-]?[ \\t]*`, 'i')

/** Splits inline tokens at the first line break or <br>, keeping nested emphasis tags balanced. */
const splitInlineAtBreak = (tokens: Token[]): { before: Token[]; after: Token[]; found: boolean } => {
  const before: Token[] = []
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.type === 'br' || (t.type === 'html' && /^<br\s*\/?>$/i.test(t.raw.trim()))) {
      return { before, after: tokens.slice(i + 1), found: true }
    }
    if ('tokens' in t && Array.isArray(t.tokens) && t.tokens.length > 0) {
      const sub = splitInlineAtBreak(t.tokens)
      if (sub.found) {
        if (sub.before.length > 0) before.push({ ...t, tokens: sub.before } as Token)
        const after: Token[] = []
        if (sub.after.length > 0) after.push({ ...t, tokens: sub.after } as Token)
        after.push(...tokens.slice(i + 1))
        return { before, after, found: true }
      }
      before.push(t)
      continue
    }
    if (t.type === 'text' && typeof t.text === 'string') {
      const nl = t.text.indexOf('\n')
      if (nl >= 0) {
        const head = t.text.slice(0, nl)
        const tail = t.text.slice(nl + 1)
        if (head !== '') before.push({ ...t, text: head, raw: head } as Token)
        const after: Token[] = []
        if (tail !== '') after.push({ ...t, text: tail, raw: tail } as Token)
        after.push(...tokens.slice(i + 1))
        return { before, after, found: true }
      }
    }
    before.push(t)
  }
  return { before, after: [], found: false }
}

// ---- the page ----

/** A heading's text as the reader sees it: no HTML tags or pictures, and &amp; as "&". */
export const plainText = (tokens: Token[]): string =>
  tokens
    .map((t): string => {
      if (t.type === 'html' || t.type === 'image' || t.type === 'br') {
        return ''
      }
      if ('tokens' in t && Array.isArray(t.tokens) && t.tokens.length > 0) {
        return plainText(t.tokens)
      }
      if (!('text' in t)) {
        return ''
      }
      return t.type === 'text' ? decodeEntities(String(t.text)) : String(t.text)
    })
    .join('')

type PageContext = {
  toc: TocEntry[]
  seen: Map<string, number>
  notes: Notes
  /** The file's own commands that the formulas of the block being drawn may use. */
  macros: Record<string, Definition>
}
let active: PageContext = { toc: [], seen: new Map(), notes: { number: new Map(), seenRef: new Set() }, macros: {} }

export const setMacros = (macros: Record<string, Definition>): void => {
  active.macros = macros
}

// GitHub's anchors (as github-slugger makes them): lower case, only letters, marks, digits, "_",
// "-" and spaces kept, and each space a "-", so "Foo & Bar" is #foo--bar, "🚀 Launch" is #-launch
// and "x²" is #x. A repeat takes the first free -1, -2...: "a", "a", "a-1" are #a, #a-1, #a-1-1.
const slug = (text: string): string => {
  const { seen } = active
  const base = text.toLowerCase().replace(/[^\p{Alphabetic}\p{M}\p{Nd}\p{Pc} -]/gu, '').replace(/ /g, '-') || 'section'
  let id = base
  while (seen.has(id)) {
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    id = `${base}-${n}`
  }
  seen.set(id, 0)
  return id
}

/** Lists a heading in the outline and gives its id. */
export const addHeadingText = (plain: string, depth: number): string => {
  const id = slug(plain)
  active.toc.push({ depth, text: plain.replace(/\s+/g, ' ').trim(), id })
  return id
}

export const formatHeading = (depth: number, id: string, inner: string): string =>
  `<h${depth} id="${ANCHOR_PREFIX}${id}"><a class="anchor" href="#${id}" data-href="#${id}">#</a>${inner}</h${depth}>\n`

const addHeading = (tokens: Token[], depth: number): string => addHeadingText(plainText(tokens), depth)

const noteExtensions = footnoteExtensions(() => active.notes)
const mathDrawing = mathRenderers((tex, display, inParagraph) => renderMath(tex, display, active.macros, inParagraph))

type CompiledMarked = { md: Marked; parser: InstanceType<Marked['Parser']> }
const markedCache = new Map<number, CompiledMarked>()

/** A square after each color code in a text without tags. */
const withSwatches = (html: string, inCode: boolean): string => {
  let out = ''
  let at = 0
  for (const { from, to, code } of colorCodes(html, inCode)) {
    out += `${html.slice(at, from)}<span class="swatch" style="--c:${code}">${code}</span>`
    at = to
  }
  return at === 0 ? html : out + html.slice(at)
}

/** The bit of a page with footnotes. */
export const NOTES = 32

const buildMarked = (mask: number): CompiledMarked => {
  const mdx = (mask & 1) !== 0
  const hasDoubleDollar = (mask & 2) !== 0
  const hasDollar = (mask & 4) !== 0
  const hasMark = (mask & 8) !== 0
  const hasEmoji = (mask & 16) !== 0
  const hasNotes = (mask & NOTES) !== 0
  const hasBracketMath = (mask & 64) !== 0
  const hasColors = (mask & 128) !== 0
  const md = new Marked({ gfm: true, breaks: false })
  // Extension start hooks scan remaining text even when their syntax never appears: only enable what is present.
  const extensions = [
    ...(hasDoubleDollar ? [mathBlock] : []),
    ...(hasDollar ? [mathInline] : []),
    ...(hasBracketMath ? [bracketMathBlock, bracketMathInline] : []),
    ...(hasDollar || hasBracketMath ? mathDrawing : []),
    ...(hasMark ? [markInline] : []),
    ...(hasEmoji ? [emojiInline] : []),
    ...(hasNotes ? noteExtensions : [])
  ]
  if (extensions.length > 0) md.use({ extensions })
  if (hasColors) {
    const plain = new Renderer()
    md.use({ renderer: { text: (token) => ('tokens' in token && token.tokens ? false : withSwatches(plain.text(token), false)) } })
  }
  md.use({
    renderer: {
      heading({ tokens, depth }: Tokens.Heading): string {
        const inner = this.parser.parseInline(tokens)
        const id = addHeading(tokens, depth)
        return formatHeading(depth, id, inner)
      },
      code({ text, lang }: Tokens.Code): string {
        const info = (lang ?? '').trim()
        if (/^(math|katex)$/i.test(info)) {
          return renderMath(text, true, active.macros)
        }
        if (/^mermaid$/i.test(info)) {
          // The editor draws the diagram after loading; until then (or if it fails) the source shows.
          return (
            `<div class="codeblock"><div class="code-head"><span>mermaid</span>` +
            `<button class="copy" type="button">Copy</button></div>` +
            `<div class="diagram" data-src="${escapeHtml(text)}"><pre><code class="hljs">${escapeHtml(text)}</code></pre></div></div>\n`
          )
        }
        const label = info.split(/\s+/)[0] || 'text'
        const kind = /\bmdx-module\b/.test(info) ? ' mdx-module' : /\bmdx-jsx\b/.test(info) ? ' mdx-jsx' : ''
        const tree = isTree(text) ? ' tree-block' : ''
        const colored = highlight(text.replace(/\n$/, ''), kind === ' mdx-jsx' ? 'xml' : info)
        const shown = kind === ' mdx-module' ? 'mdx · import / export' : kind ? 'mdx · component' : label
        return (
          `<div class="codeblock${kind}${tree}"><div class="code-head"><span>${escapeHtml(shown)}</span>` +
          `<button class="copy" type="button">Copy</button></div>` +
          `<pre><code class="hljs">${tree ? colored : inLineBoxes(colored)}</code></pre></div>\n`
        )
      },
      codespan({ text }: Tokens.Codespan): string {
        // marked hands over the raw text; it must be escaped here or `<img onerror=...>` would run.
        const code = escapeHtml(text)
        return `<code class="ic">${hasColors ? withSwatches(code, true) : code}</code>`
      },
      blockquote({ tokens }: Tokens.Blockquote): string {
        const first = tokens[0]
        if (first?.type === 'paragraph' && Array.isArray(first.tokens) && first.tokens[0]?.type === 'text') {
          const lead = first.tokens[0] as Tokens.Text
          const m = CALLOUT_HEAD.exec(lead.text)
          if (m) {
            const kind = m[1].toLowerCase()
            const tail = lead.text.slice(m[0].length)
            const stripped: Token[] = [
              ...(tail !== '' ? [{ ...lead, text: tail, raw: tail } as Token] : []),
              ...first.tokens.slice(1)
            ]
            const { before, after } = splitInlineAtBreak(stripped)
            const title = this.parser.parseInline(before).trim() || kind[0].toUpperCase() + kind.slice(1)
            const firstBody = after.length > 0 ? this.parser.parseInline(after).trimStart() : ''
            const rest = (firstBody ? `<p>${firstBody}</p>\n` : '') + this.parser.parse(tokens.slice(1))
            return `<div class="callout callout-${CALLOUT_LOOK[kind]}"><div class="callout-title">${title}</div>${rest}</div>\n`
          }
        }
        return `<blockquote>${this.parser.parse(tokens)}</blockquote>\n`
      },
      link({ href, title, tokens }: Tokens.Link): string {
        const inner = this.parser.parseInline(tokens)
        const url = safeUrl(href)
        if (url === null) {
          return inner
        }
        const t = title ? ` title="${escapeHtml(title)}"` : ''
        return `<a href="${escapeHtml(url)}" data-href="${escapeHtml(url)}"${t}>${inner}</a>`
      },
      image({ href, text }: Tokens.Image): string {
        return imageHtml(text, href)
      },
      html({ text, block }: Tokens.HTML | Tokens.Tag): string {
        if (mdx && JSX_START.test(text)) {
          if (!block) {
            return `<code class="ic">${escapeHtml(text)}</code>` // a component inside a sentence stays in it
          }
          return `<div class="codeblock mdx-jsx"><div class="code-head"><span>jsx</span></div><pre><code class="hljs">${highlight(text.replace(/\n+$/, ''), 'xml')}</code></pre></div>\n`
        }
        // marked 16+ trims a block's line ending; keep one, so images on their own lines keep a gap.
        const html = cleanHtml(text)
        return block && !html.endsWith('\n') ? `${html}\n` : html
      },
      table(token: Tokens.Table): string {
        const head = token.header
          .map((cell, i) => `<th${token.align[i] ? ` align="${token.align[i]}"` : ''}>${this.parser.parseInline(cell.tokens)}</th>`)
          .join('')
        const rows = token.rows
          .map(
            (row) =>
              `<tr>${row
                .map((cell, i) => `<td${token.align[i] ? ` align="${token.align[i]}"` : ''}>${this.parser.parseInline(cell.tokens)}</td>`)
                .join('')}</tr>`
          )
          .join('')
        return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>\n`
      },
      listitem({ tokens }: Tokens.ListItem): string {
        // A task's own text is in a span, so that a done one can be struck through without the list under it.
        const task = (box: string, text: string): string => `${box}<span class="task-text">${text}</span>`
        const [first, second, ...rest] = tokens
        let inner: string
        let own: Token | undefined
        if (first?.type === 'checkbox' && second?.type === 'text') {
          own = first
          inner = task(this.parser.parse([first]), this.parser.parse([second])) + this.parser.parse(rest)
        } else if (first?.type === 'paragraph' && first.tokens?.[0]?.type === 'checkbox') {
          // With blank lines between the items, the box is in the paragraph.
          const [box, ...text] = first.tokens
          own = box
          inner = `<p class="task-line">${task(this.parser.parseInline([box]), this.parser.parseInline(text))}</p>\n${this.parser.parse(tokens.slice(1))}`
        } else inner = this.parser.parse(tokens)
        // Classes, as rules that look for the box from the outside are slow (styles.ts).
        const classes = inner.includes('<button type="button" class="task ') ? ['has-task'] : []
        if (own) classes.push('is-task')
        if ((own as Tokens.Checkbox | undefined)?.checked) classes.push('is-done')
        return `<li${classes.length > 0 ? ` class="${classes.join(' ')}"` : ''}>${inner}</li>\n`
      },
      checkbox({ checked }: Tokens.Checkbox): string {
        // A button: the editor (editor/tasks.ts) ticks or clears it in the file on click.
        return `<button type="button" class="task ${checked ? 'done' : 'todo'}" aria-pressed="${checked}" aria-label="${checked ? 'Done' : 'To do'}"></button> `
      }
    }
  })
  return { md, parser: new md.Parser(md.defaults) }
}

export const withMarked = <T>(
  toc: TocEntry[],
  seen: Map<string, number>,
  mdx: boolean,
  notes: Notes,
  source: string,
  fn: (compiled: CompiledMarked & { mask: number }) => T
): T => {
  const hasDoubleDollar = source.includes('$$')
  const hasDollar = hasDoubleDollar || source.includes('$')
  const hasMark = source.includes('==')
  const hasEmoji = source.includes(':')
  const hasNotes = notes.number.size > 0
  const hasBracketMath = BRACKET_START.test(source)
  const hasColors = MAY_HAVE_COLOR.test(source)
  const mask =
    (mdx ? 1 : 0) |
    (hasDoubleDollar ? 2 : 0) |
    (hasDollar ? 4 : 0) |
    (hasMark ? 8 : 0) |
    (hasEmoji ? 16 : 0) |
    (hasNotes ? NOTES : 0) |
    (hasBracketMath ? 64 : 0) |
    (hasColors ? 128 : 0)
  let compiled = markedCache.get(mask)
  if (!compiled) {
    compiled = buildMarked(mask)
    markedCache.set(mask, compiled)
  }
  const prev = active
  active = { toc, seen, notes, macros: {} }
  try {
    return fn({ ...compiled, mask })
  } finally {
    active = prev
  }
}
