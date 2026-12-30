// The open file: its text, what is open for editing in it, how changes are saved, and its undo steps.
import type { LiveEditor } from './vendor/live.js'
import { PageHistory } from './history'
import { lineEnding, type start } from './sync'

type Doc = Awaited<ReturnType<typeof start>>
/** A block open for editing. */
export type Editing = {
  el: HTMLElement
  host: HTMLElement
  editor: LiveEditor
  from: number
  to: number
  editFrom: number
  originalLength: number
  originalHtml: string
  trackedHtml?: string
  hadNote: boolean
  restore?: () => void
  stop: AbortController
  /** A new block, not in the file until something is typed in it; `prefix` and `suffix` are the
   *  blank lines that then set it off. */
  isNew: boolean
  prefix: string
  suffix: string
  /** Text put in the editor when it was opened; it is not in the file until more is typed. */
  template: string
  /** The file before and after the text in the editor. */
  pre: string
  post: string
  words: (block: string) => number
}
/** Where the cursor was when something was left, in the file as it was then: typing goes on there. `near` is
 *  the end of the text before it, as a block does not hold the spaces after it. */
type Left = { text: string; at: number; near: number; cell?: number }
export type OpenFile = ReturnType<typeof createOpenFile>

/** `text` with \n for every line break. */
export const withPlainBreaks = (text: string): string => (text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text)

export function createOpenFile(doc: Pick<Doc, 'value' | 'change'>, historyChanged: () => void) {
  let eol = lineEnding(doc.value, '\n') // line endings are kept as the file has them
  /** `text` with the file's line endings. */
  const written = (text: string): string => (eol === '\n' ? text : text.replace(/\n/g, eol))
  // The long parts around the block being edited are the same for every letter typed: they are put in the
  // file's line endings once.
  let around = { pre: '', post: '', eol: '', before: '', after: '' }
  const text = withPlainBreaks(doc.value)
  const file = {
    /** The file as it is now, with \n for every line break. */
    text,
    /** The file as it was when the block being edited was opened. */
    before: text,
    editing: null as Editing | null,
    left: null as Left | null,
    /** An edit changed something other blocks show (a heading id, a footnote number, a definition). */
    stale: false,
    history: new PageHistory(),
    historyChanged,
    save(): void {
      doc.change(written(file.text))
    },
    /** Saves the text, which is `pre`, `piece` and `post`. */
    saveBlock(pre: string, piece: string, post: string): void {
      if (around.pre !== pre || around.post !== post || around.eol !== eol) around = { pre, post, eol, before: written(pre), after: written(post) }
      doc.change(around.before + written(piece) + around.after)
    },
    /** One undo step from `before` to `after`. */
    record(before: string, after: string): void {
      file.history.record(before, after)
      historyChanged()
    },
    /** Changes the file to `next` as one undo step. */
    change(next: string): void {
      file.record(file.text, next)
      file.text = next
      file.save()
    },
    /** How much longer the open text is in the file than it was. What the + put in the editor is not there yet. */
    grown(): number {
      return file.editing && file.text !== file.before ? file.editing.editor.getText().length - file.editing.originalLength : 0
    },
    /** The text another tool wrote: its line endings are the file's now. */
    received(next: string): string {
      eol = lineEnding(next, eol)
      return withPlainBreaks(next)
    },
    /** How far `blk` moves in the file once the block being edited is closed. */
    shiftOf(blk: Node): number {
      const isBelow = file.editing && file.editing.el.compareDocumentPosition(blk) & Node.DOCUMENT_POSITION_FOLLOWING
      return isBelow ? file.text.length - file.before.length : 0
    }
  }
  return file
}
