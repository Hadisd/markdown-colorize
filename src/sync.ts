import { diffChars, diffLines } from 'diff'
import { commonEnds } from '../editor/commonEnds'

export type Edit = { from: number; to: number; insert: string }

function changedSpan(base: string, changed: string): Edit {
  const { start, end } = commonEnds(base, changed)
  return { from: start, to: base.length - end, insert: changed.slice(start, changed.length - end) }
}

/** Separate changed ranges, in offsets into the original text. */
function editsBetween(base: string, changed: string): Edit[] | null {
  const { start, end } = commonEnds(base, changed)
  const bEnd = base.length - end
  const cEnd = changed.length - end
  if (start === bEnd && start === cEnd) return []
  // Pure insertion or pure deletion needs no character diff.
  if (start === bEnd || start === cEnd) return [{ from: start, to: bEnd, insert: changed.slice(start, cEnd) }]
  const parts = diffChars(base.slice(start, bEnd), changed.slice(start, cEnd), { timeout: 100, maxEditLength: 2000 })
  if (!parts) return null
  return editsIn(parts).map((e) => ({ from: e.from + start, to: e.to + start, insert: e.insert }))
}

function editsIn(parts: { value: string; added?: boolean; removed?: boolean }[]): Edit[] {
  const edits: Edit[] = []
  let at = 0
  for (const part of parts) {
    if (!part.added && !part.removed) {
      at += part.value.length
      continue
    }
    let edit = edits.at(-1)
    if (!edit || edit.to !== at) {
      edit = { from: at, to: at, insert: '' }
      edits.push(edit)
    }
    if (part.removed) {
      at += part.value.length
      edit.to = at
    } else {
      edit.insert += part.value
    }
  }
  return edits
}

const isSingleLine = (s: string): boolean => {
  const nl = s.indexOf('\n')
  return nl < 0 || nl === s.length - 1
}

/** What turns `before` into `after`, in order, found by line and then cut to the text that differs.
 *  A file too different to compare in time gives one change. */
export function changesBetween(before: string, after: string): Edit[] {
  if (before === after) return []
  const { start, end } = commonEnds(before, after)
  const whole: Edit = { from: start, to: before.length - end, insert: after.slice(start, after.length - end) }
  // Restrict diffLines to only the lines that actually differ (skips splitting unchanged lines).
  const from = start === 0 ? 0 : before.lastIndexOf('\n', start - 1) + 1
  const nl = before.indexOf('\n', before.length - end)
  const bEnd = nl < 0 ? before.length : nl + 1
  const aEnd = after.length - (before.length - bEnd)
  const bSlice = before.slice(from, bEnd)
  const aSlice = after.slice(from, aEnd)
  if (isSingleLine(bSlice) && isSingleLine(aSlice)) return [whole]
  const parts = diffLines(bSlice, aSlice, { timeout: 100 })
  if (!parts) return [whole]
  return editsIn(parts).map((e) => {
    const span = changedSpan(bSlice.slice(e.from, e.to), e.insert)
    return { from: from + e.from + span.from, to: from + e.from + span.to, insert: span.insert }
  })
}

/** Keeps separate edits on both sides; only overlapping edits use the file on disk. */
export function mergeText(base: string, outside: string, mine: string): string {
  if (mine === base || mine === outside) return outside
  if (outside === base) return mine

  // Separate spans need no detailed diff, even when one side rewrites most of the file.
  const o = changedSpan(base, outside)
  const m = changedSpan(base, mine)
  if (o.to <= m.from && o.from < m.from) return base.slice(0, o.from) + o.insert + base.slice(o.to, m.from) + m.insert + base.slice(m.to)
  if (m.to <= o.from && m.from < o.from) return base.slice(0, m.from) + m.insert + base.slice(m.to, o.from) + o.insert + base.slice(o.to)

  const external = editsBetween(base, outside)
  const draft = editsBetween(base, mine)
  // A costly merge must not freeze the editor or silently discard either version.
  if (!external || !draft) {
    return `<<<<<<< Colorized\n${mine}${mine.endsWith('\n') ? '' : '\n'}=======\n${outside}${outside.endsWith('\n') ? '' : '\n'}>>>>>>> On disk\n`
  }
  let at = 0
  const local = draft.filter((edit) => {
    while (at < external.length && external[at].to < edit.from) at++
    for (let i = at; i < external.length && external[i].from <= edit.to; i++) {
      const other = external[i]
      if (edit.from < other.to && other.from < edit.to) return false
      // The same insertion already on disk must not be inserted a second time.
      if (edit.from === edit.to && other.from === other.to && edit.from === other.from && edit.insert === other.insert) return false
    }
    return true
  })
  // Insertions at a replacement's start go first; different concurrent insertions keep disk order.
  const edits = [...external, ...local].sort((a, b) => a.from - b.from || a.to - b.to)
  const pieces: string[] = []
  let from = 0
  for (const edit of edits) {
    pieces.push(base.slice(from, edit.from), edit.insert)
    from = edit.to
  }
  pieces.push(base.slice(from))
  return pieces.join('')
}
