// Typing, erasing, cutting and pasting on the page with nothing open (typing.ts has the keys), and joining the open
// block to the one beside it. Everything typed goes in an open block or table cell: this finds the one to open.
import { gapsAt } from './addBlock'
import type { StartEdit } from './blockEditing'
import { setSpan, shownBeside, spanOf } from './blocks'
import { isInline, selectDrawn } from './drawnText'
import { BLOCK_START, cutText, formatRange, hasFormat, isWebAddress, markLength, onlyText } from './format'
import type { formatTarget } from './formatTarget'
import { jump } from './inView'
import { withPlainBreaks } from './openFile'
import { codeIn, partWith, textEnd } from './partialEdit'
import { placeIn, selectedText, type Change } from './selectedText'
import type { mountTableEditing } from './tableEdit'
import { mountTyping } from './typing'
import type { View } from './view'

/** Whether pasted text is blocks of its own, not words for the text that is there. */
const isBlocks = (text: string): boolean => /\S[^\S\n]*\n\s*\S/.test(text) || BLOCK_START.test(text)

export function mountWriting(view: View, o: {
  tables: ReturnType<typeof mountTableEditing>
  startEdit: StartEdit
  endEdit: () => void
  /** The selected text, for the format bar and links. */
  toFormat: () => ReturnType<typeof formatTarget>
}) {
  const { scroll, docEl, canEdit, file, draw, cancelRedraw, blockAt, scrollTo, addMarkdown } = view
  const { changedInPlace, say } = view.page
  const { tables, startEdit, endEdit, toFormat } = o

  const markdownOf = (blk: HTMLElement): string => file.text.slice(spanOf(blk).from, spanOf(blk).to)
  /** Where `blk` was left, if it was the last one and the file is still the same. */
  const leftIn = (blk: HTMLElement) => {
    const { from, to } = spanOf(blk)
    return file.left?.text === file.text && file.left.near >= from && file.left.near <= to ? file.left : null
  }
  /** Opens `blk` where it was left, else at the end of its text, or its `start`: the cell, line of code or item there. */
  const openToType = (blk: HTMLElement, start = false): void => {
    const { from, to } = spanOf(blk)
    const here = leftIn(blk)
    const cells = blk.querySelectorAll<HTMLElement>('td, th')
    const cell = cells[here?.cell ?? -1] ?? cells[start ? 0 : cells.length - 1]
    if (cell && tables.start(cell)) {
      changedInPlace(blk)
      return
    }
    const raw = markdownOf(blk)
    let at = here && here.cell === undefined ? here.at - from : start ? codeIn(blk, raw)?.from ?? markLength(raw) : textEnd(raw)
    if (at > raw.length) {
      if (/^ +$/.test(file.text.slice(to, from + at))) setSpan(blk, from, from + at) // the spaces typed last
      else at = raw.length
    }
    const part = partWith(blk, raw, at)
    startEdit(blk, { at: from + at, part: part && { ...part, from: from + part.from } })
  }
  /** Takes the selected text out of the file as one undo step, and opens what is there now. */
  const takeOut = (what: Change): void => {
    cancelRedraw()
    let head = file.text.slice(0, what.from)
    let tail = file.text.slice(what.to)
    if (!what.blocks) {
      head += what.text.slice(0, what.at)
      tail = what.text.slice(what.at) + tail
    } else {
      head = head.trimEnd()
      tail = tail.replace(/^(?:[ \t]*\n)+/, '')
      if (tail.trim() === '') tail = head !== '' && file.text.endsWith('\n') ? '\n' : ''
      else if (head !== '') tail = '\n\n' + tail
    }
    file.change(head + tail)
    draw()
    if (what.blocks) startEdit(docEl.querySelector<HTMLElement>('.blk-empty'), 'end', head.length) // a new one, in their place
    else {
      const near = head.length - / *$/.exec(head)![0].length
      file.left = { text: file.text, at: head.length, near }
      const blk = blockAt(near, true)
      if (blk) openToType(blk)
      else startEdit(null, 'end', near) // nothing is left of the block
    }
    const box = file.editing?.el
    if (box) jump(box, () => {
      const line = file.editing?.editor.lineMiddle() ?? null
      const view = scroll.getBoundingClientRect()
      if (line !== null && (line < view.top || line > view.bottom)) scroll.scrollTop += line - (view.top + view.bottom) / 2
    })
  }
  /** Backspace at the start of what is open, or Delete at its end: joins it to the line or the block there. Where
   *  the two cannot be one, the cursor goes there. */
  const joinTo = (direction: 'up' | 'down', inCode: boolean): void => {
    if (!file.editing) return
    const { from: blockFrom, to: blockTo, editFrom: start, editor, originalLength, isNew, prefix } = file.editing
    const up = direction === 'up'
    const text = editor.getText()
    const end = start + text.length
    if (inCode) {
      const last = file.text.lastIndexOf('\n', blockTo + text.length - originalLength - 1) // before the closing fence
      if (up ? start <= file.text.indexOf('\n', blockFrom) + 1 : end >= last) return
      endEdit()
      takeOut({ from: up ? start - 1 : end, to: up ? start : end + 1, text: '', at: 0 })
      return
    }
    const unused = isNew && file.text === file.before // nothing of it is in the file
    const at = unused ? start - prefix.length : start
    const from = up ? file.text.slice(0, at).trimEnd().length : unused ? at : end
    const to = up ? at : from + /^\s*/.exec(file.text.slice(from))![0].length
    if (up ? from === 0 : to === file.text.length) return
    endEdit()
    const above = blockAt(from, true)
    const below = blockAt(to)
    const rule = up ? above : below
    if (text.trim() !== '' && above && below) {
      if (rule?.firstElementChild?.tagName === 'HR') {
        const { from: ruleFrom, to: ruleTo } = spanOf(rule)
        takeOut({ from: up ? ruleFrom : from, to: up ? to : ruleTo, text: '', at: 0 })
        return
      }
      const raw = file.text.slice(spanOf(above).from, from)
      const canJoin = (blk: HTMLElement): boolean => isInline(blk, markdownOf(blk)) && !blk.classList.contains('fold-hidden')
      if (canJoin(above) && canJoin(below) && textEnd(raw) === raw.length) {
        const textFrom = to + markLength(file.text.slice(to, spanOf(below).to)) // it is no heading or item any more
        // What is left of a numbered list goes on after a blank line only: it cannot start at 2 right under a text.
        const line = above === below ? '' : /^.*\n(?=[ \t]*\d{1,9}[.)][ \t])/.exec(file.text.slice(textFrom))?.[0] ?? ''
        takeOut({ from, to: textFrom + line.length, text: line && `${line}\n`, at: 0 })
        return
      }
    }
    const near = up ? (below ? shownBeside(below, 'up') : above) : (above ? shownBeside(above, 'down') : below)
    if (near) openToType(near, !up)
  }
  const typing: Parameters<typeof mountTyping>[0] = {
    scroll,
    docEl,
    isText: (blk) => blk.matches(':has(> :is(h1, h2, h3, h4, h5, h6, p, ul, ol, blockquote))') &&
      !/^\s*(?:<|\[?!\[)/.test(markdownOf(blk)),
    busy: () => !canEdit || view.isBusy(),
    last: () => file.left?.text === file.text ? blockAt(file.left.near, true) : undefined,
    open: (blk, erase) => {
      if (blk.firstElementChild?.tagName !== 'HR') openToType(blk)
      else if (erase) takeOut({ ...spanOf(blk), blocks: true })
      else startEdit(null, 'end', spanOf(blk).to) // a line holds no text: under it
    },
    takeOut: (erase) => {
      const found = selectedText(docEl, getSelection()!.getRangeAt(0), file.text, erase)
      if (typeof found === 'string') say(found)
      if (!found || typeof found === 'string') return null
      if ('cell' in found) {
        const blk = found.cell.closest('.blk')
        const open = tables.start(found.cell) ? tables.cell() : null
        if (!open) return null
        changedInPlace(blk)
        const raw = open.textContent ?? ''
        const place = placeIn(raw, found.before, found.drawn)
        if (!place) return null
        const { text, at } = cutText(raw, place.from, place.to, erase)
        selectDrawn(open, 0, raw.length)
        document.execCommand(text === '' ? 'delete' : 'insertText', false, text) // typed, so the browser's undo knows it
        selectDrawn(open, at, at)
        return onlyText(raw, place.from, place.to)
      }
      takeOut(found.change)
      return found.taken
    },
    paste: (pasted, blk) => {
      let text = withPlainBreaks(pasted)
      if (!blk) {
        // A web address over some words makes a link of them, as it does in an open block.
        const target = isWebAddress(text.trim()) ? toFormat() : null
        const link = target && formatRange(target.text, target.from, target.to, 'link')
        if (target && link?.insert.endsWith(']()')) target.apply(link, 'link')
        else if (typing.takeOut(hasFormat(text)) === null) return // plain text takes the format of what it replaces
      } else {
        const { from, to } = spanOf(blk)
        const raw = markdownOf(blk)
        const here = leftIn(blk)
        const isInside = here !== null && (here.cell !== undefined || codeIn(blk, raw) !== undefined || here.at < from + textEnd(raw))
        if (raw !== '' && isBlocks(text) && !isInside) {
          text = text.replace(/^(?:[ \t]*\n)+|\s+$/g, '')
          const end = file.text.slice(0, to).trimEnd().length + gapsAt(file.text, to).prefix.length + text.length
          addMarkdown(to, text)
          file.left = { text: file.text, at: end, near: end }
          const last = blockAt(end, true)
          last?.focus({ preventScroll: true })
          scrollTo(last)
          return
        }
        typing.open(blk, false)
      }
      if (tables.cell()) document.execCommand('insertText', false, text)
      else file.editing?.editor.insert(text)
    },
    nowhere: () => say('Click where the text should go, then paste')
  }
  mountTyping(typing)

  return { joinTo }
}
