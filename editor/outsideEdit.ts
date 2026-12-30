// Another tool changed the file while a block is open for editing. These work out where the open text
// is now and what to draw around it, so typing goes on where it was.
import { countBlockWords } from './vendor/render.js'
import { gapsAt } from './addBlock'
import { blocksInView, spanOf } from './blocks'
import type { Editing } from './openFile'
import { changesBetween, type Edit, type start } from './sync'
import type { mountTableEditing } from './tableEdit'
import type { View } from './view'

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

/** Takes in what other tools (an agent, another editor) write to the file. */
export function mountOutsideEdits({ scroll, docEl, file, page, folds, draw, cancelRedraw, notifyIdle }: View, o: {
  doc: Pick<Awaited<ReturnType<typeof start>>, 'onReplace'>
  tables: ReturnType<typeof mountTableEditing>
  /** Runs `change`; the first of `nodes` still on the page stays where it is on the screen. */
  holdStill: (nodes: HTMLElement[], change: () => void) => void
  /** Drops what was begun on the page as it was: a press, a move, the + menu. */
  forget: () => void
}): void {
  const { tables } = o

  /** Shows `before`, the file as it was when `el` was opened, around `el`, which covers from..to there.
   *  The outline and the counts come from the file as it is now. False when the page cannot be drawn so. */
  const drawAround = (el: HTMLElement, before: string, from: number, to: number): boolean => {
    if (file.text.trim() === '') return false
    try {
      const meta = page.refreshMeta(file.text)
      const around = meta && aroundOpenText(before, from, to, page.renderPart)
      if (!around) return false
      o.holdStill([el], () => draw({ ...meta, blocks: around.blocks }, { at: around.at, el }))
    } catch {
      return false
    }
    folds.reveal(el)
    file.stale = true // heading ids and note numbers count the open block too: draw it all once it closes
    return true
  }

  /** Takes in `next`, written by another tool, while a block is open: it stays open, with its cursor.
   *  False when that text is gone or cannot be told apart from the change. */
  const keepBlockOpen = (e: Editing, next: string, edits: Edit[]): boolean => {
    const text = e.editor.getText()
    if (e.isNew && file.text === file.before) {
      // Nothing of it is in the file yet: only its place moves.
      const start = e.pre.length - e.prefix.length
      if (edits.some((x) => x.from < start && x.to > start)) return false
      file.history.rebase(edits)
      const at = edits.reduce((sum, x) => (x.to <= start ? sum + x.insert.length - (x.to - x.from) : sum), start)
      Object.assign(e, gapsAt(next, at))
      e.pre = next.slice(0, at) + e.prefix
      e.post = e.suffix + next.slice(at)
      file.before = file.text = next
      e.from = e.to = e.editFrom = e.pre.length
    } else {
      if (!e.isNew && e.template !== '' && text === e.template) return false // shown, but not in the file
      const grown = text.length - e.originalLength
      const at = moveOpenText(edits, { from: e.from, to: e.to + grown }, { from: e.pre.length, to: e.pre.length + text.length })
      if (!at) return false
      if (at.inBlock) {
        // Its own text changed: what was typed so far becomes one undo step, and a new one starts.
        file.history.record(file.before, file.text)
        file.history.rebase(edits)
        e.editor.absorb(at.inside)
        file.before = next
        e.isNew = false
        e.prefix = e.suffix = ''
        e.originalLength = at.open.to - at.open.from
        e.originalHtml = ''
        e.restore = undefined // the rest of the block may read differently now
        e.from = at.block.from
        e.to = at.block.to
      } else {
        // The undo steps apply to the file as it was before this block was opened.
        const start = e.pre.length - e.prefix.length // without the gap a new block adds
        const original = e.isNew ? '' : file.before.slice(start, start + e.originalLength)
        const typed = grown + e.prefix.length + e.suffix.length
        const atStart = (offset: number): number => (offset <= start ? offset : offset < start + original.length + typed ? start : offset - typed)
        file.history.rebase(edits.map((x) => ({ ...x, from: atStart(x.from), to: atStart(x.to) })))
        if (!next.slice(0, at.open.from).endsWith(e.prefix)) e.prefix = ''
        if (!next.slice(at.open.to).startsWith(e.suffix)) e.suffix = ''
        file.before = next.slice(0, at.open.from - e.prefix.length) + original + next.slice(at.open.to + e.suffix.length)
        const moved = at.block.from - e.from
        e.from += moved
        e.to += moved
      }
      e.pre = next.slice(0, at.open.from)
      e.post = next.slice(at.open.to)
      e.editFrom = e.pre.length
      file.text = next
    }
    e.words = countBlockWords(e.pre, e.post)
    const from = e.isNew ? e.pre.length - e.prefix.length : e.from
    return drawAround(e.el, file.before, from, e.isNew ? from : e.to)
  }

  /** The same for a table being edited, when the change is outside the table. */
  const keepTableOpen = (table: NonNullable<ReturnType<typeof tables.open>>, next: string, edits: Edit[]): boolean => {
    const at = moveOpenText(edits, table, table)
    if (!at || at.inBlock) return false
    const span = spanOf(table.blk)
    const length = span.to - span.from
    const typed = table.to - table.from - length
    file.history.rebase(edits.map((x) => (x.from >= table.to ? { ...x, from: x.from - typed, to: x.to - typed } : x)))
    const before = next.slice(0, at.open.from) + table.before.slice(table.from, table.from + length) + next.slice(at.open.to)
    file.text = next
    tables.movedTo(at.open.from, before)
    return drawAround(table.blk, before, at.open.from, at.open.from + length)
  }

  o.doc.onReplace((text) => {
    // The file changed somewhere else (an agent, another editor); your typing is already merged in.
    cancelRedraw()
    o.forget()
    const next = file.received(text)
    const edits = changesBetween(file.text, next)
    const table = tables.open()
    const kept = file.editing ? keepBlockOpen(file.editing, next, edits) : table ? keepTableOpen(table, next, edits) : false
    if (!kept) {
      const lost = file.editing ? 'text' : table ? 'table' : ''
      if (file.editing) {
        file.editing.stop.abort()
        file.editing.editor.destroy()
        file.editing = null
        file.history.clear()
      } else if (table) {
        tables.drop()
        file.history.clear()
      } else {
        file.history.rebase(edits)
      }
      file.text = next
      // Text that came or went above does not push away what is being read. At the top there is nothing above.
      o.holdStill(scroll.scrollTop > 0 ? blocksInView(docEl, scroll.getBoundingClientRect()) : [], () => draw())
      if (lost) page.say(`Another tool changed the ${lost} you were editing`) // after the draw, which shows the word count there
      notifyIdle()
    }
    file.historyChanged()
  })
}
