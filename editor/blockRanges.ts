type SourceRange = { from: number; to: number }

/** Whether the replacement's standalone blocks match the same region parsed in the whole file. */
export function fitsReplacement(
  page: readonly SourceRange[], from: number, to: number, replacement: readonly SourceRange[]
): boolean {
  // Skip blocks entirely before the edit. A block that starts earlier and ends inside it
  // must be checked too: the edit can join neighbors on either side.
  let first = 0
  let end = page.length
  while (first < end) {
    const mid = (first + end) >>> 1
    if (page[mid].to <= from) first = mid + 1
    else end = mid
  }
  for (const block of replacement) {
    const expected = page[first++]
    if (expected?.from !== from + block.from || expected.to !== from + block.to) return false
  }
  return first >= page.length || page[first].from >= to
}
