// The block editor: a CodeMirror editor for one block of Markdown. Every Markdown symbol stays
// visible, but headings, emphasis, links, lists, quotes and fenced code are colored in the page's
// palette. Bundled by tools/build.mjs into editor/vendor/live.js. Code highlighting comes from the
// page (see LiveOptions), so this bundle does not repeat highlight.js.
import { EditorSelection, EditorState, Prec, Transaction, type Extension } from '@codemirror/state'
import { EditorView, drawSelection, keymap } from '@codemirror/view'
import { cursorLineDown, cursorLineUp, defaultKeymap, history, historyKeymap, indentLess, indentMore, moveLineDown, moveLineUp, redoDepth, undoDepth } from '@codemirror/commands'
import { deleteMarkupBackward, markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { indentUnit, syntaxTree } from '@codemirror/language'
import type { FormatEdit } from '../editor/format'
import { colorField, refreshCodeColors } from './live/colors'
import { headingMarks, layout } from './live/layout'
import { continueOrLeave, listIndent, pasteLink, pasteMarkdown, tableTab, toggleFormat } from './live/commands'

/** Code is colored again once typing has stopped for this long. */
const RECOLOR_MS = 120

export type LiveOptions = {
  doc: string
  /** Present when editing just a line of code inside a Markdown fence. */
  codeLang?: string
  /** What Tab inserts in a line of code (a tab or some spaces); two spaces if not given. */
  codeIndent?: string
  /** highlight.js HTML for `code` in language `lang` (HTML-escaped text inside <span class="hljs-…">). */
  highlight: (code: string, lang: string) => string
  onChange: (text: string) => void
  onOpenLink: (url: string) => void
  /** Escape or Ctrl/Cmd+Enter pressed in the editor. */
  onExit?: () => void
  /** Undo or redo pressed with nothing typed here to take back. */
  onHistory?: (kind: 'undo' | 'redo') => void
  /** Alt+up or Alt+down pressed where no line can move further in this block; `cursor` is its offset. */
  onMove?: (direction: 'up' | 'down', cursor: number) => void
  /** Alt+up or Alt+down pressed: moves the item of a list that has the cursor. True when that is done or it stays, false
   *  when it is at the edge of the block, which `onMove` then moves; undefined when the line is to be moved. */
  onMoveItem?: (direction: 'up' | 'down') => boolean | undefined
  /** Backspace pressed at the very start (up) or Delete at the very end (down); true when that was handled. */
  onJoin?: (direction: 'up' | 'down') => boolean
  /** The cursor tried to move past the first line (up) or the last line (down), from `column`. */
  onBoundary?: (direction: 'up' | 'down', column: number) => void
}

export type LiveEditor = {
  getText(): string
  focus(): void
  /** Puts the cursor at a character offset. */
  setCursor(pos: number): void
  /** The cursor, as a character offset. */
  cursor(): number
  /** The middle of the cursor's line, or of the one at `at`, in window coordinates. */
  lineMiddle(at?: number): number | null
  /** The selected range, or null: nothing selected, or a line of code is being edited. */
  selection(): { from: number; to: number } | null
  /** Replaces from..to and selects selFrom..selTo of the new text. */
  replace(edit: FormatEdit): void
  /** Puts text at the cursor, in place of what is selected, as a paste there does. */
  insert(text: string): void
  /** Takes in changes another tool made to this text: the cursor and the undo steps move with them. */
  absorb(changes: { from: number; to: number; insert: string }[]): void
  destroy(): void
}

export function createLive(parent: HTMLElement, options: LiveOptions): LiveEditor {
  let highlightTimer: ReturnType<typeof setTimeout> | undefined
  const linkAt = (view: EditorView, event: MouseEvent): string | null => {
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
    if (pos === null) {
      return null
    }
    let url: string | null = null
    syntaxTree(view.state).iterate({
      from: pos,
      to: pos,
      enter: (n) => {
        if (n.name === 'Link' || n.name === 'Autolink') {
          const u = n.node.getChild('URL')
          if (u) {
            url = view.state.sliceDoc(u.from, u.to)
          }
        } else if (n.name === 'URL' && !url) {
          url = view.state.sliceDoc(n.from, n.to)
        }
      }
    })
    return url
  }
  /** Arrow up/down move as usual until the cursor cannot move; then the page moves to the next block. */
  const boundary =
    (direction: 'up' | 'down') =>
    (view: EditorView): boolean => {
      const range = view.state.selection.main
      if (!options.onBoundary || !range.empty) {
        return false
      }
      const before = range.head
      const moved = direction === 'down' ? cursorLineDown(view) : cursorLineUp(view)
      if (view.state.selection.main.head === before) {
        options.onBoundary(direction, before - view.state.doc.lineAt(before).from)
        return true
      }
      return moved
    }
  // In a line of code, Tab indents like a code editor instead of leaving the page's focus order.
  const codeIndent = options.codeIndent || '  '
  const codeTab = (view: EditorView): boolean => {
    if (!view.state.selection.ranges.every((r) => r.empty)) {
      return indentMore(view)
    }
    view.dispatch(view.state.replaceSelection(codeIndent), { scrollIntoView: true, userEvent: 'input' })
    return true
  }
  const leave = (): boolean => {
    options.onExit?.()
    return options.onExit !== undefined
  }
  /** Undo and redo go on to the page's history when this block has none of its own left. */
  const pageHistory = (event: KeyboardEvent, view: EditorView): boolean => {
    const key = event.key.toLowerCase()
    if (event.isComposing || !options.onHistory || !(event.ctrlKey || event.metaKey) || event.altKey || (key !== 'z' && key !== 'y')) {
      return false
    }
    const kind = key === 'y' || event.shiftKey ? 'redo' : 'undo'
    if (undoDepth(view.state) > 0 || (kind === 'redo' && redoDepth(view.state) > 0)) {
      return false
    }
    event.preventDefault()
    options.onHistory(kind)
    return true
  }
  /** Alt+up and Alt+down move the item of a list, or else the line; at the edge, the whole block. */
  const moveOut = (direction: 'up' | 'down') => (view: EditorView): boolean => {
    const moved = options.onMoveItem?.(direction)
    if (moved ?? (direction === 'up' ? moveLineUp : moveLineDown)(view)) return true
    options.onMove?.(direction, view.state.selection.main.head)
    return moved !== undefined || options.onMove !== undefined
  }
  /** Whether the cursor is at the start; in a heading that is where its text starts, as its marks are not beside it. */
  const isAtStart = ({ state }: EditorView): boolean => {
    const { empty, head } = state.selection.main
    return empty && (head === 0 || options.codeLang === undefined && head === headingMarks(state))
  }
  const join = (direction: 'up' | 'down') => (view: EditorView): boolean => {
    const { empty, head } = view.state.selection.main
    return (direction === 'up' ? isAtStart(view) : empty && head === view.state.doc.length) && options.onJoin?.(direction) === true
  }
  /** Enter at the start of a heading's text puts a line above it, not between it and its marks. */
  const lineAbove = (view: EditorView): boolean => {
    if (!isAtStart(view) || headingMarks(view.state) === 0) return false
    view.dispatch({ changes: { from: 0, insert: view.state.lineBreak }, scrollIntoView: true, userEvent: 'input' })
    return true
  }
  const extensions: Extension[] = [
    history(),
    drawSelection(),
    EditorView.lineWrapping,
    options.codeLang === undefined ? markdown({ base: markdownLanguage, addKeymap: false }) : indentUnit.of(codeIndent),
    colorField(options),
    options.codeLang === undefined ? Prec.lowest(layout) : [], // the lowest is around the colors
    Prec.highest(EditorView.domEventHandlers({ keydown: pageHistory })), // before every keymap
    keymap.of([
      { key: 'Escape', run: leave },
      { key: 'Mod-Enter', run: leave },
      { key: 'Alt-ArrowUp', run: moveOut('up') },
      { key: 'Alt-ArrowDown', run: moveOut('down') },
      { key: 'ArrowDown', run: boundary('down') },
      { key: 'ArrowUp', run: boundary('up') },
      { key: 'Backspace', run: join('up') },
      { key: 'Delete', run: join('down') },
      ...(options.codeLang === undefined ? [
        { key: 'Enter', run: lineAbove },
        { key: 'Enter', run: continueOrLeave },
        { key: 'Backspace', run: deleteMarkupBackward },
        { key: 'Tab', run: (v: EditorView) => tableTab(true)(v) || listIndent(true)(v), shift: (v: EditorView) => tableTab(false)(v) || listIndent(false)(v) },
        { key: 'Mod-b', run: toggleFormat('bold', '**') },
        { key: 'Mod-i', run: toggleFormat('italic', '*') }
      ] : [
        { key: 'Tab', run: codeTab, shift: indentLess }
      ]),
      ...defaultKeymap,
      ...historyKeymap
    ]),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        clearTimeout(highlightTimer)
        highlightTimer = setTimeout(() => {
          update.view.dispatch({ effects: refreshCodeColors.of(null) })
        }, RECOLOR_MS)
        if (!update.transactions.some((tr) => tr.annotation(Transaction.remote))) options.onChange(update.state.doc.toString())
      }
    }),
    EditorView.domEventHandlers({
      paste: (event, view) => {
        if (options.codeLang !== undefined) return false
        const text = (event.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n')
        if (!pasteLink(event, view) && !pasteMarkdown(text, view)) return false
        event.preventDefault()
        return true
      },
      mousedown: (event, view) => {
        if (event.button === 0 && (event.metaKey || event.ctrlKey)) {
          const url = linkAt(view, event)
          if (url) {
            event.preventDefault()
            options.onOpenLink(url)
            return true
          }
        }
        return false
      }
    })
  ]
  const view = new EditorView({ state: EditorState.create({ doc: options.doc, extensions }), parent })
  return {
    getText: () => view.state.doc.toString(),
    focus: () => view.focus(),
    setCursor(pos) {
      view.dispatch({ selection: { anchor: Math.max(0, Math.min(pos, view.state.doc.length)) } })
    },
    cursor: () => view.state.selection.main.head,
    lineMiddle(at = view.state.selection.main.head) {
      const box = view.coordsAtPos(at)
      return box && (box.top + box.bottom) / 2
    },
    selection() {
      const { from, to, empty } = view.state.selection.main
      return empty || options.codeLang !== undefined ? null : { from, to }
    },
    replace({ from, to, insert, selFrom, selTo }) {
      view.dispatch({ changes: { from, to, insert }, selection: EditorSelection.range(selFrom, selTo), userEvent: 'input' })
    },
    insert(text) {
      if (options.codeLang === undefined && pasteMarkdown(text, view)) return
      view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true, userEvent: 'input.paste' })
    },
    absorb(changes) {
      view.dispatch({ changes, annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)] })
    },
    destroy: () => {
      clearTimeout(highlightTimer)
      view.destroy()
    }
  }
}
