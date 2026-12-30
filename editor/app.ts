// The Colorized view of one open file: its text, what is being edited in it, and every way to change it.
// How the page is drawn is in page.ts; the parts around it have files of their own.
import { countBlockWords, highlightCode, type Block, type BlockRender } from './vendor/render.js'
import type { LiveEditor } from './vendor/live.js'
import { gapsAt, mountBlockAdding } from './addBlock'
import { mountImageAdding } from './addImages'
import { mountAppearance } from './appearance'
import { mountBlockKeys } from './blockKeys'
import { fitsReplacement } from './blockRanges'
import { blockAt as findBlockAt, blockNear, blocksInView, blocksOf, insertBlock, neighborOf, previousBlock, setSpan, shiftBlocksAfter, shownBeside, spanOf, tidyParts } from './blocks'
import { el } from './dom'
import { mountFind } from './find'
import { mountFolding } from './fold'
import { mountFoldAll } from './foldAll'
import { isInline, selectDrawn } from './drawnText'
import { BLOCK_START, cutText, formatRange, hasFormat, markLength, onlyText } from './format'
import { formatTarget } from './formatTarget'
import { FRONT_MATTER } from './frontMatter'
import { mountHistoryButtons } from './historyButtons'
import { PageHistory, patchBetween } from './history'
import { createImageLoader, showImages } from './images'
import { jump, mountInView, resize } from './inView'
import { mountLinks } from './links'
import { askLocation, readLocation } from './locate'
import { mountBlockMoving, moveRange, standsAlone } from './moveBlock'
import { mountOutlineTree } from './outlineTree'
import { aroundOpenText, moveOpenText } from './outsideEdit'
import { mountPage } from './page'
import { caretAtPoint, codeIn, linelessAt, partAtPoint, partAtSource, partWith, sourceOffsetAt, textEnd, type PartHit } from './partialEdit'
import { readOrcaFont, readPrefs } from './prefs'
import { trackPress } from './press'
import { trackHeading } from './readingHeading'
import { documentIdentity, trackReadingPosition } from './readingPosition'
import { placeIn, selectedText, type Change } from './selectedText'
import { mountSelectionBar } from './selectionBar'
import { createSender } from './sender'
import { mountShell } from './shell'
import { CSS } from './styles'
import { changesBetween, lineEnding, start, type Edit } from './sync'
import { mountTableEditing } from './tableEdit'
import { taskMarks, toggleTask } from './tasks'
import { mountTyping } from './typing'

/** A footnote mark, [^1]: its number depends on the whole page. */
const NOTE_MARK = /\[\^[^\]\s]+\]/
/** A redraw of the whole page waits until typing has stopped for this long. */
const REDRAW_MS = 400
/** A press that moves further than this many pixels is a drag, not a click. */
const CLICK_SLOP = 4

/**
 * Shows the open file as colored Markdown. Click a block (a paragraph, heading, list, code block...)
 * and that block turns into an editor for its own Markdown; click away and it is drawn again.
 */
