/** How much of `a` and `b` is the same at the start and, after that, at the end. Long texts are compared
 *  a piece at a time, which is many times faster than letter by letter. */
export function commonEnds(a: string, b: string): { start: number; end: number } {
  const PIECE = 2048
  const max = Math.min(a.length, b.length)
  let start = 0
  while (start + PIECE <= max && a.slice(start, start + PIECE) === b.slice(start, start + PIECE)) start += PIECE
  while (start < max && a[start] === b[start]) start++
  let end = 0
  const rest = max - start
  while (end + PIECE <= rest && a.slice(a.length - end - PIECE, a.length - end) === b.slice(b.length - end - PIECE, b.length - end)) end += PIECE
  while (end < rest && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return { start, end }
}
