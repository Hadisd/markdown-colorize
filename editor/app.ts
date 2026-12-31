// The Colorized view of one open file: puts its parts together. The file's text and what is open in it are in
// openFile.ts, the drawn page in view.ts and page.ts, and each way to change the file has a file of its own.
import type { BlockRender } from './vendor/render.js'
import { mountBlockAdding } from './addBlock'
import { mountImageAdding } from './addImages'
import { mountAppearance } from './appearance'
import { mountBlockEditing, NOTE_MARK } from './blockEditing'
import { mountBlockKeys } from './blockKeys'
import { shownBeside, spanOf } from './blocks'
import { isBracketBlock } from './bracketMath'
import { mountClicks } from './clicks'
import { el } from './dom'
import { mountFind } from './find'
import { mountFocusMode } from './focusMode'
import { mountFolding } from './fold'
import { mountFoldAll } from './foldAll'
import { formatTarget } from './formatTarget'
import { FRONT_MATTER } from './frontMatter'
import { patchBetween } from './history'
import { mountHistoryButtons } from './historyButtons'
import { createImageLoader, showImages } from './images'
import { mountInView, resize } from './inView'
import { mountLinks } from './links'
import { askLocation, readLocation } from './locate'
import { mountBlockMoving, moveRange, standsAlone } from './moveBlock'
import { mountItemMoving } from './moveItem'
import { createOpenFile } from './openFile'
import { mountOutlineTree } from './outlineTree'
import { mountOutsideEdits } from './outsideEdit'
import { mountPage } from './page'
import { readOrcaFont, readPrefs } from './prefs'
import { trackPress } from './press'
import { trackHeading } from './readingHeading'
import { documentIdentity, trackReadingPosition } from './readingPosition'
import { mountSelectionBar } from './selectionBar'
import { createSender } from './sender'
import { mountShell } from './shell'
import { CSS } from './styles'
import { start } from './sync'
import { mountTableEditing } from './tableEdit'
import { mountTaskBoxes } from './tasks'
import { createView } from './view'
import { mountWriting } from './writing'

/**
 * Shows the open file as colored Markdown. Click a block (a paragraph, heading, list, code block...)
 * and that block turns into an editor for its own Markdown; click away and it is drawn again.
 */
