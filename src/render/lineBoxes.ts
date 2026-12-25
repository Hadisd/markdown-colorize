// A long code block is drawn in boxes of lines. The browser lays out all the text of a box again at each
// letter typed in it: without them, that is the whole block.

const LINES = 100

/** Highlighted code, in boxes when it is long. A box ends between two lines, outside any color that goes on. */
export const inLineBoxes = (html: string): string => {
  // Needs at least 2 * LINES newlines to split into 2+ boxes: skip scanning spans for short blocks.
  let nl = 0
  for (let at = html.indexOf('\n'); at >= 0; at = html.indexOf('\n', at + 1)) {
    if (++nl >= LINES * 2) break
  }
  if (nl < LINES * 2) return html

  const boxes: string[] = []
  let from = 0
  let lines = 0
  let open = 0
  let pos = 0
  while (pos < html.length) {
    const ch = html.charCodeAt(pos)
    if (ch === 10) {
      if (++lines >= LINES && open === 0) {
        boxes.push(html.slice(from, pos + 1))
        from = pos + 1
        lines = 0
      }
      pos++
    } else if (ch === 60) {
      if (html.startsWith('<span', pos)) {
        open++
        pos += 5
      } else if (html.startsWith('</span', pos)) {
        open--
        pos += 6
      } else {
        pos++
      }
    } else {
      const nextNl = html.indexOf('\n', pos)
      const nextLt = html.indexOf('<', pos)
      if (nextNl < 0 && nextLt < 0) break
      pos = nextNl < 0 ? nextLt : nextLt < 0 ? nextNl : nextNl < nextLt ? nextNl : nextLt
    }
  }
  if (boxes.length < 2) return html
  if (from < html.length) boxes.push(html.slice(from))
  return boxes.map((box) => `<span class="lines"><span>${box}</span></span>`).join('')
}
