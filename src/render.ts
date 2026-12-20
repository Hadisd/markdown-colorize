// Turns Markdown (or MDX) text into colored HTML. Bundled by tools/build.mjs into
// editor/vendor/render.js, because a plugin has no network and no bundler at run time.
import { Marked, type Token, type Tokens, type TokenizerAndRendererExtension } from 'marked'
import katex from 'katex'
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import diff from 'highlight.js/lib/languages/diff'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import go from 'highlight.js/lib/languages/go'
import ini from 'highlight.js/lib/languages/ini'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import latex from 'highlight.js/lib/languages/latex'
import lua from 'highlight.js/lib/languages/lua'
import markdown from 'highlight.js/lib/languages/markdown'
import php from 'highlight.js/lib/languages/php'
import python from 'highlight.js/lib/languages/python'
import ruby from 'highlight.js/lib/languages/ruby'
import rust from 'highlight.js/lib/languages/rust'
import scss from 'highlight.js/lib/languages/scss'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'
import { EMOJI } from './emoji'
import { isTree } from './tree'

const LANGS: Record<string, Parameters<typeof hljs.registerLanguage>[1]> = {
  bash, c, cpp, csharp, css, diff, dockerfile, go, ini, java, javascript, json, kotlin,
  latex, lua, markdown, php, python, ruby, rust, scss, sql, swift, typescript, xml, yaml
}
for (const [name, def] of Object.entries(LANGS)) {
  hljs.registerLanguage(name, def)
}

// What people write after the opening fence, mapped to a registered language.
const ALIAS: Record<string, string> = {
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', tsx: 'typescript', mts: 'typescript',
  sh: 'bash', shell: 'bash', zsh: 'bash', fish: 'bash', console: 'bash',
  yml: 'yaml', html: 'xml', svg: 'xml', vue: 'xml', xhtml: 'xml',
  md: 'markdown', mdx: 'markdown', jsonc: 'json', json5: 'json',
  toml: 'ini', py: 'python', rb: 'ruby', rs: 'rust', cs: 'csharp', kt: 'kotlin',
  'c++': 'cpp', h: 'c', hpp: 'cpp', tex: 'latex', docker: 'dockerfile', patch: 'diff'
}

export type TocEntry = { depth: number; text: string; id: string }
export type RenderOptions = {
  mdx?: boolean
  /** The file's link reference definitions, for a piece of it drawn on its own (one edited block). */
  definitions?: string
  /** Return source ranges, outline, word count and definitions without generating HTML. */
  metaOnly?: boolean
}

/** In front of every id the Markdown gives an element (headings, footnotes, HTML anchors), as on
 *  GitHub, so a heading such as "Outline" cannot take the id of a part of the editor. Links keep
 *  saying #outline; the editor adds the prefix when it follows one. */
export const ANCHOR_PREFIX = 'user-content-'

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™',
  hellip: '…', mdash: '—', ndash: '–', middot: '·', bull: '•', laquo: '«', raquo: '»',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”'
}

/** HTML text as characters: &amp;, &#39; and &#x27; become &, ' and '. Unknown names stay as written. */
const decodeEntities = (s: string): string =>
  s.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/gi, (all, ref: string) => {
    if (ref[0] !== '#') {
      return ENTITIES[ref.toLowerCase()] ?? all
    }
    const code = /^#x/i.test(ref) ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\ufffd'
  })

const resolveLang = (lang: string | undefined): string | null => {
  const first = (lang ?? '').trim().split(/[\s{]/)[0].toLowerCase()
  const name = ALIAS[first] ?? first
  return name && hljs.getLanguage(name) ? name : null
}

// Preview redraws and the Live view often color the same fence. Limit retained source and HTML
// together, so long editing sessions cannot build up an unbounded history of code versions.
const MAX_HIGHLIGHT_CHARS = 4_000_000
const MAX_HIGHLIGHTS = 256
const highlights = new Map<string, string>()
let highlightChars = 0

const highlight = (code: string, lang: string | undefined): string => {
  const name = resolveLang(lang)
  if (!name) {
    return escapeHtml(code)
  }
  const key = `${name}\n${code}`
  const cached = highlights.get(key)
  if (cached !== undefined) {
    highlights.delete(key)
    highlights.set(key, cached)
    return cached
  }
  try {
    const html = hljs.highlight(code, { language: name, ignoreIllegals: true }).value
    const size = key.length + html.length
    if (size <= MAX_HIGHLIGHT_CHARS) {
      for (const [oldKey, oldHtml] of highlights) {
        if (highlightChars + size <= MAX_HIGHLIGHT_CHARS && highlights.size < MAX_HIGHLIGHTS) break
        highlights.delete(oldKey)
        highlightChars -= oldKey.length + oldHtml.length
      }
      highlights.set(key, html)
      highlightChars += size
    }
    return html
  } catch {
    return escapeHtml(code)
  }
}

// ---- raw HTML: allow a small, harmless set of tags and attributes; escape the rest ----

const SAFE_TAGS = new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'center', 'code', 'dd', 'del', 'details', 'div',
  'dl', 'dt', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark',
  'ol', 'p', 'picture', 'pre', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'summary', 'sup',
  'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul'
])
const VOID_TAGS = new Set(['br', 'hr', 'img'])
const SAFE_ATTRS = new Set(['href', 'title', 'alt', 'src', 'align', 'width', 'height', 'open', 'colspan', 'rowspan', 'id', 'name'])

