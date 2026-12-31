// Opens a block for editing as Markdown in its place, or a part of it: a list item, a line of code. Closing it draws it again.
import { countBlockWords, highlightCode, type Block } from './vendor/render.js'
import { gapsAt } from './addBlock'
import { fitsReplacement } from './blockRanges'
import { blocksOf, insertBlock, neighborOf, previousBlock, setSpan, shiftBlocksAfter, spanOf, tidyParts } from './blocks'
import { el } from './dom'
import { endsEmpty } from './listText'
import { linelessAt, partAtSource, type PartHit } from './partialEdit'
import type { View } from './view'

/** A footnote mark, [^1]: its number depends on the whole page. */
export const NOTE_MARK = /\[\^[^\]\s]+\]/

/** For a click, where on screen the block's top was and, when known, the middle of the clicked line. */
export type ClickLocation = { at: number; part?: PartHit; top?: number; line?: number }
type NewTemplate = { text: string; cursor?: number }
export type StartEdit = ReturnType<typeof mountBlockEditing>['startEdit']

const escapeText = (t: string): string => t.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))

/** Read once when the page is there, before anyone clicks. */
const SAMPLE = '## a **b** *c*\n\n- [d](e) `f`\n  1. [ ] g #112233\n\n> h ==i==\n\n| j | k |\n| - | - |\n\n```js\nconst l = 1\n```\n'

