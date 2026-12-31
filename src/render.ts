// Turns Markdown (or MDX) text into colored HTML, in blocks that know their place in the file. Bundled by
// tools/build.mjs into editor/vendor/render.js, because a plugin has no network and no bundler at run
// time. The parts are in render/.
import type { Links, Marked, Token, Tokens } from 'marked'
import { FRONT_MATTER } from '../editor/frontMatter'
import { cachedBlockHtml, makeRoomFor } from './render/blockCache'
import { definitionPicker } from './render/definitions'
import { scanNotes } from './render/extensions'
import { frontMatterHtml } from './render/frontMatter'
import { cachedHeadings, cachedSingleHeading, collectHeadings, hasHeadingLine } from './render/headings'
import { createFiller } from './render/inline'
import { defines } from './render/math/macros'
import { fileMacros } from './render/math/renderMath'
import { addHeadingText, formatHeading, NOTES, plainText, setMacros, withMarked, type TocEntry } from './render/page'
import { addLinks, cutIntoPieces, type Piece } from './render/pieces'
import { escapeHtml } from './render/text'
import { countFileWords } from './render/words'

export { highlight as highlightCode } from './render/highlight'
export { listItemRanges, listItems, type ListItem } from './render/listItems'
export { ANCHOR_PREFIX } from './render/text'
export { countBlockWords } from './render/words'

export type RenderOptions = {
  mdx?: boolean
  /** The file's link reference definitions, for a piece of it drawn on its own (one edited block). */
  definitions?: string
  /** The formulas before that piece that define commands. */
  commands?: string[]
  /** Return source ranges, outline, word count and definitions without generating HTML. */
  metaOnly?: boolean
}

/** One top-level piece of the page. `from` and `to` are offsets into the normalized text (line
 *  endings as \n), where text.slice(from, to) is exactly the Markdown that produced `html`. */
export type Block = { from: number; to: number; html: string }
export type BlockRender = {
  blocks: Block[]
  toc: TocEntry[]
  /** Of the whole text; 0 for a piece drawn with `RenderOptions.definitions`. */
  words: number
  /** The text's own link reference definitions ([id]: url), for `RenderOptions.definitions`. */
  definitions: string
  /** The formulas that define commands (\newcommand), with the place of their block, for `RenderOptions.commands`. */
  commands: { at: number; tex: string }[]
}

type Compiled = Parameters<Parameters<typeof withMarked>[5]>[0]

// Parsed link reference definitions for `options.definitions`, across repeated single-block renders.
let externalDefs = { source: '', links: Object.create(null) as Links }
const linksOf = (md: Marked, source: string): Links => {
  if (source.trim() === '') return Object.create(null) as Links
  if (externalDefs.source !== source) {
    const lexer = new md.Lexer(md.defaults)
    lexer.blockTokens(source, lexer.tokens)
    externalDefs = { source, links: lexer.tokens.links }
  }
  return externalDefs.links
}

const NO_LINKS = new Set(['code', 'hr', 'mathBlock'])

/** The formulas in each block that define commands: a redraw does not look for them again. */
const definingFormulas = new Map<string, string[]>()
const MAX_DEFINING = 500

/** Draws the pieces of one page, from the top. `links` are all the page's link definitions, `definitions` the same as
 *  Markdown, and `commands` formulas in front of it that define some. */
