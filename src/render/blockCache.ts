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

/** Lets the cache hold a page of `chars` characters. Each block is kept with its HTML, which holds a data
 *  image again: about three times the file. Only grown: an edited block drawn on its own must not
 *  shrink it and push the page out. */
export const makeRoomFor = (chars: number): void => {
  blockCharsBudget = Math.min(MAX_BLOCK_CHARS_LARGE, Math.max(blockCharsBudget, chars * 3))
}

/** The HTML kept under `key`, or what `parse` gives, which is then kept. */
export const cachedBlockHtml = (key: string, parse: () => string): string => {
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
