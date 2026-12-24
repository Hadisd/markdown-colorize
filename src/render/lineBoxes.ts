// A long code block is drawn in boxes of lines. The browser lays out all the text of a box again at each
// letter typed in it: without them, that is the whole block.

const LINES = 100

/** Highlighted code, in boxes when it is long. A box ends between two lines, outside any color that goes on. */
export const inLineBoxes = (html: string): string => {
  const boxes: string[] = []
  let from = 0
  let lines = 0
  let open = 0
  for (const { 0: found, index } of html.matchAll(/<\/?span|\n/g)) {
    if (found === '<span') open++
    else if (found === '</span') open--
    else if (++lines >= LINES && open === 0) {
      boxes.push(html.slice(from, index + 1))
      from = index + 1
      lines = 0
    }
  }
  if (boxes.length < 2) return html
  if (from < html.length) boxes.push(html.slice(from))
  return boxes.map((box) => `<span class="lines"><span>${box}</span></span>`).join('')
}
