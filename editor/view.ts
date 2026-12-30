// The drawn page of the open file: finds its blocks, and draws it again now, or once nothing is being edited.
import type { BlockRender } from './vendor/render.js'
import { gapsAt } from './addBlock'
import { blockAt as findBlockAt } from './blocks'
import type { mountFolding } from './fold'
import { jump } from './inView'
import type { OpenFile } from './openFile'
import type { mountPage } from './page'

/** A redraw of the whole page waits until typing has stopped for this long. */
const REDRAW_MS = 400

export type View = ReturnType<typeof createView>
export function createView(o: {
  scroll: HTMLElement
  docEl: HTMLElement
  canEdit: boolean
  file: OpenFile
  page: ReturnType<typeof mountPage>
  folds: ReturnType<typeof mountFolding>
  /** Whether a table is being edited. */
  inTable: () => boolean
}) {
  const { docEl, file, page, folds } = o
  let redrawTimer: ReturnType<typeof setTimeout> | undefined
  const cancelRedraw = (): void => clearTimeout(redrawTimer)
  const draw = (rendered?: BlockRender, held?: { at: number; el: HTMLElement }): void => {
    file.stale = false
    page.draw(file.text, rendered, held)
  }
  /** Redraws the whole page once nothing is being edited, when an edit left it stale. Called again
   *  whenever a block or a table is left, so a redraw put off by editing still happens. */
  const scheduleRedraw = (): void => {
    cancelRedraw()
    if (!file.stale) return
    redrawTimer = setTimeout(() => {
      // A table cell being typed in would be wiped out; leaving it calls this again.
      if (!isBusy()) draw()
    }, REDRAW_MS)
  }

  const blockAt = (at: number, includeEnd = false): HTMLElement | undefined => findBlockAt(docEl, at, includeEnd)
  const scrollTo = (blk: HTMLElement | undefined): void => { if (blk) jump(blk, () => blk.scrollIntoView({ block: 'nearest' })) }

  /** Whether something is being edited. */
  const isBusy = (): boolean => file.editing !== null || o.inTable()
  const idleWaiters: (() => void)[] = []
  const notifyIdle = (): void => {
    if (!isBusy()) for (const wake of idleWaiters.splice(0)) wake()
  }
  const waitUntilIdle = (): Promise<void> => (isBusy() ? new Promise((resolve) => idleWaiters.push(resolve)) : Promise.resolve())

  /** Puts `text` in blocks of its own at `at`, as one undo step, and gives the first one. */
  const addMarkdown = (at: number, text: string): HTMLElement | undefined => {
    cancelRedraw()
    const { prefix, suffix } = gapsAt(file.text, at)
    file.change(file.text.slice(0, at) + prefix + text + suffix + file.text.slice(at))
    draw()
    const blk = blockAt(at + prefix.length)
    folds.reveal(blk)
    return blk
  }
  return { ...o, draw, cancelRedraw, scheduleRedraw, blockAt, scrollTo, isBusy, notifyIdle, waitUntilIdle, addMarkdown }
}
