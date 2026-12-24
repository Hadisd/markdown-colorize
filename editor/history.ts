// Undo and redo for the whole page. Orca keeps no undo history for plugin editors, and a block's own
// editor forgets its history when you leave the block, so each editing session is recorded here as
// one small change (what was replaced, and what replaced it).

import { commonEnds } from './commonEnds'
import type { Edit } from './sync'

type Patch = { from: number; removed: string; inserted: string }

/** The smallest single change that turns `a` into `b`. */
export function patchBetween(a: string, b: string): Patch {
  const { start, end } = commonEnds(a, b)
  return { from: start, removed: a.slice(start, a.length - end), inserted: b.slice(start, b.length - end) }
}

const MAX_STEPS = 300

/** The steps that still apply once `edits` changed the text the newest one applies to, moved to their
 *  new places. `made` is what a step left in that text and `was` what stood there before it. A step
 *  whose own text was changed is dropped, with the older ones that depend on it. */
function rebaseSteps(steps: Patch[], edits: readonly Edit[], made: 'inserted' | 'removed', was: 'inserted' | 'removed'): Patch[] {
  const kept: Patch[] = []
  let now = edits
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i]
    const end = step.from + step[made].length
    if (now.some((e) => e.to > step.from && e.from < end)) break
    const before = now.filter((e) => e.to <= step.from)
    kept.push({ ...step, from: before.reduce((at, e) => at + e.insert.length - (e.to - e.from), step.from) })
    const grew = step[was].length - step[made].length
    now = now.map((e) => (e.to <= step.from ? e : { ...e, from: e.from + grew, to: e.to + grew }))
  }
  return kept.reverse()
}

export class PageHistory {
  private undoSteps: Patch[] = []
  private redoSteps: Patch[] = []

  get canUndo(): boolean {
    return this.undoSteps.length > 0
  }
  get canRedo(): boolean {
    return this.redoSteps.length > 0
  }

  /** Records one editing session that turned `before` into `after`. */
  record(before: string, after: string): void {
    if (before === after) {
      return
    }
    this.undoSteps.push(patchBetween(before, after))
    if (this.undoSteps.length > MAX_STEPS) {
      this.undoSteps.shift()
    }
    this.redoSteps = []
  }

  /** The text with the last session taken back, or null when there is nothing (safe) to undo. */
  undo(current: string): { text: string; at: number } | null {
    const step = this.undoSteps.pop()
    if (!step) {
      return null
    }
    if (current.slice(step.from, step.from + step.inserted.length) !== step.inserted) {
      this.clear() // the text is no longer what this step made; stop rather than damage it
      return null
    }
    this.redoSteps.push(step)
    return { text: current.slice(0, step.from) + step.removed + current.slice(step.from + step.inserted.length), at: step.from }
  }

  redo(current: string): { text: string; at: number } | null {
    const step = this.redoSteps.pop()
    if (!step) {
      return null
    }
    if (current.slice(step.from, step.from + step.removed.length) !== step.removed) {
      this.clear()
      return null
    }
    this.undoSteps.push(step)
    return { text: current.slice(0, step.from) + step.inserted + current.slice(step.from + step.removed.length), at: step.from }
  }

  /** Another tool made `edits` to the current text: keeps the steps it did not touch. */
  rebase(edits: readonly Edit[]): void {
    this.undoSteps = rebaseSteps(this.undoSteps, edits, 'inserted', 'removed')
    this.redoSteps = rebaseSteps(this.redoSteps, edits, 'removed', 'inserted')
  }

  /** Forget everything, for when old steps no longer apply. */
  clear(): void {
    this.undoSteps = []
    this.redoSteps = []
  }
}