export function mountBlockEditing(view: View, o: {
  /** Runs `close` now, or once the mouse button is released. */
  whenReleased: (close: () => void) => void
  finishTable: () => void
  /** Opens the link `href`. */
  follow: (href: string) => void
  /** The block that was clicked or has the focus, if it can be moved. */
  movable: () => HTMLElement | null
  /** Moves `blk` one place; gives it in its new one. */
  move: (blk: HTMLElement, direction: 'up' | 'down') => HTMLElement | null
  /** Moves the item of a list that has the cursor; see `onMoveItem` in src/live.ts. */
  moveItem: (direction: 'up' | 'down') => boolean | undefined
  /** Backspace at the start of what is open, or Delete at its end. */
  joinTo: (direction: 'up' | 'down', inCode: boolean) => void
  stepHistory: (kind: 'undo' | 'redo') => void
}) {
  const { scroll, docEl, canEdit, file, page, folds, draw, cancelRedraw, scheduleRedraw, blockAt, notifyIdle } = view
  const { changedInPlace, say } = page

  // The block editor is as large as all the rest. A file opens sooner when it is loaded after the page is
  // shown; it is there before anyone can click.
  let createLive: typeof import('./vendor/live.js').createLive | null = null
  let loadingEditor: Promise<void> | null = null
  let pendingStartId = 0
  const loadEditor = (): Promise<void> => {
    if (createLive) return Promise.resolve()
    return (loadingEditor ??= import('./vendor/live.js')
      .then((mod) => {
        createLive = mod.createLive
        // The first editor adds its styles, and the browser then styles the whole page again: not at the first click.
        // Its code is slow the first time it runs too, so it is given some of everything to read.
        const first = createLive(el('div'), { doc: SAMPLE, highlight: highlightCode, onChange: () => {}, onOpenLink: () => {} })
        first.setCursor(3)
        first.replace({ from: 3, to: 3, insert: 'a', selFrom: 4, selTo: 4 })
        first.destroy()
      })
      .catch((error) => {
        loadingEditor = null
        throw error
      }))
  }

  /** Closes the block being edited, draws it again and records the session as one undo step. */
  const endEdit = (focusResult = false): void => {
    if (!file.editing) {
      return
    }
    const { el: box, editor, from, to, editFrom, originalLength, originalHtml, trackedHtml, hadNote, restore, stop } = file.editing
    const wasFolded = folds.isFolded(box) // a folded heading stays folded when its text changes
    const delta = file.grown()
    const changed = file.before !== file.text // else only looked at: nothing else on the page moved
    const text = file.editing.isNew && !changed ? '' : file.text.slice(from, to + delta)
    const above = previousBlock(box)
    const before = editor.getText().slice(0, Math.min(editor.cursor(), originalLength + delta))
    const near = editFrom + before.trimEnd().length
    if (text !== '') file.left = { text: file.text, at: editFrom + before.length, near }
    file.editing = null
    stop.abort() // the block's focusout listener
    editor.destroy()
    file.record(file.before, file.text) // one undo step per editing session
    // Blocks after this one moved by however much the file grew or shrank.
    shiftBlocksAfter(box, file.text.length - file.before.length)
    // The whole file first: the outline, the word count, and the definitions of links and commands this block may use.
    // A definition added, changed or removed is used by other blocks too, so the page is redrawn.
    const meta = changed ? page.refreshMeta(file.text) : null
    // Removing a note changes other notes' numbers too.
    let wholePage = (meta?.definitionsChanged ?? false) || (changed && hadNote)
    if (!changed && (restore || originalHtml !== '')) {
      box.classList.remove('editing', 'editing-part')
      if (restore) restore()
      else box.innerHTML = originalHtml // as the page drew it, heading ids and all
      if (trackedHtml !== undefined) page.trackBlock(box, trackedHtml)
    } else {
      let pieces: Block[] = []
      try {
        if (text.trim() !== '') pieces = page.renderPart(text, from)
      } catch {
        pieces = []
      }
      // A fence or list can now swallow a neighboring block. The old DOM must be replaced
      // before another click uses its bounds.
      if (changed && (!meta || !fitsReplacement(meta.blocks, from, to + delta, pieces))) {
        cancelRedraw()
        draw()
        if (wasFolded) folds.fold(blockAt(editFrom))
        if (focusResult) (blockAt(near, true) ?? blockAt(editFrom, true))?.focus()
        notifyIdle()
        return
      }
      // Footnote numbers depend on the whole page, so such blocks trigger a redraw.
      wholePage ||= changed && (pieces.some((b) => /fn-ref|fn-def/.test(b.html)) || NOTE_MARK.test(text))
      if (text.trim() === '') {
        box.remove()
        tidyParts(docEl)
      } else {
        const shown = pieces.length ? pieces : [{ from: 0, to: text.length, html: `<p>${escapeText(text)}</p>` }]
        box.replaceWith(...shown.map((b) => page.makeBlock({ from: from + b.from, to: from + b.to, html: b.html })))
        tidyParts(docEl)
      }
      // Heading ids are numbered across the page ("a", "a-1"). The block was drawn on its own, so
      // redraw only if some id on the page is no longer the one the whole file gives it.
      wholePage ||= changed && meta !== null && !page.headingIdsMatch(meta.toc)
    }
    if (wasFolded) folds.fold(blockAt(editFrom))
    page.partsDrawn()
    if (focusResult) {
      // A new block left empty is gone: the one above it.
      ;(text === '' ? above : blockAt(near, true) ?? blockAt(from))?.focus() // Esc keeps you in the keyboard flow
    }
    // Redraw the whole page once typing has stopped. The need is remembered, so moving on to another
    // block (which cancels the timer) does not lose it: the next block to close schedules it again.
    file.stale ||= wholePage
    scheduleRedraw()
    notifyIdle()
  }

  /** Opens `blk` for editing; with null, a new block at `newAt` in the file (its end if not given). */
  const startEdit = (blk: HTMLElement | null, location: 'start' | 'end' | ClickLocation = 'end', newAt?: number, initial?: NewTemplate): void => {
    if (!canEdit) {
      return
    }
    if (!createLive) {
      const id = ++pendingStartId
      loadEditor().then(() => {
        if (id === pendingStartId) startEdit(blk, location, newAt, initial)
      }, () => say('The editor could not be loaded'))
      return
    }
    pendingStartId++
    o.finishTable()
    endEdit()
    if (blk && !blk.isConnected) {
      const at = typeof location === 'string' ? spanOf(blk)[location === 'start' ? 'from' : 'to'] : location.at
      const includeEnd = typeof location === 'string' ? location === 'end' : !location.part
      blk = blockAt(at, includeEnd) ?? null
      if (!blk) return
    }
    cancelRedraw()
    let box: HTMLElement
    let from: number
    let to: number
    let prefix = ''
    let suffix = ''
    const existing = blk !== null && !blk.classList.contains('blk-empty')
    if (blk && existing) {
      box = blk
      ;({ from, to } = spanOf(blk))
    } else {
      blk?.remove()
      from = to = newAt ?? file.text.length
      ;({ prefix, suffix } = gapsAt(file.text, from))
      box = document.createElement('div')
      box.className = 'blk'
      box.tabIndex = -1
      setSpan(box, from + prefix.length, to + prefix.length)
      insertBlock(docEl, box, newAt === undefined ? null : blocksOf(docEl).find((b) => spanOf(b).from >= from) ?? null)
      folds.refresh()
      folds.reveal(box) // under a folded heading
    }
    if (!(from >= 0 && to >= from && to <= file.text.length)) {
      return
    }
    const blockText = file.text.slice(from, to)
    const hit = typeof location === 'string' ? undefined : location.part
    const part = blk && hit ? partAtSource(blk, blockText, { ...hit, from: hit.from - from }) : undefined
    const raw = part ? blockText.slice(part.from, part.to) : blockText
    file.before = file.text
    const cursor = part?.cursor ?? (location === 'start' ? 0 : location === 'end' || hit ? raw.length : location.at - from)
    const pre = file.text.slice(0, from + (part?.from ?? 0)) + prefix
    let post = suffix + file.text.slice(part ? from + part.to : to)
    if (existing && hit?.kind !== 'code' && blk!.firstElementChild?.matches('ul, ol') && endsEmpty(raw)) {
      initial ??= { text: `${raw} `, cursor: cursor > raw.lastIndexOf('\n') ? undefined : cursor }
      post = post.replace(/^[ \t]+(?=\n|$)/, '') // the space that was there
    }
    const trackedHtml = existing ? page.htmlOf(box) : undefined
    const originalHtml = existing && !part ? box.innerHTML : ''
    const hadNote = box.querySelector('.fn-ref, .fn-def') !== null
    changedInPlace(box)
    box.classList.add('editing')
    const mounted = part?.mount()
    const host = mounted?.host ?? box
    if (mounted) box.classList.add('editing-part')
    else {
      // The text stays where it is: the space around it is what the block had.
      if (existing && box.firstElementChild) {
        box.style.setProperty('--above', getComputedStyle(box.firstElementChild).marginTop)
        box.style.setProperty('--below', getComputedStyle(box.lastElementChild!).marginBottom)
      }
      box.replaceChildren()
    }
    const editor = createLive(host, {
      doc: raw,
      codeLang: part?.codeLang,
      codeIndent: part?.codeIndent,
      isLoose: part?.isLoose,
      highlight: highlightCode,
      onChange: (text) => {
        // A new block left empty adds nothing, not even the blank line that would separate it.
        if (!file.editing) return
        // The same goes for one that still has only what the + menu put there.
        const { pre, post } = file.editing
        const unused = file.editing.isNew && text.trim() === '' || file.editing.template !== '' && text === file.editing.template
        file.text = unused ? file.before : pre + text + post
        if (unused) file.save()
        else file.saveBlock(pre, text, post)
        page.showWords(file.editing.words(text))
      },
      onOpenLink: o.follow,
      onExit: () => endEdit(true),
      onHistory: (kind) => {
        // Nothing was typed in this block: undo what was done on the page before it was opened.
        if (kind === 'undo' ? !file.history.canUndo : !file.history.canRedo) return
        endEdit()
        o.stepHistory(kind)
      },
      onMoveItem: o.moveItem,
      // A list item or a line of code is not the whole block: Esc first, then it can be moved.
      onMove: part ? undefined : (direction, cursor) => {
        if (!file.editing || o.movable() !== file.editing.el) return
        const { from } = file.editing
        const placed = o.move(file.editing.el, direction)
        const blk = placed ?? (file.editing ? null : blockAt(from))
        if (blk) startEdit(blk, { at: spanOf(blk).from + cursor }) // still editing it, in its new place
      },
      onJoin: (direction) => {
        o.joinTo(direction, part !== undefined && hit?.kind === 'code')
        return true
      },
      onBoundary: !part
        ? (direction) => {
            // Arrow past the first or last line: carry on into the neighboring block.
            const box = file.editing?.el
            const target = box ? neighborOf(box, direction) : null
            if (target) {
              endEdit()
              startEdit(target, direction === 'down' ? 'start' : 'end')
            }
          }
        : hit?.kind === 'code'
          ? leaveCodeLine
          : undefined
    })
    const stop = new AbortController()
    file.editing = {
      el: box, host, editor, from: from + prefix.length, to: to + prefix.length,
      editFrom: pre.length, originalLength: raw.length, originalHtml, trackedHtml, hadNote, restore: mounted?.restore, stop,
      isNew: !existing, prefix, suffix, template: '', pre, post, words: countBlockWords(pre, post)
    }
    host.addEventListener('focusout', (event) => {
      const moved = event.relatedTarget as Node | null
      // Leaving the window is not leaving the block; stay in it until focus really moves.
      if (file.editing?.host === host && !(moved && host.contains(moved)) && (moved !== null || document.hasFocus())) {
        o.whenReleased(() => {
          if (file.editing?.host === host) endEdit()
        })
      }
    }, { signal: stop.signal })
    const line = existing && !part && typeof location !== 'string' ? linelessAt(raw) : undefined
    if (line !== undefined) initial = { text: raw.slice(0, line) + '\n' + raw.slice(line), cursor: line } // a line to type in
    if (initial && initial.text !== '') {
      file.editing.template = initial.text
      const pos = initial.cursor ?? initial.text.length
      editor.replace({ from: 0, to: raw.length, insert: initial.text, selFrom: pos, selTo: pos })
    } else {
      editor.setCursor(cursor)
    }
    editor.focus()
    if (typeof location !== 'string' && location.top !== undefined) {
      // Opened by a click: the line clicked stays under the pointer, or at least the block stays put.
      const line = location.line === undefined ? null : editor.lineMiddle()
      scroll.scrollTop += line === null ? box.getBoundingClientRect().top - location.top : line - location.line!
    }
  }

  /** Arrow past a code line being edited: the line above or below in the same code block, at the
   *  same column; past the first or last line, the neighboring block, as when editing a whole block. */
  const leaveCodeLine = (direction: 'up' | 'down', column: number): void => {
    const e = file.editing
    if (!e) {
      return
    }
    const lineFrom = e.editFrom
    const lineTo = lineFrom + e.editor.getText().length
    const blockFrom = e.from
    endEdit()
    const home = blockAt(blockFrom)
    if (!home) {
      return
    }
    const { from: homeFrom, to: homeTo } = spanOf(home)
    const homeText = file.text.slice(homeFrom, homeTo)
    const codeLine = (at: number): ClickLocation | null => {
      const hit: PartHit = { kind: 'code', from: at, cursor: column }
      return partAtSource(home, homeText, { ...hit, from: at - homeFrom }) ? { at, part: hit } : null
    }
    const at = direction === 'down' ? (file.text[lineTo] === '\n' ? lineTo + 1 : -1) : lineFrom > 0 ? file.text.lastIndexOf('\n', lineFrom - 2) + 1 : -1
    const next = at >= 0 && blockAt(at) === home ? codeLine(at) : null
    if (next) {
      startEdit(home, next)
      return
    }
    const target = neighborOf(home, direction)
    if (target) {
      startEdit(target, direction === 'down' ? 'start' : 'end')
      return
    }
    const same = codeLine(lineFrom) // nowhere to go: stay on this line
    if (same) {
      startEdit(home, same)
    }
  }

  return {
    startEdit,
    endEdit,
    loadEditor,
    /** Forgets a block that was to open once the editor is loaded. */
    cancelStart: (): void => { pendingStartId++ }
  }
}