/** A link the page may hold: web and mail addresses, and addresses without a scheme (a path, a
 *  #section, a ?query). Other schemes (javascript:, data:, file:...) are refused, and so are control
 *  characters, which browsers drop from an address and so could hide a scheme. */
const safeUrl = (url: string): string | null => {
  const u = url.trim()
  if (/[\u0000-\u001f\u007f]/.test(u)) {
    return null
  }
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(u)
  return scheme === null || /^(?:https?|mailto)$/i.test(scheme[1]) ? u : null
}

// ---- images and badges ----
// The frame fetches nothing itself: an image is drawn as a placeholder whose data-img the editor
// (editor/images.ts) asks the plugin's worker for. Badges whose address says what they show are
// drawn as pills straight away.

const BADGE_HOST =
  /shields\.io|badgen\.net|badge\.fury\.io|codecov\.io|coveralls\.io|travis-ci\.(?:com|org)|circleci\.com|app\.codacy\.com|\/badge[./?]|\/badge\.svg|badge\.svg/i

const BADGE_COLORS: Record<string, string> = {
  brightgreen: 'green', green: 'green', yellowgreen: 'green', success: 'green',
  yellow: 'yellow', orange: 'orange', important: 'orange', red: 'pink', critical: 'pink',
  blue: 'blue', informational: 'blue', lightblue: 'cyan', cyan: 'cyan',
  purple: 'lav', blueviolet: 'lav', violet: 'lav', teal: 'mint',
  lightgrey: 'dim', lightgray: 'dim', grey: 'dim', gray: 'dim', inactive: 'dim'
}

const badgeColor = (raw: string | undefined): string => {
  const name = (raw ?? '').toLowerCase()
  if (BADGE_COLORS[name]) {
    return `var(--${BADGE_COLORS[name]})`
  }
  return /^[0-9a-f]{3}$|^[0-9a-f]{6}$/.test(name) ? `#${name}` : 'var(--lav)'
}

const unescapeShield = (s: string): string => {
  let text = s
  try {
    text = decodeURIComponent(s)
  } catch {
    // keep the raw text
  }
  // shields.io: "--" is a dash, "__" is an underscore, a single "_" is a space.
  return text.replace(/__/g, '\u0001').replace(/_/g, ' ').replace(/\u0001/g, '_')
}

const badgeHtml = (label: string, message: string, color: string, title: string, load = ''): string =>
  `<span class="badge"${load} title="${escapeHtml(title)}">` +
  (label ? `<span class="badge-l">${escapeHtml(label)}</span>` : '') +
  `<span class="badge-m" style="--b:${color}">${escapeHtml(message)}</span></span>`