export async function mountViewer({ mdx }: { mdx: boolean }): Promise<void> {
  document.head.append(el('style', {}, CSS))
  // Asked together: nothing can be drawn before all three are here.
  const [prefs, orcaFont, doc] = await Promise.all([readPrefs(), readOrcaFont(), start()])
  const shell = mountShell()
  const { bar, main, scroll, docEl, outline, themeBtn } = shell
  // Folds and collapsed outline entries are kept per document, under the same identity as the
  // reading position, once the file is found (`located` below).
  let identify: (id: Promise<string>) => void = () => {}
  const identity = new Promise<string>((resolve) => (identify = resolve))
  const keptAs = (kind: string) => identity.then((id) => ({ store: orca.storage, key: `${kind}:v1:${id}` }))
  mountInView({ scroll, docEl })
  const focusMode = mountFocusMode({ main, scroll, docEl })
  const tree = mountOutlineTree(outline, { storage: keptAs('outline') })
  const folds = mountFolding({
    docEl,
    storage: keptAs('folds'),
    onChange: (state) => {
      foldAll.update(state)
      heading.changed()
      focusMode.update()
    }
  })
  const foldAll = mountFoldAll({ button: shell.foldAllBtn, setAll: (fold) => resize(docEl, () => folds.setAll(fold)) })
  /** The reader is taken to `node`: opens the folded section it is in. */
  const reveal = (node: Node): void => {
    folds.reveal(node)
    focusMode.goTo(node)
  }
  const find = mountFind({ bar, before: themeBtn, scroll, docEl, reveal })
  const askWorker = createSender((name, input) =>
    orca.plugin ? orca.plugin.request(name, input as never) : Promise.reject(new Error('the plugin worker is not available')))
  // Images come from the plugin's worker; the document's text lets it find which file this is.
  const images = createImageLoader({ request: askWorker, text: () => doc.value })
  const { holdStill, whenReleased, release } = trackPress({ main, scroll, docEl })
  const heading = trackHeading({ scroll, docEl, outline, mark: tree.mark, reveal, beforeJump: release })
  let toc: BlockRender['toc'] | null = null
  const showOutline = (): void => {
    if (!toc || outline.hidden) return // a long one takes time to make: only once it is looked at
    tree.show(toc)
    heading.update()
  }
  mountAppearance({
    prefs,
    orcaFont,
    shell,
    focusMode,
    outlineShown: showOutline,
    remoteImagesChanged: () => {
      images.resetRemote()
      showImages(docEl, images, true)
    }
  })
  const page = mountPage({
    mdx,
    scroll,
    docEl,
    info: shell.info,
    images,
    showOutline: (headings) => {
      toc = headings
      showOutline()
    },
    refreshFolds: folds.refresh,
    refreshFind: find.refresh
  })
  const { changedInPlace, say } = page
  const { follow } = mountLinks({ request: askWorker, goTo: heading.goTo, say, located: () => located })

  // Which file this is, asked once: the reading position and the folds are kept under it.
  const firstText = doc.value
  const located = askLocation(askWorker, firstText).catch(() => readLocation(null))
  identify(located.then(({ files, root }) => documentIdentity(firstText, files, root)))
  const file = createOpenFile(doc, () => buttons.update(file.history))
  if (/\$|\\[([]|(?:`{3}|~{3})\s*(?:math|katex)\b/i.test(file.text)) page.preloadMathCss()
  const canEdit = !doc.readOnly
  docEl.classList.toggle('editable', canEdit)

  const buttons = mountHistoryButtons({ bar, before: themeBtn, hidden: !canEdit, step: (kind) => stepHistory(kind) })
  const view = createView({ scroll, docEl, canEdit, file, page, folds, inTable: () => tables.busy() })
  const { draw, cancelRedraw, scheduleRedraw, blockAt, scrollTo, isBusy, notifyIdle, waitUntilIdle, addMarkdown } = view
  const { startEdit, endEdit, loadEditor, cancelStart } = mountBlockEditing(view, {
    whenReleased,
    finishTable: () => tables.finish(),
    follow,
    movable: () => movable(),
    move: (blk, direction) => moving.step(blk, direction),
    moveItem: (direction) => moving.stepItem(direction),
    joinTo: (direction, inCode) => joinTo(direction, inCode),
    stepHistory: (kind) => stepHistory(kind)
  })

  // ---- tables: a click on a cell edits that cell in place (see tableEdit.ts)
  const tables = mountTableEditing({
    docEl,
    canEdit: () => canEdit && !file.editing,
    whenReleased,
    text: () => file.text,
    write: (next, pre, piece, post) => {
      file.text = next
      if (pre !== undefined && piece !== undefined && post !== undefined) file.saveBlock(pre, piece, post)
      else file.save()
    },
    record: (before, after) => {
      file.record(before, after)
      if (before !== after) {
        const patch = patchBetween(before, after)
        if (patch.removed.includes('[^') || patch.inserted.includes('[^')) {
          file.stale = true
        }
      }
    },
    render: (markdown) => {
      if (NOTE_MARK.test(markdown)) {
        file.stale = true
      }
      return page.renderPart(markdown).map((b) => b.html).join('')
    },
    rendered: (finished = true) => {
      if (finished) {
        if (page.catchUp(file.text)) {
          file.stale = true
        }
        scheduleRedraw() // waits while a cell is being typed in; runs once the table is left
        page.partsDrawn()
        notifyIdle()
      } else {
        page.partsDrawn(true)
      }
    },
    editMarkdown: (blk) => startEdit(blk, 'start'),
    left: (blk, cell) => {
      const { from } = spanOf(blk)
      file.left = { text: file.text, at: from, near: from, cell }
    },
    undoPage: () => stepHistory('undo')
  })

  const clicks = mountClicks(view, { tables, startEdit, release })
  mountTaskBoxes(view, {
    placeOf: tables.sourceRange,
    closeOpen: (box) => holdStill([box], closeOpen),
    editMarkdown: (blk) => startEdit(blk, 'start')
  })

  // ---- moving a block by the grip on its left (see moveBlock.ts). One move is one undo step.
  const hasFrontMatter = (): boolean => FRONT_MATTER.test(file.text)
  /** The block that was clicked or has the focus, if it can be moved. */
  const movable = (): HTMLElement | null => {
    if (!canEdit) return null
    const blk = file.editing?.el ?? tables.cell()?.closest<HTMLElement>('.blk') ??
      (document.activeElement?.matches('#doc .blk') ? document.activeElement as HTMLElement : null)
    return blk && !blk.classList.contains('blk-empty') && !(spanOf(blk).from === 0 && hasFrontMatter()) ? blk : null
  }
  /** Closes whatever is being edited. */
  const closeOpen = (): void => {
    tables.finish()
    endEdit()
  }
  /** Where `blk` is in the file now, with what is typed in it so far. */
  const rangeOf = (blk: HTMLElement): { from: number; to: number } =>
    file.editing?.el === blk
      ? { from: file.editing.from, to: file.editing.to + file.grown() }
      : tables.sourceRange(blk)
  const REFUSED = 'Not moved: the Markdown would read differently there'
  // ---- the same for an item of the list being edited (see moveItem.ts)
  const items = mountItemMoving(view, { startEdit, closeOpen, refused: () => say(REFUSED) })
  // ---- adding one with the + beside the grip (see addBlock.ts)
  const adding = mountBlockAdding({
    active: movable,
    addItem: items.add,
    begin: (blk, above) => {
      // A new block still empty is not in the file: the place it was opened for.
      const unused = file.editing?.el === blk && file.editing.isNew && file.text === file.before ? file.editing.pre.length - file.editing.prefix.length : null
      const { from, to } = rangeOf(blk)
      closeOpen()
      return file.text.slice(0, unused ?? (above ? from : to)).trimEnd().length
    },
    add: (at, kind) => {
      if (!kind.table) {
        startEdit(null, 'end', at, kind.text === '' ? undefined : { text: kind.text, cursor: kind.cursor })
        return
      }
      const blk = addMarkdown(at, kind.text)
      const cell = blk?.querySelector<HTMLElement>('th')
      if (cell && tables.start(cell)) changedInPlace(blk)
      scrollTo(blk)
    },
    cancelled: (at) => blockAt(Math.max(0, at - 1), true)?.focus()
  })
  const moving = mountBlockMoving({
    scroll,
    docEl,
    active: movable,
    items,
    add: adding.button,
    topIsFixed: hasFrontMatter,
    refused: () => say(REFUSED),
    begin: (blk) => {
      const range = rangeOf(blk)
      closeOpen()
      cancelRedraw() // a redraw now would take the block out of your hand
      if (file.stale) draw()
      return range
    },
    drop: (range, at, apart) => {
      const moved = moveRange(file.text, range.from, range.to, Math.min(at, file.text.length))
      if (!moved) return null
      let rendered: BlockRender
      try {
        rendered = page.renderPage(moved.text)
      } catch {
        return null
      }
      if (!standsAlone(moved.text, rendered.blocks, moved, apart)) {
        if (!apart) say(REFUSED)
        return null
      }
      file.change(moved.text)
      draw(rendered)
      const blk = blockAt(moved.from)
      folds.reveal(blk) // dropped at the end of a folded section
      blk?.focus({ preventScroll: true })
      return blk ?? null
    }
  })

  // ---- pasting and dropping images (see addImages.ts)
  /** Puts images in a block of their own above `next` (at the end without one), as one undo step.
   *  Another block may be open by now: it is not closed under your hands, the images wait for it. */
  const addImagesAbove = async (next: HTMLElement | null, images: string[]): Promise<void> => {
    let was = file.text.length
    const place = (): void => {
      if (next?.isConnected) {
        was = tables.sourceRange(next).from + file.shiftOf(next)
      }
    }
    place()
    if (isBusy()) say('Image saved: it goes in when you leave this block')
    while (isBusy()) {
      await waitUntilIdle()
      place()
    }
    cancelRedraw()
    if (file.stale) draw()
    const at = file.text.slice(0, next?.isConnected ? spanOf(next).from : Math.min(was, file.text.length)).trimEnd().length
    const blk = addMarkdown(at, images.join('\n\n'))
    blk?.focus({ preventScroll: true })
    scrollTo(blk)
  }
  /** Code, a formula or front matter: an image's Markdown would be text there. */
  const isLiteral = (e: NonNullable<typeof file.editing>): boolean =>
    e.from === 0 && hasFrontMatter() || /^ {0,3}(?:`{3}|~{3}|\$\$)/.test(file.text.slice(e.from, e.from + 10)) || isBracketBlock(file.text.slice(e.from, e.to))
  mountImageAdding({
    scroll,
    docEl,
    canEdit,
    request: askWorker,
    say,
    topIsFixed: hasFrontMatter,
    closeOpen,
    addAbove: addImagesAbove,
    saved: images.remember,
    locate: async () => {
      // The text now: a file that was empty when it was opened looked like any other empty one.
      const now = await askLocation(askWorker, doc.value).catch(() => readLocation(null))
      const where = now.files.length > 0 ? now : await located
      images.foundAt(where)
      return where
    },
    pasteInto: () => {
      const cell = tables.cell()
      const open = file.editing
      const blk = movable() ?? open?.el ?? docEl.querySelector<HTMLElement>('.blk:focus')
      if (!blk && docEl.querySelector('.blk:not(.blk-empty)')) return null
      const next = blk && shownBeside(blk, 'down')
      if (open && isLiteral(open)) closeOpen() // the image goes under it
      return (added) => {
        // Where it was pasted, unless that was closed while the image was being saved.
        if (cell?.isConnected && cell === document.activeElement) document.execCommand('insertText', false, added.join(' '))
        else if (open && file.editing === open) open.editor.insert(added.join(' '))
        else return addImagesAbove(next, added)
      }
    }
  })

  // ---- the format bar above selected text (see selectionBar.ts)
  const toFormat = () => canEdit ? formatTarget({
    editing: file.editing,
    cell: tables.cell(),
    text: file.text,
    replaceIn: (blk, edit) => {
      startEdit(blk, 'start')
      file.editing?.editor.replace(edit)
    },
    write: (next, at) => {
      file.change(next)
      draw()
      return blockAt(at)
    }
  }) : null
  mountSelectionBar({ scroll, target: toFormat })
  const { joinTo } = mountWriting(view, { tables, startEdit, endEdit, toFormat })

  // ---- undo and redo for the whole page (a block's own editor keeps history only while it is open)
  const stepHistory = (kind: 'undo' | 'redo'): void => {
    if (file.editing) {
      return
    }
    tables.finish()
    const result = kind === 'undo' ? file.history.undo(file.text) : file.history.redo(file.text)
    buttons.update(file.history)
    if (!result) {
      return
    }
    cancelRedraw()
    file.text = result.text
    file.left = { text: file.text, at: result.at, near: result.at }
    file.save()
    draw()
    const touched = blockAt(result.at, true)
    folds.reveal(touched)
    scrollTo(touched)
  }
  document.addEventListener('keydown', (event) => {
    if (!canEdit || !(event.ctrlKey || event.metaKey) || event.altKey) {
      return
    }
    const target = event.target as HTMLElement
    if (file.editing || target.closest('input, textarea, .cm-editor, [contenteditable]')) {
      return // those have their own undo
    }
    const key = event.key.toLowerCase()
    if (key === 'z' || key === 'y') {
      event.preventDefault()
      stepHistory(key === 'y' || event.shiftKey ? 'redo' : 'undo')
    }
  })

  mountBlockKeys({
    docEl,
    canEdit,
    canMove: (blk) => movable() === blk,
    edit: (blk) => startEdit(blk, 'start'),
    move: moving.step,
    add: adding.open
  })

  draw()
  if (canEdit) requestAnimationFrame(() => setTimeout(() => loadEditor().catch(() => {}))) // a click tries again
  trackReadingPosition({
    scroll,
    content: docEl,
    text: () => doc.value,
    store: orca.storage,
    locate: () => located
  })
  mountOutsideEdits(view, {
    doc,
    tables,
    holdStill,
    forget: () => {
      cancelStart()
      clicks.cancel()
      moving.cancel()
      adding.close()
    }
  })
}
