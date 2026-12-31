// Color codes in text, such as #a5e3eb and rgb(165, 227, 235). A small square in that color is drawn after each, on the
// page (render/page.ts) and in an open block (live/colors.ts), so that opening one moves nothing.

const CODE = /(?<![\w&/=?#.-]|\]\()#[0-9a-f]{3,8}(?![\w-])|(?<![\w-])(?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\([ \t]*[-+\d.](?:[-+\d.,%/ \t]|deg|turn|rad|none){4,60}\)/gi
/** Whether a text may hold one: a quick look. */
export const MAY_HAVE_COLOR = /#[0-9a-f]{3}|(?:rgb|hsl|hwb|lab|lch)a?\(/i

const WORDS = /^(?:accede|beaded|bedded|beefed|dabbed|decade|deeded|deface|efface|facade|cafebabe|deadbeef|feedface)$/
/** Whether `digits`, those after a #, are a color rather than the number of an issue or a word. */
function isColor(digits: string, inCode: boolean): boolean {
  const { length } = digits
  if (length === 3 || length === 4) {
    if (!inCode) return false // #123 and #add are other things
    return (/\d/.test(digits) && /[a-f]/.test(digits)) || (/^(.)\1\1/.test(digits) && !(length === 4 && /\d{4}/.test(digits)))
  }
  if (length !== 6 && length !== 8) return false
  if (/^\d+$/.test(digits)) return inCode ? length === 6 : /^(?:(\d)\1(\d)\2(\d)\3|(\d\d)\4\4)$/.test(digits) // #333333, #112233
  return !WORDS.test(digits)
}

/** The color codes in `text`. In `inline code` short ones such as #fff count too. */
export function colorCodes(text: string, inCode: boolean): { from: number; to: number; code: string }[] {
  if (!MAY_HAVE_COLOR.test(text)) return []
  return [...text.matchAll(CODE)]
    .filter(([code]) => (code[0] === '#' ? isColor(code.slice(1).toLowerCase(), inCode) : /^[34]$/.test(`${code.match(/[\d.]+|none/g)?.length}`)))
    .map(({ 0: code, index }) => ({ from: index, to: index + code.length, code }))
}
