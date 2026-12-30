// marked reads a file in two steps: its blocks, then the text in them. The second is done here block by block, only
// for the blocks that are drawn.
import type { Marked, Token, Tokens } from 'marked'

type Lexer = InstanceType<Marked['Lexer']>
/** The texts still to be read, each with the list its tokens go in. */
export type InlineQueue = { src: string; tokens: Token[] }[]

/** Hydrates only the inline tokens belonging to a single uncached block token, skipping re-block-lexing. */
const fillInline = (token: Token, lexer: Lexer, inlineSrc: Map<Token[], string>): void => {
  if (token.type === 'table') {
    const t = token as Tokens.Table
    for (const cell of t.header) {
      const src = inlineSrc.get(cell.tokens)
      if (src !== undefined) {
        inlineSrc.delete(cell.tokens)
        lexer.inlineTokens(src, cell.tokens)
      }
    }
    for (const row of t.rows) {
      for (const cell of row) {
        const src = inlineSrc.get(cell.tokens)
        if (src !== undefined) {
          inlineSrc.delete(cell.tokens)
          lexer.inlineTokens(src, cell.tokens)
        }
      }
    }
    return
  }
  if (token.type === 'list') {
    for (const item of (token as Tokens.List).items) {
      for (const child of item.tokens) fillInline(child, lexer, inlineSrc)
    }
    return
  }
  if ('tokens' in token && Array.isArray(token.tokens)) {
    const src = inlineSrc.get(token.tokens)
    if (src !== undefined) {
      inlineSrc.delete(token.tokens)
      lexer.inlineTokens(src, token.tokens)
    } else {
      for (const child of token.tokens) fillInline(child, lexer, inlineSrc)
    }
  }
}

/** Fills in one block. The lexer is shared by the page, so what a block leaves open (an <a> or <pre>
 *  without its closing tag) is forgotten first: it would stop the links in every block after it. */
const hydrateToken = (token: Token, lexer: Lexer, inlineSrc: Map<Token[], string>): void => {
  lexer.state.inLink = false
  lexer.state.inRawBlock = false
  fillInline(token, lexer, inlineSrc)
}

/** Gives a function that fills in the texts of a block. Blocks lexed together share one queue. */
export const createFiller = (lexer: Lexer) => {
  const queueMaps = new WeakMap<InlineQueue, Map<Token[], string>>()
  return (token: Token, queue: InlineQueue): void => {
    let map = queueMaps.get(queue)
    if (!map) {
      map = new Map()
      for (const entry of queue) map.set(entry.tokens, entry.src)
      queueMaps.set(queue, map)
    }
    hydrateToken(token, lexer, map)
  }
}