export async function mountViewer({ mdx }: { mdx: boolean }): Promise<void> {
  document.head.append(el('style', {}, CSS))
  // Asked together: nothing can be drawn before all three are here.
  const [prefs, orcaFont, doc] = await Promise.all([readPrefs(), readOrcaFont(), start()])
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
        createLive(el('div'), { doc: '', highlight: highlightCode, onChange: () => {}, onOpenLink: () => {} }).destroy()
      })
      .catch((error) => {
        loadingEditor = null
        throw error
      }))
  }
  const shell = mountShell()
  const { bar, main, scroll, docEl, outline, themeBtn } = shell
  // Folds and collapsed outline entries are kept per document, under the same identity as the
  // reading position, once the file is found (`located` below).
  let identify: (id: Promise<string>) => void = () => {}
  const identity = new Promise<string>((resolve) => (identify = resolve))
  const keptAs = (kind: string) => identity.then((id) => ({ store: orca.storage, key: `${kind}:v1:${id}` }))
  mountInView({ scroll, docEl })
  const tree = mountOutlineTree(outline, { storage: keptAs('outline') })
  const folds = mountFolding({
    docEl,
    storage: keptAs('folds'),
    onChange: (state) => {
      foldAll.update(state)
      heading.changed()
    }
  })
  const foldAll = mountFoldAll({ button: shell.foldAllBtn, setAll: (fold) => resize(docEl, () => folds.setAll(fold)) })
  const find = mountFind({ bar, before: themeBtn, scroll, docEl, reveal: folds.reveal })
  const askWorker = createSender((name, input) =>
    orca.plugin ? orca.plugin.request(name, input as never) : Promise.reject(new Error('the plugin worker is not available')))
  // Images come from the plugin's worker; the document's text lets it find which file this is.
  const images = createImageLoader({ request: askWorker, text: () => doc.value })
  const { holdStill, whenReleased, release } = trackPress({ main, scroll, docEl })
  const heading = trackHeading({ scroll, docEl, outline, mark: tree.mark, reveal: folds.reveal, beforeJump: release })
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
  let eol = lineEnding(doc.value, '\n') // line endings are kept as the file has them
  const norm = (t: string): string => (t.includes('\r') ? t.replace(/\r\n?/g, '\n') : t)
  let current = norm(doc.value)
  if (current.includes('$') || /`{3,}\s*(?:math|katex)\b/i.test(current)) page.preloadMathCss()
  const canEdit = !doc.readOnly
  docEl.classList.toggle('editable', canEdit)

  type Editing = {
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
  let editing: Editing | null = null
  /** Where the cursor was when something was left, in the file as it was then: typing goes on there. `near` is
   *  the end of the text before it, as a block does not hold the spaces after it. */
  let left: { text: string; at: number; near: number; cell?: number } | null = null
  const history = new PageHistory()
  let sessionBefore = current
  const buttons = mountHistoryButtons({ bar, before: themeBtn, hidden: !canEdit, step: (kind) => stepHistory(kind) })
  // An edit changed something other blocks show (a heading id, a footnote number, a definition).
  let pageStale = false
  const draw = (rendered?: BlockRender, held?: { at: number; el: HTMLElement }): void => {
    pageStale = false
    page.draw(current, rendered, held)
  }
  let redrawTimer: ReturnType<typeof setTimeout> | undefined
  /** Redraws the whole page once nothing is being edited, when an edit left it stale. Called again
   *  whenever a block or a table is left, so a redraw put off by editing still happens. */
  const scheduleRedraw = (): void => {
    clearTimeout(redrawTimer)
    if (!pageStale) {
      return
    }
    redrawTimer = setTimeout(() => {
      // A table cell being typed in would be wiped out; leaving it calls this again.
      if (!editing && !tables.busy()) {
        draw()
      }
    }, REDRAW_MS)
  }

  /** `text` with the file's line endings. */
  const written = (text: string): string => (eol === '\n' ? text : text.replace(/\n/g, eol))
  const save = (): void => {
    doc.change(written(current))
  }
  /** Saves `current`, which is `pre`, `text` and `post`. The long parts around the block being edited are
   *  the same for every letter typed: they are put in the file's line endings once. */
  let around = { pre: '', post: '', eol: '', before: '', after: '' }
  const saveBlock = (pre: string, text: string, post: string): void => {
    if (around.pre !== pre || around.post !== post || around.eol !== eol) around = { pre, post, eol, before: written(pre), after: written(post) }
    doc.change(around.before + written(text) + around.after)
  }
  /** Changes the file to `next` as one undo step. */
  const change = (next: string): void => {
    history.record(current, next)
    buttons.update(history)
    current = next
    save()
  }

  const escapeText = (t: string): string => t.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))

  const blockAt = (at: number, includeEnd = false): HTMLElement | undefined => findBlockAt(docEl, at, includeEnd)
  const scrollTo = (blk: HTMLElement | undefined): void => { if (blk) jump(blk, () => blk.scrollIntoView({ block: 'nearest' })) }

  const idleWaiters: (() => void)[] = []
  const notifyIdle = (): void => {
    if (!editing && !tables.busy() && idleWaiters.length > 0) {
      for (const wake of idleWaiters.splice(0)) wake()
    }
  }
  const waitUntilIdle = (): Promise<void> =>
    !editing && !tables.busy() ? Promise.resolve() : new Promise((resolve) => idleWaiters.push(resolve))

  /** Closes the block being edited, draws it again and records the session as one undo step. */
  const endEdit = (focusResult = false): void => {
    if (!editing) {
      return
    }
    const { el: box, editor, from, to, editFrom, originalLength, originalHtml, trackedHtml, hadNote, restore, stop } = editing
    const wasFolded = folds.isFolded(box) // a folded heading stays folded when its text changes
    const delta = editor.getText().length - originalLength
    const changed = sessionBefore !== current // else only looked at: nothing else on the page moved
    const text = editing.isNew && !changed ? '' : current.slice(from, to + delta)
    const above = previousBlock(box)
    const before = editor.getText().slice(0, editor.cursor())
    const near = editFrom + before.trimEnd().length
    if (text !== '') left = { text: current, at: editFrom + before.length, near }
    editing = null
    stop.abort() // the block's focusout listener
    editor.destroy()
    history.record(sessionBefore, current) // one undo step per editing session
    buttons.update(history)
    // Blocks after this one moved by however much the file grew or shrank.
    shiftBlocksAfter(box, current.length - sessionBefore.length)
    // The whole file first: the outline, the word count, and the link definitions this block may use.
    // A definition added, changed or removed is used by other blocks too, so the page is redrawn.
    const meta = changed ? page.refreshMeta(current) : null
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
        if (text.trim() !== '') pieces = page.renderPart(text)
      } catch {
        pieces = []
      }
      // A fence or list can now swallow a neighboring block. The old DOM must be replaced
      // before another click uses its bounds.
      if (changed && (!meta || !fitsReplacement(meta.blocks, from, to + delta, pieces))) {
        clearTimeout(redrawTimer)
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
    pageStale ||= wholePage
    scheduleRedraw()
    notifyIdle()
  }

  /** For a click, where on screen the block's top was and, when known, the middle of the clicked line. */
  type ClickLocation = { at: number; part?: PartHit; top?: number; line?: number }
  type NewTemplate = { text: string; cursor?: number }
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
    tables.finish()
    endEdit()
    if (blk && !blk.isConnected) {
      const at = typeof location === 'string' ? spanOf(blk)[location === 'start' ? 'from' : 'to'] : location.at
      const includeEnd = typeof location === 'string' ? location === 'end' : !location.part
      blk = blockAt(at, includeEnd) ?? null
      if (!blk) return
    }
    clearTimeout(redrawTimer)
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
      from = to = newAt ?? current.length
      ;({ prefix, suffix } = gapsAt(current, from))
      box = document.createElement('div')
      box.className = 'blk'
      box.tabIndex = -1
      setSpan(box, from + prefix.length, to + prefix.length)
      insertBlock(docEl, box, newAt === undefined ? null : blocksOf(docEl).find((b) => spanOf(b).from >= from) ?? null)
      folds.refresh()
      folds.reveal(box) // under a folded heading
    }
    if (!(from >= 0 && to >= from && to <= current.length)) {
      return
    }
    const blockText = current.slice(from, to)
    const hit = typeof location === 'string' ? undefined : location.part
    const part = blk && hit ? partAtSource(blk, blockText, { ...hit, from: hit.from - from }) : undefined
    const raw = part ? blockText.slice(part.from, part.to) : blockText
    sessionBefore = current
    const cursor = part?.cursor ?? (location === 'start' ? 0 : location === 'end' || hit ? raw.length : location.at - from)
    const pre = current.slice(0, from + (part?.from ?? 0)) + prefix
    const post = suffix + current.slice(part ? from + part.to : to)
    const trackedHtml = existing ? page.htmlOf(box) : undefined
    const originalHtml = existing && !part ? box.innerHTML : ''
    const hadNote = box.querySelector('.fn-ref, .fn-def') !== null
    changedInPlace(box)
    box.classList.add('editing')
    const mounted = part?.mount()
    const host = mounted?.host ?? box
    if (mounted) box.classList.add('editing-part')
    else box.replaceChildren()
    const editor = createLive(host, {
      doc: raw,
      codeLang: part?.codeLang,
      codeIndent: part?.codeIndent,
      highlight: highlightCode,
      onChange: (text) => {
        // A new block left empty adds nothing, not even the blank line that would separate it.
        if (!editing) return
        // The same goes for one that still has only what the + menu put there.
        const { pre, post } = editing
        const unused = editing.isNew && text.trim() === '' || editing.template !== '' && text === editing.template
        current = unused ? sessionBefore : pre + text + post
        if (unused) save()
        else saveBlock(pre, text, post)
        page.showWords(editing.words(text))
      },
      onOpenLink: follow,
      onExit: () => endEdit(true),
      onHistory: (kind) => {
        // Nothing was typed in this block: undo what was done on the page before it was opened.
        if (kind === 'undo' ? !history.canUndo : !history.canRedo) return
        endEdit()
        stepHistory(kind)
      },
      // A list item or a line of code is not the whole block: Esc first, then it can be moved.
      onMove: part ? undefined : (direction, cursor) => {
        if (!editing || movable() !== editing.el) return
        const { from } = editing
        const placed = moving.step(editing.el, direction)
        const blk = placed ?? (editing ? null : blockAt(from))
        if (blk) startEdit(blk, { at: spanOf(blk).from + cursor }) // still editing it, in its new place
      },
      onJoin: (direction) => {
        joinTo(direction, part !== undefined && hit?.kind === 'code')
        return true
      },
      onBoundary: !part
        ? (direction) => {
            // Arrow past the first or last line: carry on into the neighboring block.
            const box = editing?.el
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
    editing = {
      el: box, host, editor, from: from + prefix.length, to: to + prefix.length,
      editFrom: pre.length, originalLength: raw.length, originalHtml, trackedHtml, hadNote, restore: mounted?.restore, stop,
      isNew: !existing, prefix, suffix, template: '', pre, post, words: countBlockWords(pre, post)
    }
    host.addEventListener('focusout', (event) => {
      const moved = event.relatedTarget as Node | null
      // Leaving the window is not leaving the block; stay in it until focus really moves.
      if (editing?.host === host && !(moved && host.contains(moved)) && (moved !== null || document.hasFocus())) {
        whenReleased(() => {
          if (editing?.host === host) endEdit()
        })
      }
    }, { signal: stop.signal })
    const line = existing && !part && typeof location !== 'string' ? linelessAt(raw) : undefined
    if (line !== undefined) initial = { text: raw.slice(0, line) + '\n' + raw.slice(line), cursor: line } // a line to type in
    if (initial && initial.text !== '') {
      editing.template = initial.text
      const pos = initial.cursor ?? initial.text.length
      editor.replace({ from: 0, to: raw.length, insert: initial.text, selFrom: pos, selTo: pos })
    } else {
      editor.setCursor(cursor)
    }
    editor.focus()
    if (typeof location !== 'string' && location.top !== undefined) {
      // Opened by a click: the line clicked stays under the pointer, or at least the block stays put.
      const line = location.line === undefined ? null : editor.cursorLine()
      scroll.scrollTop += line === null ? box.getBoundingClientRect().top - location.top : line - location.line!
    }
  }

  /** Arrow past a code line being edited: the line above or below in the same code block, at the
   *  same column; past the first or last line, the neighboring block, as when editing a whole block. */
  const leaveCodeLine = (direction: 'up' | 'down', column: number): void => {
    const e = editing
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
    const homeText = current.slice(homeFrom, homeTo)
    const codeLine = (at: number): ClickLocation | null => {
      const hit: PartHit = { kind: 'code', from: at, cursor: column }
      return partAtSource(home, homeText, { ...hit, from: at - homeFrom }) ? { at, part: hit } : null
    }
    const at = direction === 'down' ? (current[lineTo] === '\n' ? lineTo + 1 : -1) : lineFrom > 0 ? current.lastIndexOf('\n', lineFrom - 2) + 1 : -1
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

  // Store source positions before focusout can close the editor and move the clicked row.
  const locateClick = (blk: HTMLElement, target: HTMLElement, x: number, y: number, place?: 'start' | 'end'): ClickLocation => {
    const { from, to } = tables.sourceRange(blk)
    const { top } = blk.getBoundingClientRect()
    const snapshot = editing ? sessionBefore : current
    const raw = snapshot.slice(from, to)
    const hit = place === undefined ? partAtPoint(blk, target, raw, x, y) : undefined
    const resize = editing && { from: editing.editFrom, old: editing.originalLength, next: editing.editor.getText().length }
    const order = editing && editing.el !== blk ? editing.el.compareDocumentPosition(blk) : 0
    const rebase = (at: number): number => {
      if (order) return order & Node.DOCUMENT_POSITION_FOLLOWING ? at + current.length - sessionBefore.length : at
      if (!resize || at < resize.from) return at
      if (at >= resize.from + resize.old) return at + resize.next - resize.old
      return resize.from + Math.min(at - resize.from, resize.next)
    }
    if (hit) {
      const at = rebase(from + hit.from)
      return { at, top, part: { ...hit, from: at, cursor: rebase(from + hit.from + hit.cursor) - at } }
    }
    if (place) return { top, at: rebase(from + (place === 'start' ? 0 : raw.length)) }
    const offset = sourceOffsetAt(blk, raw, x, y)
    const line = offset === undefined ? undefined : caretAtPoint(x, y)?.getBoundingClientRect()
    return {
      top,
      at: rebase(from + (offset ?? raw.length)),
      line: line?.height ? line.top + line.height / 2 : undefined
    }
  }

  /** Beside the blocks: the page's margins, and the space between two blocks. */
  const isEmptySpace = (target: HTMLElement): boolean => target === scroll || target === docEl || target.parentElement === docEl
  let pressed: { blk: HTMLElement | null; location?: ClickLocation; x: number; y: number } | null = null
  scroll.addEventListener(
    'mousedown',
    (event) => {
      const target = event.target as HTMLElement
      if (event.button !== 0 || !canEdit || editing?.host.contains(target) ||
          target.closest('a, button, [data-href], .copy, .anchor, summary, input, select, textarea, [contenteditable]')) {
        pressed = null
        return
      }
      const blk = target.closest<HTMLElement>('.blk')
      if (!blk && (editing || tables.busy())) {
        pressed = null // a click on empty space only leaves what is being edited
        return
      }
      const near = !blk && isEmptySpace(target) ? blockNear(docEl, event.clientX, event.clientY) : null
      const block = blk ?? near?.blk ?? null
      pressed = {
        blk: block,
        location: block ? locateClick(block, target, near?.caretX ?? event.clientX, event.clientY, near?.place) : undefined,
        x: event.clientX,
        y: event.clientY
      }
    },
    true
  )
  scroll.addEventListener('mouseup', (event) => {
    const p = pressed
    pressed = null
    if (!p || !canEdit) {
      return
    }
    const target = event.target as HTMLElement
    let cell = target.closest<HTMLElement>('td, th')
    const nth = cell && p.blk ? Array.from(p.blk.querySelectorAll('td, th')).indexOf(cell) : -1
    release()
    if (p.blk && !p.blk.isConnected && p.location) {
      // Closing the other block drew this one again.
      p.blk = blockAt(p.location.at, true) ?? p.blk
      cell = p.blk.querySelectorAll<HTMLElement>('td, th')[nth] ?? null
    }
    if (Math.abs(event.clientX - p.x) > CLICK_SLOP || Math.abs(event.clientY - p.y) > CLICK_SLOP) {
      return // a drag to select text
    }
    if (!window.getSelection()?.isCollapsed) {
      return
    }
    if (!p.blk) {
      // The empty space below the text: start a new block at the end of the file.
      if (isEmptySpace(target)) {
        startEdit(null)
      }
      return
    }
    if (cell && p.blk.contains(cell) && tables.start(cell)) {
      changedInPlace(p.blk)
      return // a table cell is edited in place
    }
    startEdit(p.blk, p.location)
  })
  docEl.addEventListener('contextmenu', (event) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>('td, th')
    if (cell && !editing && tables.menu(cell, event.clientX, event.clientY)) {
      changedInPlace(cell.closest('.blk'))
      event.preventDefault()
    }
  })

  // ---- tables: a click on a cell edits that cell in place (see tableEdit.ts)
  const tables = mountTableEditing({
    docEl,
    canEdit: () => canEdit && !editing,
    whenReleased,
    text: () => current,
    write: (next, pre, piece, post) => {
      current = next
      if (pre !== undefined && piece !== undefined && post !== undefined) saveBlock(pre, piece, post)
      else save()
    },
    record: (before, after) => {
      history.record(before, after)
      buttons.update(history)
      if (before !== after) {
        const patch = patchBetween(before, after)
        if (patch.removed.includes('[^') || patch.inserted.includes('[^')) {
          pageStale = true
        }
      }
    },
    render: (markdown) => {
      if (NOTE_MARK.test(markdown)) {
        pageStale = true
      }
      return page.renderPart(markdown).map((b) => b.html).join('')
    },
    rendered: (finished = true) => {
      if (finished) {
        if (page.catchUp(current)) {
          pageStale = true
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
      left = { text: current, at: from, near: from, cell }
    },
    undoPage: () => stepHistory('undo')
  })

  // ---- task boxes: a click ticks or clears the box in the file, without opening the block's editor
  // (mousedown above counts a button as interactive). One click is one undo step.
  docEl.addEventListener('click', (event) => {
    const box = (event.target as HTMLElement).closest<HTMLButtonElement>('button.task')
    const blk = box?.closest<HTMLElement>('.blk')
    if (!box || !blk || !canEdit || editing?.el === blk) {
      return
    }
    event.preventDefault()
    const boxIndex = Array.from(blk.querySelectorAll('button.task')).indexOf(box)
    const oldFrom = tables.sourceRange(blk).from
    const below = editing && editing.el.compareDocumentPosition(blk) & Node.DOCUMENT_POSITION_FOLLOWING
    const expectedFrom = below ? oldFrom + current.length - sessionBefore.length : oldFrom
    holdStill([box], () => {
      closeOpen() // another block being edited: finish it first, so this block's place in the file is current
    })
    const liveBlk = blk.isConnected ? blk : blockAt(expectedFrom, true)
    const liveBox = blk.isConnected ? box : liveBlk?.querySelectorAll<HTMLButtonElement>('button.task')[boxIndex]
    if (!liveBlk || !liveBox) {
      return
    }
    const { from, to } = spanOf(liveBlk)
    const boxes = Array.from(liveBlk.querySelectorAll('button.task'))
    const marks = from >= 0 && to <= current.length ? taskMarks(current.slice(from, to)) : []
    const at = from + (marks[boxes.indexOf(liveBox)] ?? -1)
    const next = marks.length === boxes.length ? toggleTask(current, at) : null
    if (next === null) {
      startEdit(liveBlk, 'start') // the boxes and the Markdown do not line up: edit it by hand
      return
    }
    if ((current[at] !== ' ') !== liveBox.classList.contains('done')) {
      draw() // the page is behind the file; show it as it is rather than guess
      return
    }
    change(next)
    changedInPlace(liveBlk)
    const done = next[at] !== ' '
    liveBox.classList.toggle('done', done)
    liveBox.classList.toggle('todo', !done)
    liveBox.setAttribute('aria-pressed', String(done))
    liveBox.setAttribute('aria-label', done ? 'Done' : 'To do')
  })

  // ---- moving a block by the grip on its left (see moveBlock.ts). One move is one undo step.
  const hasFrontMatter = (): boolean => FRONT_MATTER.test(current)
  /** The block that was clicked or has the focus, if it can be moved. */
  const movable = (): HTMLElement | null => {
    if (!canEdit) return null
    const blk = editing?.el ?? tables.cell()?.closest<HTMLElement>('.blk') ??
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
    editing?.el === blk
      ? { from: editing.from, to: editing.to + editing.editor.getText().length - editing.originalLength }
      : tables.sourceRange(blk)
  /** Puts `text` in blocks of its own at `at`, as one undo step, and gives the first one. */
  const addMarkdown = (at: number, text: string): HTMLElement | undefined => {
    clearTimeout(redrawTimer)
    const { prefix, suffix } = gapsAt(current, at)
    change(current.slice(0, at) + prefix + text + suffix + current.slice(at))
    draw()
    const blk = blockAt(at + prefix.length)
    folds.reveal(blk)
    return blk
  }
  const REFUSED = 'Not moved: the Markdown would read differently there'
  // ---- adding one with the + beside the grip (see addBlock.ts)
  const adding = mountBlockAdding({
    active: movable,
    begin: (blk, above) => {
      // A new block still empty is not in the file: the place it was opened for.
      const unused = editing?.el === blk && editing.isNew && current === sessionBefore ? editing.pre.length - editing.prefix.length : null
      const { from, to } = rangeOf(blk)
      closeOpen()
      return current.slice(0, unused ?? (above ? from : to)).trimEnd().length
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
    add: adding.button,
    topIsFixed: hasFrontMatter,
    refused: () => say(REFUSED),
    begin: (blk) => {
      const range = rangeOf(blk)
      closeOpen()
      clearTimeout(redrawTimer) // a redraw now would take the block out of your hand
      if (pageStale) draw()
      return range
    },
    drop: (range, at, apart) => {
      const moved = moveRange(current, range.from, range.to, Math.min(at, current.length))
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
      change(moved.text)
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
    let was = current.length
    const place = (): void => {
      if (next?.isConnected) {
        const from = tables.sourceRange(next).from
        const below = editing && editing.el !== next && editing.el.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING
        was = below ? from + current.length - sessionBefore.length : from
      }
    }
    place()
    if (editing || tables.busy()) say('Image saved: it goes in when you leave this block')
    while (editing || tables.busy()) {
      await waitUntilIdle()
      place()
    }
    clearTimeout(redrawTimer)
    if (pageStale) draw()
    const at = current.slice(0, next?.isConnected ? spanOf(next).from : Math.min(was, current.length)).trimEnd().length
    const blk = addMarkdown(at, images.join('\n\n'))
    blk?.focus({ preventScroll: true })
    scrollTo(blk)
  }
  /** Code, a formula or front matter: an image's Markdown would be text there. */
  const isLiteral = (e: Editing): boolean =>
    e.from === 0 && hasFrontMatter() || /^ {0,3}(?:`{3}|~{3}|\$\$)/.test(current.slice(e.from, e.from + 10))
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
      const open = editing
      const blk = movable() ?? open?.el ?? docEl.querySelector<HTMLElement>('.blk:focus')
      if (!blk && docEl.querySelector('.blk:not(.blk-empty)')) return null
      const next = blk && shownBeside(blk, 'down')
      if (open && isLiteral(open)) closeOpen() // the image goes under it
      return (added) => {
        // Where it was pasted, unless that was closed while the image was being saved.
        if (cell?.isConnected && cell === document.activeElement) document.execCommand('insertText', false, added.join(' '))
        else if (open && editing === open) open.editor.insert(added.join(' '))
        else return addImagesAbove(next, added)
      }
    }
  })

  // ---- the format bar above selected text (see selectionBar.ts)
  const toFormat = () => canEdit ? formatTarget({
    editing,
    cell: tables.cell(),
    text: current,
    replaceIn: (blk, edit) => {
      startEdit(blk, 'start')
      editing?.editor.replace(edit)
    },
    write: (next, at) => {
      change(next)
      draw()
      return blockAt(at)
    }
  }) : null
  mountSelectionBar({ scroll, target: toFormat })

  // ---- typing and erasing with nothing open (see typing.ts)
  const markdownOf = (blk: HTMLElement): string => current.slice(spanOf(blk).from, spanOf(blk).to)
  /** Where `blk` was left, if it was the last one and the file is still the same. */
  const leftIn = (blk: HTMLElement) => {
    const { from, to } = spanOf(blk)
    return left?.text === current && left.near >= from && left.near <= to ? left : null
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
      if (/^ +$/.test(current.slice(to, from + at))) setSpan(blk, from, from + at) // the spaces typed last
      else at = raw.length
    }
    const part = partWith(blk, raw, at)
    startEdit(blk, { at: from + at, part: part && { ...part, from: from + part.from } })
  }
  /** Takes the selected text out of the file as one undo step, and opens what is there now. */
  const takeOut = (what: Change): void => {
    clearTimeout(redrawTimer)
    let head = current.slice(0, what.from)
    let tail = current.slice(what.to)
    if (!what.blocks) {
      head += what.text.slice(0, what.at)
      tail = what.text.slice(what.at) + tail
    } else {
      head = head.trimEnd()
      tail = tail.replace(/^(?:[ \t]*\n)+/, '')
      if (tail.trim() === '') tail = head !== '' && current.endsWith('\n') ? '\n' : ''
      else if (head !== '') tail = '\n\n' + tail
    }
    change(head + tail)
    draw()
    if (what.blocks) startEdit(docEl.querySelector<HTMLElement>('.blk-empty'), 'end', head.length) // a new one, in their place
    else {
      const near = head.length - / *$/.exec(head)![0].length
      left = { text: current, at: head.length, near }
      const blk = blockAt(near, true)
      if (blk) openToType(blk)
      else startEdit(null, 'end', near) // nothing is left of the block
    }
    const box = editing?.el
    if (box) jump(box, () => {
      const line = editing?.editor.cursorLine() ?? null
      const view = scroll.getBoundingClientRect()
      if (line !== null && (line < view.top || line > view.bottom)) scroll.scrollTop += line - (view.top + view.bottom) / 2
    })
  }
  /** Backspace at the start of what is open, or Delete at its end: joins it to the line or the block there. Where
   *  the two cannot be one, the cursor goes there. */
  const joinTo = (direction: 'up' | 'down', inCode: boolean): void => {
    if (!editing) return
    const { from: blockFrom, to: blockTo, editFrom: start, editor, originalLength, isNew, prefix } = editing
    const up = direction === 'up'
    const text = editor.getText()
    const end = start + text.length
    if (inCode) {
      const last = current.lastIndexOf('\n', blockTo + text.length - originalLength - 1) // before the closing fence
      if (up ? start <= current.indexOf('\n', blockFrom) + 1 : end >= last) return
      endEdit()
      takeOut({ from: up ? start - 1 : end, to: up ? start : end + 1, text: '', at: 0 })
      return
    }
    const unused = isNew && current === sessionBefore // nothing of it is in the file
    const at = unused ? start - prefix.length : start
    const from = up ? current.slice(0, at).trimEnd().length : unused ? at : end
    const to = up ? at : from + /^\s*/.exec(current.slice(from))![0].length
    if (up ? from === 0 : to === current.length) return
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
      const raw = current.slice(spanOf(above).from, from)
      const canJoin = (blk: HTMLElement): boolean => isInline(blk, markdownOf(blk)) && !blk.classList.contains('fold-hidden')
      if (canJoin(above) && canJoin(below) && textEnd(raw) === raw.length) {
        const textFrom = to + markLength(current.slice(to, spanOf(below).to)) // it is no heading or item any more
        // What is left of a numbered list goes on after a blank line only: it cannot start at 2 right under a text.
        const line = above === below ? '' : /^.*\n(?=[ \t]*\d{1,9}[.)][ \t])/.exec(current.slice(textFrom))?.[0] ?? ''
        takeOut({ from, to: textFrom + line.length, text: line && `${line}\n`, at: 0 })
        return
      }
    }
    const near = up ? (below ? shownBeside(below, 'up') : above) : (above ? shownBeside(above, 'down') : below)
    if (near) openToType(near, !up)
  }
  /** Whether pasted text is blocks of its own, not words for the text that is there. */
  const isBlocks = (text: string): boolean =>
    /\S[^\S\n]*\n\s*\S/.test(text) || BLOCK_START.test(text)
  const typing: Parameters<typeof mountTyping>[0] = {
    scroll,
    docEl,
    isText: (blk) => blk.matches(':has(> :is(h1, h2, h3, h4, h5, h6, p, ul, ol, blockquote))') &&
      !/^\s*(?:<|\[?!\[)/.test(markdownOf(blk)),
    busy: () => !canEdit || editing !== null || tables.busy(),
    last: () => left?.text === current ? blockAt(left.near, true) : undefined,
    open: (blk, erase) => {
      if (blk.firstElementChild?.tagName !== 'HR') openToType(blk)
      else if (erase) takeOut({ ...spanOf(blk), blocks: true })
      else startEdit(null, 'end', spanOf(blk).to) // a line holds no text: under it
    },
    takeOut: (erase) => {
      const found = selectedText(docEl, getSelection()!.getRangeAt(0), current, erase)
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
      let text = norm(pasted)
      if (!blk) {
        // A web address over some words makes a link of them, as it does in an open block.
        const target = /^https?:\/\/\S+$/.test(text.trim()) ? toFormat() : null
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
          const end = current.slice(0, to).trimEnd().length + gapsAt(current, to).prefix.length + text.length
          addMarkdown(to, text)
          left = { text: current, at: end, near: end }
          const last = blockAt(end, true)
          last?.focus({ preventScroll: true })
          scrollTo(last)
          return
        }
        typing.open(blk, false)
      }
      if (tables.cell()) document.execCommand('insertText', false, text)
      else editing?.editor.insert(text)
    },
    nowhere: () => say('Click where the text should go, then paste')
  }
  mountTyping(typing)

  // ---- undo and redo for the whole page (a block's own editor keeps history only while it is open)
  const stepHistory = (kind: 'undo' | 'redo'): void => {
    if (editing) {
      return
    }
    tables.finish()
    const result = kind === 'undo' ? history.undo(current) : history.redo(current)
    buttons.update(history)
    if (!result) {
      return
    }
    clearTimeout(redrawTimer)
    current = result.text
    left = { text: current, at: result.at, near: result.at }
    save()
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
    if (editing || target.closest('input, textarea, .cm-editor, [contenteditable]')) {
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
  /** Shows `before`, the file as it was when `el` was opened, around `el`, which covers from..to there.
   *  The outline and the counts come from the file as it is now. False when the page cannot be drawn so. */
  const drawAround = (el: HTMLElement, before: string, from: number, to: number): boolean => {
    if (current.trim() === '') return false
    try {
      const meta = page.refreshMeta(current)
      const around = meta && aroundOpenText(before, from, to, page.renderPart)
      if (!around) return false
      holdStill([el], () => draw({ ...meta, blocks: around.blocks }, { at: around.at, el }))
    } catch {
      return false
    }
    folds.reveal(el)
    pageStale = true // heading ids and note numbers count the open block too: draw it all once it closes
    return true
  }

  /** Takes in `next`, written by another tool, while a block is open: it stays open, with its cursor.
   *  False when that text is gone or cannot be told apart from the change. */
  const keepBlockOpen = (e: Editing, next: string, edits: Edit[]): boolean => {
    const text = e.editor.getText()
    if (e.isNew && current === sessionBefore) {
      // Nothing of it is in the file yet: only its place moves.
      const start = e.pre.length - e.prefix.length
      if (edits.some((x) => x.from < start && x.to > start)) return false
      history.rebase(edits)
      const at = edits.reduce((sum, x) => (x.to <= start ? sum + x.insert.length - (x.to - x.from) : sum), start)
      Object.assign(e, gapsAt(next, at))
      e.pre = next.slice(0, at) + e.prefix
      e.post = e.suffix + next.slice(at)
      sessionBefore = current = next
      e.from = e.to = e.editFrom = e.pre.length
    } else {
      if (!e.isNew && e.template !== '' && text === e.template) return false // shown, but not in the file
      const grown = text.length - e.originalLength
      const at = moveOpenText(edits, { from: e.from, to: e.to + grown }, { from: e.pre.length, to: e.pre.length + text.length })
      if (!at) return false
      if (at.inBlock) {
        // Its own text changed: what was typed so far becomes one undo step, and a new one starts.
        history.record(sessionBefore, current)
        history.rebase(edits)
        e.editor.absorb(at.inside)
        sessionBefore = next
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
        const original = e.isNew ? '' : sessionBefore.slice(start, start + e.originalLength)
        const typed = grown + e.prefix.length + e.suffix.length
        const atStart = (offset: number): number => (offset <= start ? offset : offset < start + original.length + typed ? start : offset - typed)
        history.rebase(edits.map((x) => ({ ...x, from: atStart(x.from), to: atStart(x.to) })))
        if (!next.slice(0, at.open.from).endsWith(e.prefix)) e.prefix = ''
        if (!next.slice(at.open.to).startsWith(e.suffix)) e.suffix = ''
        sessionBefore = next.slice(0, at.open.from - e.prefix.length) + original + next.slice(at.open.to + e.suffix.length)
        const moved = at.block.from - e.from
        e.from += moved
        e.to += moved
      }
      e.pre = next.slice(0, at.open.from)
      e.post = next.slice(at.open.to)
      e.editFrom = e.pre.length
      current = next
    }
    e.words = countBlockWords(e.pre, e.post)
    const from = e.isNew ? e.pre.length - e.prefix.length : e.from
    return drawAround(e.el, sessionBefore, from, e.isNew ? from : e.to)
  }

  /** The same for a table being edited, when the change is outside the table. */
  const keepTableOpen = (table: NonNullable<ReturnType<typeof tables.open>>, next: string, edits: Edit[]): boolean => {
    const at = moveOpenText(edits, table, table)
    if (!at || at.inBlock) return false
    const span = spanOf(table.blk)
    const length = span.to - span.from
    const typed = table.to - table.from - length
    history.rebase(edits.map((x) => (x.from >= table.to ? { ...x, from: x.from - typed, to: x.to - typed } : x)))
    const before = next.slice(0, at.open.from) + table.before.slice(table.from, table.from + length) + next.slice(at.open.to)
    current = next
    tables.movedTo(at.open.from, before)
    return drawAround(table.blk, before, at.open.from, at.open.from + length)
  }

  doc.onReplace((text) => {
    // The file changed somewhere else (an agent, another editor); your typing is already merged in.
    clearTimeout(redrawTimer)
    pendingStartId++
    pressed = null
    moving.cancel()
    adding.close()
    eol = lineEnding(text, eol) // the other tool may have changed them
    const next = norm(text)
    const edits = changesBetween(current, next)
    const table = tables.open()
    const kept = editing ? keepBlockOpen(editing, next, edits) : table ? keepTableOpen(table, next, edits) : false
    if (!kept) {
      const lost = editing ? 'text' : table ? 'table' : ''
      if (editing) {
        editing.stop.abort()
        editing.editor.destroy()
        editing = null
        history.clear()
      } else if (table) {
        tables.drop()
        history.clear()
      } else {
        history.rebase(edits)
      }
      current = next
      // Text that came or went above does not push away what is being read. At the top there is nothing above.
      holdStill(scroll.scrollTop > 0 ? blocksInView(docEl, scroll.getBoundingClientRect()) : [], () => draw())
      if (lost) say(`Another tool changed the ${lost} you were editing`) // after the draw, which shows the word count there
      notifyIdle()
    }
    buttons.update(history)
  })
}
