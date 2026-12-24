// Another tool changed the file while a block is open for editing. These work out where the open text
// is now and what to draw around it, so typing goes on where it was.
import type { Edit } from './sync'

type Span = { from: number; to: number }

const grew = (edits: readonly Edit[]): number => edits.reduce((sum, e) => sum + e.insert.length - (e.to - e.from), 0)

/** Where `block` and the part of it `open` in the editor are after `edits`. `inside` holds the edits to
 *  the open text, in its own offsets, and `inBlock` tells whether anything in the block changed. Null
 *  when an edit crosses the edge of either one. */
export function moveOpenText(
  edits: readonly Edit[], block: Span, open: Span
): { block: Span; open: Span; inside: Edit[]; inBlock: boolean } | null {
  // Text put right at an edge belongs to the span unless a line break sets it apart.
  const isBefore = (e: Edit, s: Span): boolean => e.to <= s.from && (e.from < s.from || e.insert.endsWith('\n'))
  const isAfter = (e: Edit, s: Span): boolean => e.from >= s.to && (e.to > s.to || e.insert.startsWith('\n') || e.insert.endsWith('\n'))
  const split = (s: Span): { before: Edit[]; within: Edit[] } | null => {
    const before = edits.filter((e) => isBefore(e, s))
    const within = edits.filter((e) => !isBefore(e, s) && !isAfter(e, s))
    return within.every((e) => e.from >= s.from && e.to <= s.to) ? { before, within } : null
  }
  const b = split(block)
  const o = split(open)
  if (!b || !o) return null
  const place = (s: Span, { before, within }: { before: Edit[]; within: Edit[] }): Span => {
    const from = s.from + grew(before)
    return { from, to: from + s.to - s.from + grew(within) }
  }
  return {
    block: place(block, b),
    open: place(open, o),
    inside: o.within.map((e) => ({ ...e, from: e.from - open.from, to: e.to - open.from })),
    inBlock: b.within.length > 0
  }
}

/** The blocks of `text` with the open one, from..to, as block `at`; for a new block, where from = to,
 *  one is added. The open text is not read: a fence just begun in it would take in the rest of the
 *  page. Null when the text around it no longer leaves it a block of its own. */
export function aroundOpenText<B extends { from: number; to: number; html: string }>(
  text: string, from: number, to: number, render: (text: string) => B[]
): { blocks: (B | { from: number; to: number; html: string })[]; at: number } | null {
  const held = { from, to, html: '' }
  // An empty heading of the same length stands in for it: that joins no neighbor.
  const own = text.slice(from, to)
  const breaks = /\n*$/.exec(own)![0]
  const blocks = render(text.slice(0, from) + (to > from ? '#'.padEnd(own.length - breaks.length) + breaks : '') + text.slice(to))
  const first = blocks.findIndex((b) => (to > from ? b.to > from : b.from >= from))
  const at = first < 0 ? blocks.length : first
  if (to === from) return { blocks: [...blocks.slice(0, at), held, ...blocks.slice(at)], at }
  const over = blocks.filter((b) => b.from < to && b.to > from)
  if (over.length !== 1 || over[0].from !== from || over[0].to > to) return null
  return { blocks: blocks.map((b, i) => (i === at ? held : b)), at }
}
