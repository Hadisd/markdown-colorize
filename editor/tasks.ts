// Task lists: `- [ ] todo` and `1. [x] done`. render.ts draws each box as a button; clicking it
// changes the one character between the brackets in the file.
import { spanOf } from './blocks'
import type { View } from './view'

// A list item (inside quotes too) that starts with a box. marked, like GitHub, needs a space after
// the box, and a list marker before it.
const TASK = /^((?:[ \t]*>)*[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\[)([ xX])\] /
const FENCE = /^(?:[ \t]*>)*[ \t]*(?:[-*+][ \t]+|\d{1,9}[.)][ \t]+)?(`{3,}|~{3,})(.*)$/

/**
 * Where the boxes of a block's Markdown are: the offset of the character between the brackets of
 * each task, in the order they are drawn. Fenced code is skipped, so a `- [ ]` shown in a code
 * sample is not a box.
 */
export function taskMarks(source: string): number[] {
  const marks: number[] = []
  let fence = ''
  let offset = 0
  for (const line of source.split('\n')) {
    const f = FENCE.exec(line)
    if (fence) {
      // A fence closes with the same character, at least as many times, and nothing after it.
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && f[2].trim() === '') {
        fence = ''
      }
    } else if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = f[1]
    } else {
      const m = TASK.exec(line)
      if (m) {
        marks.push(offset + m[1].length)
      }
    }
    offset += line.length + 1
  }
  return marks
}

/** The text with the box at `at` ticked or cleared, or null when `at` is not a box any more. */
export function toggleTask(text: string, at: number): string | null {
  const c = text[at]
  if (!(c === ' ' || c === 'x' || c === 'X') || text[at - 1] !== '[' || text[at + 1] !== ']') {
    return null
  }
  return text.slice(0, at) + (c === ' ' ? 'x' : ' ') + text.slice(at + 1)
}

/** A click on a box ticks or clears it in the file, without opening its block (clicks.ts leaves buttons alone). One
 *  click is one undo step. */
export function mountTaskBoxes({ docEl, canEdit, file, page, draw, blockAt }: View, o: {
  /** Where `blk` is in the file, with what is typed so far in an open table. */
  placeOf: (blk: HTMLElement) => { from: number }
  /** Closes whatever is being edited; `box` stays where it is on the screen. */
  closeOpen: (box: HTMLElement) => void
  editMarkdown: (blk: HTMLElement) => void
}): void {
  docEl.addEventListener('click', (event) => {
    const box = (event.target as HTMLElement).closest<HTMLButtonElement>('button.task')
    const blk = box?.closest<HTMLElement>('.blk')
    if (!box || !blk || !canEdit || file.editing?.el === blk) {
      return
    }
    event.preventDefault()
    const boxIndex = Array.from(blk.querySelectorAll('button.task')).indexOf(box)
    const expectedFrom = o.placeOf(blk).from + file.shiftOf(blk)
    o.closeOpen(box) // another block being edited: finish it first, so this block's place in the file is current
    const liveBlk = blk.isConnected ? blk : blockAt(expectedFrom, true)
    const liveBox = blk.isConnected ? box : liveBlk?.querySelectorAll<HTMLButtonElement>('button.task')[boxIndex]
    if (!liveBlk || !liveBox) {
      return
    }
    const { from, to } = spanOf(liveBlk)
    const boxes = Array.from(liveBlk.querySelectorAll('button.task'))
    const marks = from >= 0 && to <= file.text.length ? taskMarks(file.text.slice(from, to)) : []
    const at = from + (marks[boxes.indexOf(liveBox)] ?? -1)
    const next = marks.length === boxes.length ? toggleTask(file.text, at) : null
    if (next === null) {
      o.editMarkdown(liveBlk) // the boxes and the Markdown do not line up: edit it by hand
      return
    }
    if ((file.text[at] !== ' ') !== liveBox.classList.contains('done')) {
      draw() // the page is behind the file; show it as it is rather than guess
      return
    }
    file.change(next)
    page.changedInPlace(liveBlk)
    const done = next[at] !== ' '
    liveBox.classList.toggle('done', done)
    liveBox.classList.toggle('todo', !done)
    liveBox.closest('li')?.classList.toggle('is-done', done)
    liveBox.setAttribute('aria-pressed', String(done))
    liveBox.setAttribute('aria-label', done ? 'Done' : 'To do')
  })
}
