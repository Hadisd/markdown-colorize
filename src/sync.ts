import { diffChars } from 'diff'

type Edit = { from: number; to: number; insert: string }

function changedSpan(base: string, changed: string): Edit {
  let from = 0
  while (from < base.length && from < changed.length && base[from] === changed[from]) from++
  let to = base.length
  let end = changed.length
  while (to > from && end > from && base[to - 1] === changed[end - 1]) {
    to--
    end--
  }
  return { from, to, insert: changed.slice(from, end) }
}

/** Separate changed ranges, in offsets into the original text. */
function editsBetween(base: string, changed: string): Edit[] | null {
  const parts = diffChars(base, changed, { timeout: 100, maxEditLength: 2000 })
  if (!parts) return null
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