const createDrawing = ({ md, parser, mask }: Compiled, links: Links, definitions: string, commands: string[], hasNotes: boolean) => {
  const lexer = new md.Lexer(md.defaults)
  addLinks(lexer.tokens.links, links)
  const fill = createFiller(lexer)
  const usedBy = definitions === '' ? null : definitionPicker(definitions)
  // What else changes how a block is drawn: MDX, and which extensions this page turned on.
  const switches = `${mask & ~NOTES}\n`
  const known = fileMacros()
  for (const tex of commands) known.read(tex)

  /** The piece's Markdown, after the definitions of the links in it. */
  const markdownOf = (p: Piece): string => {
    const used = usedBy && !NO_LINKS.has(p.tokenType ?? '') ? usedBy(p.source) : ''
    return used ? `${used}\n\n${p.source}` : p.source
  }
  /** A note's number depends on the whole page. */
  const hasNote = (markdown: string): boolean => hasNotes && markdown.includes('[^')
  /** The piece's token with its texts read, when it was lexed for this page. */
  const tokenOf = (p: Piece): Token | undefined => {
    if (p.token && p.inlineQueue) fill(p.token, p.inlineQueue)
    return p.token
  }

  /** The formulas of the piece that define commands. The pieces from here on can use them. */
  const readCommands = (p: Piece): string[] => {
    if (!defines(p.source)) return []
    const key = switches + p.source
    let found = definingFormulas.get(key)
    if (!found) {
      found = []
      const add = ({ type, text, lang }: Token & { text?: string; lang?: string }): void => {
        const isFormula = type === 'mathInline' || type === 'mathBlock' || (type === 'code' && /^(?:math|katex)$/i.test(lang?.trim() ?? ''))
        if (isFormula && defines(text!)) found!.push(text!)
      }
      md.walkTokens(p.token ? [tokenOf(p)!] : md.lexer(p.source), add)
      if (definingFormulas.size >= MAX_DEFINING) definingFormulas.clear()
      definingFormulas.set(key, found)
    }
    for (const tex of found) known.read(tex)
    return found
  }

  /** Puts the headings of the piece in the outline. */
  const listHeadings = (p: Piece): void => {
    if (!(p.knownHasHeading ?? (hasHeadingLine(p.source) || hasNote(p.source)))) return
    const markdown = markdownOf(p)
    const find = () => collectHeadings(p.token && p.inlineQueue ? [tokenOf(p)!] : md.lexer(markdown))
    const found = hasNote(markdown) ? find() : cachedHeadings(switches + markdown, find)
    for (const { plain, depth } of found) addHeadingText(plain, depth)
  }

  /** A heading on its own: its HTML and text are kept, so a redraw only gives it its id. */
  const headingHtml = (p: Piece, markdown: string, key: string): string | null => {
    const heading = cachedSingleHeading(key + markdown, () => {
      const token = p.token ? tokenOf(p) : md.lexer(markdown).find((t) => t.type === 'heading')
      if (!token) return null
      const { depth, tokens } = token as Tokens.Heading
      return { depth, plain: plainText(tokens), inner: parser.parseInline(tokens) }
    })
    return heading && formatHeading(heading.depth, addHeadingText(heading.plain, heading.depth), heading.inner)
  }

  const html = (p: Piece): string => {
    if (p.defs) return `<div class="link-defs">${escapeHtml(p.source)}</div>\n`
    const markdown = markdownOf(p)
    const { macros, key: commandsKey } = known.usedIn(p.source)
    setMacros(macros)
    const key = switches + commandsKey
    const isNumbered = hasNote(markdown)
    const heading = p.knownSingleHeading && !isNumbered ? headingHtml(p, markdown, key) : null
    if (heading !== null) return heading
    const parse = (): string => {
      const token = tokenOf(p)
      return token ? parser.parse([token]) : md.parse(markdown, { async: false }) as string
    }
    const isPageWide = isNumbered || (p.knownHasHeading ?? hasHeadingLine(markdown))
    return isPageWide ? parse() : cachedBlockHtml(key + (p.cacheTag ?? '') + markdown, parse)
  }
  return { html, listHeadings, readCommands }
}

/**
 * Renders the page as blocks, so the editor can swap one block for an editable copy of its own
 * Markdown. Each block is parsed on its own; the link reference definitions are put in front of
 * every block that may use them, so reference links still work.
 */
export function renderBlocks(source: string, options: RenderOptions = {}): BlockRender {
  const mdx = options.mdx === true
  const isFile = options.definitions === undefined
  const text = source.includes('\r') ? source.replace(/\r\n?/g, '\n') : source
  makeRoomFor(text.length)
  const toc: TocEntry[] = []
  const notes = scanNotes(text)
  return withMarked(toc, new Map(), mdx, notes, text, (compiled) => {
    const { md, mask } = compiled
    const front = text.startsWith('---') ? FRONT_MATTER.exec(text) : null
    const base = front ? front[0].length : 0
    const notesKey = Array.from(notes.number.entries(), ([k, v]) => `${k}=${v}`).join('\u0001')
    const { pieces, defs, links } = cutIntoPieces(md, { text, base, mask, notesKey, mdx, isFile })

    // The definitions given come first: the first one of a name wins.
    const given = options.definitions ?? ''
    const all: Links = Object.assign(Object.create(null), linksOf(md, given))
    addLinks(all, links)
    const own = defs.join('\n')
    const definitions = given.trim() === '' ? own : own === '' ? given : `${given}\n${own}`
    const drawing = createDrawing(compiled, all, definitions, options.commands ?? [], notes.number.size > 0)
    const commands: BlockRender['commands'] = []

    const blocks: Block[] = front
      ? [{ from: 0, to: front[0].trimEnd().length, html: options.metaOnly ? '' : frontMatterHtml(front[1]) }]
      : []
    for (const p of pieces) {
      for (const tex of drawing.readCommands(p)) commands.push({ at: p.from, tex })
      if (options.metaOnly && !p.defs) drawing.listHeadings(p)
      blocks.push({ from: p.from, to: p.to, html: options.metaOnly ? '' : drawing.html(p) })
    }
    blocks.sort((a, b) => a.from - b.from)
    // A piece of a file is not counted.
    return { blocks, toc, words: isFile ? countFileWords(base === 0 ? text : text.slice(base)) : 0, definitions: own, commands }
  })
}