/** img.shields.io/badge/<label>-<message>-<color>.svg says everything the badge shows. */
const staticBadge = (src: string): string | null => {
  const m = /\/badge\/([^?#]+)/i.exec(src)
  if (!m) {
    return null
  }
  const path = m[1].replace(/\.(svg|png)$/i, '').replace(/--/g, '\u0000')
  const parts = path.split('-').map((p) => unescapeShield(p.replace(/\u0000/g, '-')))
  if (parts.length === 3) {
    return badgeHtml(parts[0], parts[1], badgeColor(parts[2]), src)
  }
  if (parts.length === 2) {
    return badgeHtml('', parts[0], badgeColor(parts[1]), src)
  }
  return null
}

const IMG_SIZE = /^\d{1,4}(?:px|%)?$/

/** The attributes that let the editor load an image: its address (web, file: or a path), alt text
 *  and size. Nothing for an address of another kind. */
const loadAttrs = (alt: string, src: string, size: { width?: string; height?: string } = {}): string => {
  let s = src.trim().replace(/^<|>$/g, '')
  if (s.startsWith('//')) {
    s = `https:${s}`
  }
  const ok = s.length > 0 && s.length <= 4096 && (/^(?:https?|file):/i.test(s) || /^[a-z]:[\\/]/i.test(s) || !/^[a-z][a-z0-9+.-]*:/i.test(s))
  if (!ok) {
    return ''
  }
  let out = ` data-img="${escapeHtml(s)}" data-alt="${escapeHtml(alt)}"`
  if (size.width && IMG_SIZE.test(size.width.trim())) {
    out += ` data-w="${size.width.trim()}"`
  }
  if (size.height && IMG_SIZE.test(size.height.trim())) {
    out += ` data-h="${size.height.trim()}"`
  }
  return out
}

const imageHtml = (alt: string, src: string, size: { width?: string; height?: string } = {}): string => {
  // Pictures embedded in the Markdown (data: URIs) are drawn at once. The pattern keeps this to
  // base64 image data, so nothing else can ride in through `src`.
  if (/^data:image\/(?:png|jpe?g|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(src.trim())) {
    const w = size.width && IMG_SIZE.test(size.width.trim()) ? size.width.trim().replace(/px$/, '') : ''
    const h = size.height && IMG_SIZE.test(size.height.trim()) ? size.height.trim().replace(/px$/, '') : ''
    const dims = w ? ` width="${w}"${h ? ` height="${h}"` : ''}` : h ? ` style="height:${/\d$/.test(h) ? `${h}px` : h}"` : ''
    const img = `<img class="md-img" src="${src.trim()}" alt="${escapeHtml(alt)}"${dims}>`
    // The alt text as a caption below; editor/images.ts draws loaded images the same way.
    return alt.trim() ? `<span class="md-fig">${img}<span class="md-cap">${escapeHtml(alt.trim())}</span></span>` : img
  }
  if (BADGE_HOST.test(src)) {
    const fixed = staticBadge(src)
    if (fixed) {
      return fixed
    }
    // A live badge (build status, version, license...): its text is only known to the server, so
    // until the real one loads show the alt text, split at "label: message" when it has that shape.
    const text = alt.trim() || 'badge'
    const split = /^(.{1,40}?):\s+(.+)$/.exec(text)
    const load = loadAttrs(alt, src)
    return split ? badgeHtml(split[1], split[2], 'var(--lav)', src, load) : badgeHtml('', text, 'var(--lav)', src, load)
  }
  return `<span class="img-ph"${loadAttrs(alt, src, size)} title="${escapeHtml(src)}"><span class="img-ph-icon">▣</span>${escapeHtml(alt || 'image')}</span>`
}

const cleanTag = (raw: string): string => {
  const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([\s\S]*?)(\/?)>$/.exec(raw)
  if (!m) {
    return escapeHtml(raw)
  }
  const [, closing, rawName, rest] = m
  const name = rawName.toLowerCase()
  if (!SAFE_TAGS.has(name)) {
    return escapeHtml(raw)
  }
  if (closing) {
    return VOID_TAGS.has(name) ? '' : `</${name}>`
  }
  const attrs: Record<string, string> = {}
  for (const a of rest.matchAll(/([a-zA-Z][\w:-]*)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    const key = a[1].toLowerCase()
    if (SAFE_ATTRS.has(key) && !(key in attrs)) {
      // Values are HTML: &amp; is "&". Decoded here, checked, and escaped once when written.
      attrs[key] = decodeEntities(a[3] ?? a[4] ?? a[5] ?? '')
    }
  }
  if (name === 'img') {
    return imageHtml(attrs.alt ?? '', attrs.src ?? '', attrs)
  }
  let out = `<${name}`
  // <a name="install"> or id="...": somewhere a #link can jump to, named like the page's other anchors.
  const anchor = (attrs.id ?? (name === 'a' ? attrs.name : undefined) ?? '').trim()
  if (anchor) {
    out += ` id="${ANCHOR_PREFIX}${escapeHtml(anchor)}"`
  }
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'id' || key === 'name') {
      continue
    }
    if (key === 'href' || key === 'src') {
      const url = safeUrl(value)
      if (url === null) {
        continue
      }
      out += key === 'href' ? ` href="${escapeHtml(url)}" data-href="${escapeHtml(url)}"` : ''
    } else {
      out += ` ${key}="${escapeHtml(value)}"`
    }
  }
  return `${out}${VOID_TAGS.has(name) ? ' /' : ''}>`
}

const cleanHtml = (raw: string): string =>
  raw
    .split(/(<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>)/)
    .map((part, i) => {
      if (i % 2 === 0) {
        return part.replace(/</g, '&lt;').replace(/>/g, '&gt;')
      }
      return part.startsWith('<!--') ? '' : cleanTag(part)
    })
    .join('')

// ---- MDX: import/export lines and JSX blocks are code, not prose (see splitMdx below) ----

const JSX_START = /^\s*(<>|<\/>|<\/?[A-Z][\w.]*|<[a-z][\w-]*\s[^>]*\{)/
// At column 0 only: a component on its own line(s), such as <Chart data={...} /> or </Tabs>.
const JSX_BLOCK_START = /^(<>|<\/>|<\/?[A-Z][\w.]*)/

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

// ---- math: $inline$, $$display$$ and ```math blocks, drawn by KaTeX ----

const renderMath = (tex: string, display: boolean, inParagraph = false): string => {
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
const mathInline: TokenizerAndRendererExtension = {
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

const mathBlock: TokenizerAndRendererExtension = {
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

const markInline: TokenizerAndRendererExtension = {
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

const emojiInline: TokenizerAndRendererExtension = {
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

type Notes = { number: Map<string, number>; seenRef: Set<string> }
const noteId = (label: string): string => label.replace(/[^\w-]/g, '_')

/** Numbers the footnotes in the order they are first used. Needs the whole file, so it runs once up front. */
const scanNotes = (text: string): Notes => {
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

const footnoteExtensions = (notes: Notes): TokenizerAndRendererExtension[] => notes.number.size === 0 ? [] : [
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

// ---- front matter: simple YAML (key: value, [a, b] or a "- item" list) becomes a property list ----

type Prop = { key: string; values: string[]; list: boolean }

const unquote = (raw: string): { text: string; quoted: boolean } => {
  const v = raw.trim()
  // "double" allows backslash escapes, 'single' doubles its quote; either may be followed by a # comment.
  const dq = /^"((?:[^"\\]|\\.)*)"(?:\s+#.*)?$/.exec(v)
  if (dq) {
    return { text: dq[1].replace(/\\(.)/g, '$1'), quoted: true }
  }
  const sq = /^'((?:[^']|'')*)'(?:\s+#.*)?$/.exec(v)
  if (sq) {
    return { text: sq[1].replace(/''/g, "'"), quoted: true }
  }
  return { text: v.replace(/\s+#.*$/, ''), quoted: false }
}

const splitInlineList = (inner: string): string[] | null => {
  const out: string[] = []
  let cur = ''
  let quote = ''
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (quote) {
      cur += ch
      if (quote === '"' && ch === '\\' && i + 1 < inner.length) {
        cur += inner[++i]
      } else if (quote === "'" && ch === "'" && inner[i + 1] === "'") {
        cur += inner[++i]
      } else if (ch === quote) {
        quote = ''
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch
      cur += ch
    } else if (ch === '[' || ch === '{') {
      return null
    } else if (ch === ',') {
      out.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  if (quote) {
    return null
  }
  out.push(cur)
  return out.map((p) => p.trim()).filter((p) => p !== '')
}

/** null when the YAML is more than flat properties; the caller then shows it as code. */
const parseProps = (yamlText: string): Prop[] | null => {
  const props: Prop[] = []
  let openList: Prop | null = null
  for (const line of yamlText.split('\n')) {
    if (line.trim() === '' || /^\s*#/.test(line)) {
      continue
    }
    const item = /^\s*-(?:\s+(.*))?$/.exec(line)
    if (item) {
      if (!openList) {
        return null
      }
      if (/^[^"'\s][^"']*?:(\s|$)/.test(item[1] ?? '')) {
        return null // "- key: value" is a list of maps, not plain items
      }
      openList.values.push(item[1] ?? '')
      continue
    }
    const kv = /^([A-Za-z0-9_][\w .-]*?):(?:[ \t]+(.*))?$/.exec(line.trimEnd())
    if (!kv) {
      return null
    }
    const rawValue = (kv[2] ?? '').trim()
    const value = rawValue.startsWith('#') ? '' : rawValue
    openList = null
    if (value === '') {
      openList = { key: kv[1], values: [], list: true }
      props.push(openList)
    } else if (/^[|>&*!{]/.test(value)) {
      return null
    } else if (value.startsWith('[')) {
      const inner = /^\[(.*)\]\s*$/.exec(value)
      const items = inner ? splitInlineList(inner[1]) : null
      if (!items) {
        return null
      }
      props.push({ key: kv[1], values: items, list: true })
    } else {
      props.push({ key: kv[1], values: [value], list: false })
    }
  }
  return props.length ? props : null
}

const propValue = (raw: string): string => {
  const { text, quoted } = unquote(raw)
  const kind = quoted
    ? 'str'
    : /^(true|false|yes|no|on|off)$/i.test(text)
      ? 'bool'
      : /^[-+]?\d[\d_.]*$/.test(text)
        ? 'num'
        : /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[-+]\d{2}:?\d{2})?)?$/.test(text)
          ? 'date'
          : /^(null|~)$/i.test(text)
            ? 'null'
            : 'str'
  return `<span class="v-${kind}">${escapeHtml(text)}</span>`
}

const frontMatterHtml = (yamlText: string): string => {
  const props = parseProps(yamlText)
  const head = '<div class="code-head"><span>front matter</span></div>'
  if (!props) {
    return `<div class="codeblock frontmatter">${head}<pre><code class="hljs">${highlight(yamlText, 'yaml')}</code></pre></div>\n`
  }
  const rows = props
    .map((p) => {
      const value = p.list
        ? p.values.length
          ? p.values.map((v) => `<span class="chip">${propValue(v)}</span>`).join('')
          : '<span class="v-null">empty</span>'
        : propValue(p.values[0])
      return `<div class="prop"><dt>${escapeHtml(p.key)}</dt><dd>${value}</dd></div>`
    })
    .join('')
  return `<div class="codeblock frontmatter"><dl class="props" title="front matter">${rows}</dl></div>\n`
}

// ---- main ----

/** A heading's text as the reader sees it: no HTML tags or pictures, and &amp; as "&". */
const plainText = (tokens: Token[]): string =>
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

type MarkedPage = { md: Marked; addHeadingText: (plain: string, depth: number) => string }

const makeMarked = (toc: TocEntry[], seen: Map<string, number>, mdx: boolean, notes: Notes, source: string): MarkedPage => {
  const md = new Marked({ gfm: true, breaks: false })
  // GitHub's anchors (as github-slugger makes them): lower case, only letters, marks, digits, "_",
  // "-" and spaces kept, and each space a "-", so "Foo & Bar" is #foo--bar, "🚀 Launch" is #-launch
  // and "x²" is #x. A repeat takes the first free -1, -2...: "a", "a", "a-1" are #a, #a-1, #a-1-1.
  const slug = (text: string): string => {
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
  const addHeadingText = (plain: string, depth: number): string => {
    const id = slug(plain)
    toc.push({ depth, text: plain.replace(/\s+/g, ' ').trim(), id })
    return id
  }
  const addHeading = (tokens: Token[], depth: number): string => addHeadingText(plainText(tokens), depth)
  // Block-extension start hooks scan the remaining file, even when their syntax never appears.
  md.use({ extensions: [
    ...(source.includes('$$') ? [mathBlock] : []),
    ...(source.includes('$') ? [mathInline] : []),
    markInline, emojiInline, ...footnoteExtensions(notes)
  ] })
  md.use({
    renderer: {
      heading({ tokens, depth }: Tokens.Heading): string {
        const inner = this.parser.parseInline(tokens)
        const id = addHeading(tokens, depth)
        return `<h${depth} id="${ANCHOR_PREFIX}${id}"><a class="anchor" href="#${id}" data-href="#${id}">#</a>${inner}</h${depth}>\n`
      },
      code({ text, lang }: Tokens.Code): string {
        const info = (lang ?? '').trim()
        if (/^(math|katex)$/i.test(info)) {
          return renderMath(text, true)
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
        const shown = kind === ' mdx-module' ? 'mdx · import / export' : kind ? 'mdx · component' : label
        return (
          `<div class="codeblock${kind}${tree}"><div class="code-head"><span>${escapeHtml(shown)}</span>` +
          `<button class="copy" type="button">Copy</button></div>` +
          `<pre><code class="hljs">${highlight(text.replace(/\n$/, ''), kind === ' mdx-jsx' ? 'xml' : info)}</code></pre></div>\n`
        )
      },
      codespan({ text }: Tokens.Codespan): string {
        // marked hands over the raw text; it must be escaped here or `<img onerror=...>` would run.
        return `<code class="ic">${escapeHtml(text)}</code>`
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
      checkbox({ checked }: Tokens.Checkbox): string {
        // A button: the editor (editor/tasks.ts) ticks or clears it in the file on click.
        return `<button type="button" class="task ${checked ? 'done' : 'todo'}" aria-pressed="${checked}" aria-label="${checked ? 'Done' : 'To do'}"></button> `
      }
    }
  })
  return { md, addHeadingText }
}

/** highlight.js HTML for the code; used by the Live editor to color fenced code. */
export const highlightCode = (code: string, lang: string): string => highlight(code, lang)

// ---- blocks: the same page, cut into top-level pieces that each know their place in the file ----

/** One top-level piece of the page. `from` and `to` are offsets into the normalized text (line
 *  endings as \n), where text.slice(from, to) is exactly the Markdown that produced `html`. */
export type Block = { from: number; to: number; html: string }
export type BlockRender = {
  blocks: Block[]
  toc: TocEntry[]
  words: number
  /** The text's own link reference definitions ([id]: url), for `RenderOptions.definitions`. */
  definitions: string
}

type ListParent = { item: number; list: number }

// Marked removes a parent's marker and indentation before parsing a nested list. Map the
// remaining text back to the original line ends, refusing anything rewritten rather than removed.
function listOffsets(raw: string, text: string): ((at: number, lineStart: boolean) => number) | undefined {
  const original = raw.split('\n')
  const lines = text.split('\n')
  if (lines.some((line, i) => !original[i]?.endsWith(line)) || original.slice(lines.length).some((line) => line.trim())) return
  return (at, lineStart) => {
    let start = 0
    for (let i = 0; i < lines.length; i++) {
      if (at <= lines[i].length) {
        const removed = original[i].length - lines[i].length
        // A nested marker can be on its parent's own line ("- - child"). Keep that parent marker.
        return lineStart && at === 0 && original[i].slice(0, removed).trim() === '' ? start : start + removed + at
      }
      start += original[i].length + 1
      at -= lines[i].length + 1
    }
    return raw.length
  }
}

/** Source ranges of the items in a list, optionally nested. Refuse ranges if tokens don't fit. */
export function listItemRanges(source: string, parents: ListParent[] = []): { from: number; to: number }[] {
  const md = new Marked({ gfm: true })
  const [first, ...rest] = new md.Lexer(md.defaults).blockTokens(source)
  if (first?.type !== 'list' || first.raw !== source || rest.length > 0) return []
  let list = first as Tokens.List
  let text = source
  let start = 0
  let position = (at: number, _lineStart: boolean): number => at
  for (const parent of parents) {
    const item = list.items[parent.item]
    const nested = item?.tokens.filter((token): token is Tokens.List => token.type === 'list')[parent.list]
    if (!nested) return []
    const itemStart = start + list.items.slice(0, parent.item).reduce((at, sibling) => at + sibling.raw.length, 0)
    if (!text.startsWith(item.raw, itemStart)) return []
    // Find the nested list in the parent's parsed text without mistaking a matching code sample for it.
    let at = 0
    for (const token of item.tokens) {
      const found = item.text.indexOf(token.raw, at)
      if (found < 0 || item.text.slice(at, found).trim() !== '') return []
      at = found
      if (token === nested) break
      at += token.raw.length
    }
    const offsets = listOffsets(item.raw, item.text)
    if (!offsets) return []
    const previous = position
    position = (offset, lineStart) => previous(itemStart + offsets(offset, lineStart), lineStart)
    list = nested
    text = item.text
    start = at
  }
  const ranges: { from: number; to: number }[] = []
  let from = start
  for (const item of list.items) {
    if (!text.startsWith(item.raw, from)) return []
    ranges.push({ from: position(from, true), to: position(from + item.raw.trimEnd().length, false) })
    from += item.raw.length
  }
  return from <= start + list.raw.length && text.slice(from, start + list.raw.length).trim() === '' ? ranges : []
}

type Segment = { text: string; offset: number; hoist?: 'module' | 'jsx' }

/** MDX: cuts the text into normal Markdown and the import/export/JSX runs shown as code. */
const splitMdx = (text: string): Segment[] => {
  const segments: Segment[] = []
  const lines = text.split('\n')
  let fence: string | null = null
  let offset = 0 // where the current line starts
  let normalFrom = 0
  const flush = (end: number): void => {
    if (end > normalFrom) {
      segments.push({ text: text.slice(normalFrom, end), offset: normalFrom })
    }
  }
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence !== null) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && f[2].trim() === '') {
        fence = null
      }
    } else if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = f[1]
    } else {
      const isModule = /^(import|export)\s/.test(line)
      if (isModule || JSX_BLOCK_START.test(line)) {
        const start = offset
        let length = 0
        let j = i
        while (j < lines.length && lines[j].trim() !== '') {
          length += lines[j].length + 1
          j++
        }
        flush(start)
        segments.push({ text: text.slice(start, start + length), offset: start, hoist: isModule ? 'module' : 'jsx' })
        offset = start + length
        normalFrom = offset
        i = j
        continue
      }
    }
    offset += line.length + 1
    i++
  }
  flush(text.length)
  return segments
}

// ---- HTML that wraps blocks: <p align="center"> or <details> with blank lines inside ----

type Piece = { from: number; to: number; source: string; html?: boolean; defs?: boolean }

const CONTAINER_TAGS = new Set([...SAFE_TAGS].filter((t) => !VOID_TAGS.has(t)))

/** How many elements a piece of raw HTML leaves open (negative when it closes more). */
const openTags = (html: string): number => {
  let depth = 0
  for (const m of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)([a-zA-Z][\w-]*)\b[^>]*?(\/?)>/g)) {
    if (CONTAINER_TAGS.has(m[2].toLowerCase()) && !m[3]) {
      depth += m[1] ? -1 : 1
    }
  }
  return depth
}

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
    while (depth > 0 && j + 1 < pieces.length && j - i < 200) {
      j++
      if (pieces[j].html) {
        depth += openTags(pieces[j].source)
      }
    }
    if (j > i && depth <= 0) {
      out.push({ from: pieces[i].from, to: pieces[j].to, source: text.slice(pieces[i].from, pieces[j].to) })
      i = j
    } else {
      out.push(pieces[i])
    }
  }
  return out
}

const normLabel = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * From link reference definitions, a function giving the ones a block may use: those whose label
 * the block writes as `[label]` (a shortcut, a collapsed or a full reference). A definition whose
 * label cannot be read is always given, so nothing that worked before is lost.
 */
const definitionPicker = (all: string): ((source: string) => string) => {
  if (all.trim() === '') {
    return () => ''
  }
  // One entry per definition; a title on the next line stays with its definition.
  const entries = all.split(/\n(?= {0,3}\[)/).map((text) => {
    const m = /^ {0,3}\[((?:[^\]\\]|\\.)+)\]:/.exec(text)
    return { text, label: m ? `[${normLabel(m[1])}]` : null }
  })
  return (source) => {
    if (!source.includes('[')) {
      return ''
    }
    const hay = source.toLowerCase().replace(/\s+/g, ' ').replace(/\[ /g, '[').replace(/ \]/g, ']')
    return entries
      .filter((e) => e.label === null || hay.includes(e.label))
      .map((e) => e.text)
      .join('\n')
  }
}

type HeadingText = { plain: string; depth: number }

/** Walks marked's tokens in page order and lists each heading, as the renderer would. */
const collectHeadings = (tokens: Token[], out: HeadingText[] = []): HeadingText[] => {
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

// The headings of a block, by its Markdown, so the outline pass after each edit parses only the
// blocks that changed. Their ids are still given page by page (addHeadingText).
const MAX_HEADING_BLOCKS = 4096
const blockHeadings = new Map<string, HeadingText[]>()

// A block's HTML depends only on its Markdown and a few page-wide switches, except for heading ids
// (numbered across the page) and footnote numbers. Every other block is kept, so a redraw parses
// only what changed. Limited by size, like the highlight cache.
const MAX_BLOCK_CHARS = 8_000_000
// A file larger than that (images written in as data) gets room for itself, up to this, or every
// redraw would push out each block before it is needed again and parse the whole file.
const MAX_BLOCK_CHARS_LARGE = 64_000_000
let blockCharsBudget = MAX_BLOCK_CHARS
const MAX_BLOCKS = 20_000
const blockHtmlCache = new Map<string, string>()
let blockHtmlChars = 0

// A line that can be a heading: an ATX mark or a setext underline after any quote marks, list
// markers and indentation. A `#` in code or a link is not one, so such blocks are cached too.
const HEADING_START = /(?:[ \t>]|[*+-](?=[ \t])|\d{1,9}[.)](?=[ \t])|\[[ xX]\](?=[ \t]))*#|[ \t>]*(?:=+|-+)[ \t]*(?:\n|$)/y

/** Whether a line of `text` can be a heading. Tried at line starts only: an /m regex would try
 *  every character of a long line, such as an image written in as data. */
const hasHeadingLine = (text: string): boolean => {
  for (let at = 0; at <= text.length; ) {
    HEADING_START.lastIndex = at
    if (HEADING_START.test(text)) return true
    const next = text.indexOf('\n', at)
    if (next < 0) return false
    at = next + 1
  }
  return false
}

const cachedBlockHtml = (key: string, parse: () => string): string => {
  const cached = blockHtmlCache.get(key)
  if (cached !== undefined) {
    blockHtmlCache.delete(key)
    blockHtmlCache.set(key, cached)
    return cached
  }
  const html = parse()
  const size = key.length + html.length
  if (size <= blockCharsBudget / 16) {
    for (const [oldKey, oldHtml] of blockHtmlCache) {
      if (blockHtmlChars + size <= blockCharsBudget && blockHtmlCache.size < MAX_BLOCKS) break
      blockHtmlCache.delete(oldKey)
      blockHtmlChars -= oldKey.length + oldHtml.length
    }
    blockHtmlCache.set(key, html)
    blockHtmlChars += size
  }
  return html
}


// An image written into the file as data (`data:image/png;base64,…`) is not words. Converted
// documents can hold megabytes of it, which would also make counting slow.
const DATA_URL = /\bdata:[\w.+-]+\/[\w.+-]+(?:;[\w.+-]+=[^;,\s)]*)*;base64,[A-Za-z0-9+/=]+/g

const countWords = (text: string): number => {
  let n = 0
  for (const part of text.split(DATA_URL)) n += (part.match(/[\p{L}\p{N}'’-]+/gu) ?? []).length
  return n
}

const FRONT_MATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/

/** The words of a document as the page counts them: front matter is not counted. */
const countBodyWords = (text: string): number => countWords(text.slice(FRONT_MATTER.exec(text)?.[0].length ?? 0))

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
    fixed ??= countWords(before.slice(skip, start)) + countWords(after.slice(end))
    return fixed + countWords(left + block + right)
  }
}

/**
 * Renders the page as blocks, so the editor can swap one block for an editable copy of its own
 * Markdown. Each block is parsed on its own; the link reference definitions are put in front of
 * every block that may use them, so reference links still work.
 */
export function renderBlocks(source: string, options: RenderOptions = {}): BlockRender {
  const mdx = options.mdx === true
  const text = source.replace(/\r\n?/g, '\n')
  // Each block is kept with its HTML, which holds a data image again: about three times the file.
  // Only grown: an edited block drawn on its own must not shrink it and push the page out.
  blockCharsBudget = Math.min(MAX_BLOCK_CHARS_LARGE, Math.max(blockCharsBudget, text.length * 3))
  const toc: TocEntry[] = []
  const { md, addHeadingText } = makeMarked(toc, new Map(), mdx, scanNotes(text), text)
  // Splitting and finding definitions only require block tokens. Inline parsing is done later,
  // with the reference definitions each piece actually uses.
  // marked 16+ gives each definition a `def` token; drop them, as `gap` finds definitions itself.
  const lexBlocks = (src: string): Token[] => new md.Lexer(md.defaults).blockTokens(src).filter((t) => t.type !== 'def')
  const blocks: Block[] = []
  const front = FRONT_MATTER.exec(text)
  let base = 0
  if (front) {
    const raw = front[0].trimEnd()
    blocks.push({
      from: 0,
      to: raw.length,
      html: options.metaOnly ? '' : frontMatterHtml(front[1])
    })
    base = front[0].length
  }
  const body = text.slice(base)
  const segments: Segment[] = mdx ? splitMdx(body) : [{ text: body, offset: 0 }]
  const defs: string[] = []
  const pending: Piece[] = []
  for (const seg of segments) {
    if (seg.hoist) {
      const raw = seg.text.trimEnd()
      const fence = seg.hoist === 'module' ? 'js mdx-module' : 'jsx mdx-jsx'
      // A fence longer than any run of backticks inside, so a ``` in the component cannot close it.
      const ticks = '`'.repeat(Math.max(3, ...Array.from(raw.matchAll(/`+/g), (m) => m[0].length + 1)))
      pending.push({ from: base + seg.offset, to: base + seg.offset + raw.length, source: `${ticks}${fence}\n${raw}\n${ticks}\n` })
      continue
    }
    let at = 0 // where in seg.text the next token may start
    let fits = true
    const found: Piece[] = []
    // marked keeps no token for a link reference definition (only the link, for the parser), so the
    // text up to `end` may be definitions and blank lines; anything else and offsets are off. The
    // definitions draw nothing, so they get a block that shows them as written, to be clicked.
    const gap = (end: number): boolean => {
      const raw = seg.text.slice(at, end)
      const written = raw.trim()
      if (written === '') {
        return true
      }
      if (!lexBlocks(raw).every((t) => t.type === 'space')) {
        return false
      }
      const from = base + seg.offset + at + raw.length - raw.trimStart().length
      found.push({ from, to: from + written.length, source: written, defs: true })
      defs.push(written)
      return true
    }
    for (const token of lexBlocks(seg.text)) {
      const start = seg.text.startsWith(token.raw, at) ? at : seg.text.indexOf(token.raw, at)
      if (start < 0 || !gap(start)) {
        fits = false
        break
      }
      if (token.type !== 'space') {
        const trimmed = token.raw.trimEnd()
        const from = base + seg.offset + start
        found.push({ from, to: from + trimmed.length, source: trimmed, html: token.type === 'html' })
      }
      at = start + token.raw.length
    }
    if (fits && gap(seg.text.length)) {
      pending.push(...joinWrappingHtml(found, text))
    } else {
      // The parser's pieces do not add up to the text, so offsets cannot be trusted: one block.
      const whole = seg.text.trimEnd()
      if (whole.trim() !== '') {
        pending.push({ from: base + seg.offset, to: base + seg.offset + whole.length, source: whole })
      }
    }
  }
  const own = defs.join('\n')
  const all = [options.definitions ?? '', own].filter((d) => d.trim() !== '').join('\n')
  const usedBy = definitionPicker(all)
  // What else changes how a block is drawn: MDX, and which extensions this page turned on.
  const switches = `${mdx ? 1 : 0}${text.includes('$$') ? 1 : 0}${text.includes('$') ? 1 : 0}\n`
  for (const p of pending) {
    if (p.defs) {
      const html = options.metaOnly ? '' : `<div class="link-defs">${escapeHtml(p.source)}</div>\n`
      blocks.push({ from: p.from, to: p.to, html })
      continue
    }
    // In front, a blank line apart, where a code fence left open at the end cannot swallow them; and
    // only the ones this block may use, so a file with many references is not parsed again per block.
    const used = usedBy(p.source)
    const markdown = used ? `${used}\n\n${p.source}` : p.source
    if (options.metaOnly) {
      // A footnote's text can hold a heading too, after its `[^1]:`.
      if (hasHeadingLine(markdown) || markdown.includes('[^')) {
        // Footnote marks change how a heading's text is read, and depend on the page: not kept.
        const key = markdown.includes('[^') ? null : switches + markdown
        let found = key === null ? undefined : blockHeadings.get(key)
        if (!found) {
          found = collectHeadings(md.lexer(markdown))
          if (key !== null && key.length < 100_000) {
            if (blockHeadings.size >= MAX_HEADING_BLOCKS) blockHeadings.delete(blockHeadings.keys().next().value!)
            blockHeadings.set(key, found)
          }
        }
        for (const h of found) addHeadingText(h.plain, h.depth)
      }
      blocks.push({ from: p.from, to: p.to, html: '' })
      continue
    }
    const parse = (): string => md.parse(markdown, { async: false }) as string
    const pageWide = hasHeadingLine(markdown) || markdown.includes('[^')
    blocks.push({ from: p.from, to: p.to, html: pageWide ? parse() : cachedBlockHtml(switches + markdown, parse) })
  }
  blocks.sort((a, b) => a.from - b.from)
  const words = countWords(body)
  return { blocks, toc, words, definitions: own }
}
