// The block editor: a CodeMirror editor for one block of Markdown. Every Markdown symbol stays
// visible, but headings, emphasis, links, lists, quotes and fenced code are colored in the page's
// palette. Bundled by tools/build.mjs into editor/vendor/live.js. Code highlighting comes from the
// page (see LiveOptions), so this bundle does not repeat highlight.js.
import { EditorSelection, EditorState, Prec, StateEffect, StateField, type Extension, type Range } from '@codemirror/state'
import { Decoration, EditorView, drawSelection, keymap, type DecorationSet } from '@codemirror/view'
import { cursorLineDown, cursorLineUp, defaultKeymap, history, historyKeymap, indentLess, indentMore, redoDepth, undoDepth } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree, indentUnit, syntaxTree } from '@codemirror/language'
import type { SyntaxNode } from '@lezer/common'
import { formatRange, type FormatEdit } from '../editor/format'
import { isTree } from './tree'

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
  /** The cursor tried to move past the first line (up) or the last line (down), from `column`. */
  onBoundary?: (direction: 'up' | 'down', column: number) => void
}

export type LiveEditor = {
  getText(): string
  focus(): void
  /** Puts the cursor at a character offset. */
  setCursor(pos: number): void
  /** The middle of the cursor's line, in window coordinates. */
  cursorLine(): number | null
  /** The selected range, or null: nothing selected, or a line of code is being edited. */
  selection(): { from: number; to: number } | null
  /** Replaces from..to and selects selFrom..selTo of the new text. */
  replace(edit: FormatEdit): void
  destroy(): void
}

type DecoOptions = Pick<LiveOptions, 'codeLang'> & { highlight?: LiveOptions['highlight'] }
type Colors = { syntax: DecorationSet; code: DecorationSet }

const MAX_DECORATED = 400_000 // characters; a bigger block stays plain so typing stays fast

// ---------------------------------------------------------------- highlight.js HTML -> ranges

/** Turns highlight.js output into [from, to, class] ranges over the plain code; null if it is not shaped as expected. */
export function htmlToRanges(html: string): { from: number; to: number; cls: string }[] | null {
  const out: { from: number; to: number; cls: string }[] = []
  const stack: { cls: string; start: number }[] = []
  let pos = 0
  const re = /<span class="([^"]*)">|<\/span>|&(amp|lt|gt|quot|#x27|#39);|[^<&]+|[<&]/g
  for (const m of html.matchAll(re)) {
    if (m[1] !== undefined) {
      stack.push({ cls: m[1], start: pos })
    } else if (m[0] === '</span>') {
      const open = stack.pop()
      if (!open) {
        return null
      }
      if (pos > open.start) {
        out.push({ from: open.start, to: pos, cls: open.cls })
      }
    } else if (m[2] !== undefined) {
      pos += 1
    } else {
      pos += m[0].length
    }
  }
  return stack.length === 0 ? out : null
}

// ---------------------------------------------------------------- decorations

const frontMatterEnd = (text: string): number => {
  const m = /^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/.exec(text)
  return m ? m[0].length : 0
}

/** The colors and line styles the editor adds on top of the plain text. Exported for tests. */
export function buildDecorations(state: EditorState, options: DecoOptions): Colors {
  const doc = state.doc
  if (doc.length > MAX_DECORATED) {
    return { syntax: Decoration.none, code: Decoration.none }
  }
  const items: Range<Decoration>[] = []
  const codeItems: Range<Decoration>[] = []
  const addCodeColors = (code: string, from: number, lang: string): void => {
    if (!options.highlight) return
    try {
      const spans = htmlToRanges(options.highlight(code, lang))
      if (spans && spans.every((s) => s.to <= code.length)) {
        for (const s of spans) {
          codeItems.push(Decoration.mark({ class: s.cls }).range(from + s.from, from + s.to))
        }
      }
    } catch {
      // The source stays editable if the highlighter can't color it.
    }
  }
  if (options.codeLang !== undefined) {
    if (options.highlight) addCodeColors(doc.toString(), 0, options.codeLang)
    return { syntax: Decoration.none, code: Decoration.set(codeItems, true) }
  }
  const lineClasses = new Map<number, Set<string>>() // line start -> classes, so each line gets one decoration
  const addLine = (pos: number, cls: string): void => {
    const start = doc.lineAt(pos).from
    const set = lineClasses.get(start) ?? new Set<string>()
    cls.split(' ').forEach((c) => set.add(c))
    lineClasses.set(start, set)
  }
  const addLines = (from: number, to: number, cls: string): void => {
    for (let n = doc.lineAt(from).number; n <= doc.lineAt(Math.min(to, doc.length)).number; n++) {
      addLine(doc.line(n).from, cls)
    }
  }
  const mark = (from: number, to: number, cls: string): void => {
    if (to > from) {
      items.push(Decoration.mark({ class: cls }).range(from, to))
    }
  }

  // Front matter is plain YAML: dim and monospace, with no Markdown styling inside it.
  const fmEnd = frontMatterEnd(doc.sliceString(0, Math.min(doc.length, 4000)))
  if (fmEnd > 0) {
    addLines(0, Math.max(0, fmEnd - 1), 'cm-front')
  }

  const codeSpans: [number, number][] = fmEnd > 0 ? [[0, fmEnd]] : []
  const tree = ensureSyntaxTree(state, doc.length, 150) ?? syntaxTree(state)
  tree.iterate({
    enter: (n) => {
      if (n.to <= fmEnd && n.name !== 'Document') {
        return false
      }
      const { name, from, to } = n
      if (name === 'FencedCode' || name === 'InlineCode' || name === 'CodeBlock') {
        codeSpans.push([from, to])
      }
      let m: RegExpExecArray | null
      if ((m = /^ATXHeading([1-6])$/.exec(name))) {
        addLine(from, `cm-h cm-h${m[1]}`)
        return
      }
      if ((m = /^SetextHeading([12])$/.exec(name))) {
        addLines(from, to, `cm-h cm-h${m[1]}`)
        return
      }
      switch (name) {
        case 'Blockquote':
          addLines(from, to, 'cm-quote')
          return
        case 'FencedCode': {
          addLines(from, to, 'cm-codeblock')
          addLine(from, 'cm-codefence cm-codetop')
          const last = doc.lineAt(to)
          if (/^\s*(`{3,}|~{3,})\s*$/.test(last.text) && last.from !== doc.lineAt(from).from) {
            addLine(last.from, 'cm-codefence cm-codebottom')
          }
          const text = n.node.getChild('CodeText')
          if (text && text.to > text.from) {
            const info = n.node.getChild('CodeInfo')
            const lang = info ? state.sliceDoc(info.from, info.to).trim().split(/[\s{]/)[0] : ''
            const code = state.sliceDoc(text.from, text.to)
            if (isTree(code)) {
              addLines(from, to, 'cm-tree')
            }
            addCodeColors(code, text.from, lang)
          }
          return false
        }
        case 'InlineCode':
          mark(from, to, 'cm-ic')
          return false
        case 'Emphasis':
        case 'StrongEmphasis':
        case 'Strikethrough': {
          const marks = n.node.getChildren(name === 'Strikethrough' ? 'StrikethroughMark' : 'EmphasisMark')
          const cls = name === 'Emphasis' ? 'cm-em' : name === 'StrongEmphasis' ? 'cm-strong' : 'cm-strike'
          if (marks.length >= 2) {
            mark(marks[0].to, marks[marks.length - 1].from, cls)
            marks.forEach((c) => mark(c.from, c.to, 'cm-syntax'))
          } else {
            mark(from, to, cls)
          }
          return
        }
        case 'Link': {
          if (state.sliceDoc(from, from + 2) === '[^') {
            return false // a footnote mark, colored below
          }
          const marks = n.node.getChildren('LinkMark')
          const open = marks[0]
          const close = marks[1]
          if (open && close && state.sliceDoc(close.to, close.to + 1) === '(') {
            // A badge or linked picture, [![alt](img)](url), keeps its inner image styled too.
            const hasImage = !!n.node.getChild('Image')
            if (!hasImage) {
              mark(open.to, close.from, 'cm-link')
            }
            mark(open.from, open.to, 'cm-syntax')
            mark(close.from, to, 'cm-syntax')
            return hasImage ? undefined : false
          }
          mark(from, to, 'cm-link')
          return false
        }
        case 'URL':
          if (n.node.parent?.name === 'Autolink' || n.node.parent?.name === 'Paragraph') {
            mark(from, to, 'cm-link')
          }
          return
        case 'ListMark':
          mark(from, to, 'cm-listmark')
          return
        case 'Table':
          addLines(from, to, 'cm-table-line')
          return
        case 'Image':
          mark(from, to, 'cm-syntax')
          return false
        case 'HeaderMark':
        case 'QuoteMark':
        case 'HorizontalRule':
        case 'TaskMarker':
        case 'TableDelimiter':
        case 'CodeInfo':
        case 'CodeMark':
          mark(from, to, 'cm-syntax')
          return
        case 'HTMLBlock':
        case 'HTMLTag':
        case 'Comment':
        case 'CommentBlock':
          mark(from, to, 'cm-html')
          return
        default:
          return
      }
    }
  })

  // Footnote marks and ==highlights==, which the Markdown parser does not know. Code is left alone.
  const text = doc.sliceString(0)
  // Code spans come in document order and do not overlap, and so do the matches: walk both together.
  let span = 0
  const inCode = (pos: number): boolean => {
    while (span < codeSpans.length && codeSpans[span][1] <= pos) span++
    return span < codeSpans.length && codeSpans[span][0] <= pos
  }
  for (const m of text.matchAll(/\[\^[^\]\s]+\]|==(?=\S)(?:[^=\n]|=(?!=))+?(?<=\S)==/g)) {
    const at = m.index ?? 0
    if (inCode(at)) {
      continue
    }
    if (m[0].startsWith('[')) {
      mark(at, at + m[0].length, 'cm-fnref')
    } else {
      mark(at, at + 2, 'cm-syntax')
      mark(at + 2, at + m[0].length - 2, 'cm-mark')
      mark(at + m[0].length - 2, at + m[0].length, 'cm-syntax')
    }
  }

  for (const [start, classes] of lineClasses) {
    items.push(Decoration.line({ class: [...classes].join(' ') }).range(start))
  }
  return { syntax: Decoration.set(items, true), code: Decoration.set(codeItems, true) }
}

export const refreshCodeColors = StateEffect.define<null>()

export const colorField = (options: DecoOptions): StateField<Colors & { pending: boolean }> =>
  StateField.define<Colors & { pending: boolean }>({
    create: (state) => ({ ...buildDecorations(state, options), pending: false }),
    update(value, tr) {
      const refresh = tr.effects.some((e) => e.is(refreshCodeColors))
      if (!tr.docChanged && !refresh && syntaxTree(tr.state) === syntaxTree(tr.startState)) return value
      if (tr.state.doc.length > MAX_DECORATED) {
        return { syntax: Decoration.none, code: Decoration.none, pending: false }
      }
      const pending = tr.docChanged || (value.pending && !refresh)
      if (pending) {
        // Keep existing code colors aligned with edits; only the cheap Markdown styles rebuild.
        return { syntax: buildDecorations(tr.state, { codeLang: options.codeLang }).syntax, code: value.code.map(tr.changes), pending: true }
      }
      return { ...buildDecorations(tr.state, options), pending: false }
    },
    provide: (field) => [
      EditorView.decorations.from(field, (value) => value.syntax),
      EditorView.decorations.from(field, (value) => value.code)
    ]
  })

// ---------------------------------------------------------------- commands

/** Ctrl/Cmd+B and +I: puts the format on the selection or takes it off, as the format bar does. With
 *  nothing selected, types the marks around the cursor, or removes them when nothing is between them. */
const toggleFormat =
  (kind: 'bold' | 'italic', mark: string) =>
  (view: EditorView): boolean => {
    const text = view.state.doc.toString()
    const len = mark.length
    view.dispatch(
      view.state.changeByRange((range) => {
        const { from, to } = range
        if (!range.empty) {
          const edit = formatRange(text, from, to, kind)
          return edit ? { changes: edit, range: EditorSelection.range(edit.selFrom, edit.selTo) } : { range }
        }
        return text.slice(from - len, from) === mark && text.slice(from, from + len) === mark
          ? { changes: { from: from - len, to: from + len }, range: EditorSelection.cursor(from - len) }
          : { changes: { from, insert: mark + mark }, range: EditorSelection.cursor(from + len) }
      })
    )
    return true
  }

const LIST_LINE = /^\s*(?:[-*+]|\d+[.)])\s/

/** Tab and Shift+Tab indent or outdent a list item; elsewhere they are left to the browser. */
const listIndent =
  (more: boolean) =>
  (view: EditorView): boolean =>
    LIST_LINE.test(view.state.doc.lineAt(view.state.selection.main.head).text)
      ? more
        ? indentMore(view)
        : indentLess(view)
      : false

const TABLE_ROW = /^\s*\|.*\|\s*$/
const TABLE_RULE = /^\s*\|[\s:|-]*-[\s:|-]*\|\s*$/

/** The text between each pair of unescaped pipes in a table row, as offsets into the line. Exported for tests. */
export function tableCells(line: string): { from: number; to: number }[] {
  const pipes: number[] = []
  let code = false
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') {
      i++
    } else if (line[i] === '`') {
      code = !code
    } else if (line[i] === '|' && !code) {
      pipes.push(i)
    }
  }
  const cells: { from: number; to: number }[] = []
  for (let k = 0; k + 1 < pipes.length; k++) {
    cells.push({ from: pipes[k] + 1, to: pipes[k + 1] })
  }
  return cells
}

/** Tab and Shift+Tab move between table cells; Tab in the last cell adds a row. Elsewhere they are left alone. */
const tableTab =
  (forward: boolean) =>
  (view: EditorView): boolean => {
    const { doc } = view.state
    const line = doc.lineAt(view.state.selection.main.head)
    if (!TABLE_ROW.test(line.text)) {
      return false
    }
    const selectCell = (lineFrom: number, text: string, index: number): void => {
      const cell = tableCells(text)[index]
      if (!cell) {
        return
      }
      const raw = text.slice(cell.from, cell.to)
      const lead = raw.length - raw.trimStart().length
      const body = raw.trim()
      const anchor = lineFrom + cell.from + (body === '' ? Math.min(1, raw.length) : lead)
      view.dispatch({ selection: EditorSelection.range(anchor, anchor + body.length), scrollIntoView: true })
    }
    const cells = tableCells(line.text)
    const head = view.state.selection.main.head - line.from
    const here = Math.max(0, cells.filter((c) => c.from <= head).length - 1)
    const next = here + (forward ? 1 : -1)
    if (next >= 0 && next < cells.length) {
      selectCell(line.from, line.text, next)
      return true
    }
    let n = line.number + (forward ? 1 : -1)
    if (n >= 1 && n <= doc.lines && TABLE_RULE.test(doc.line(n).text)) {
      n += forward ? 1 : -1
    }
    if (n >= 1 && n <= doc.lines && TABLE_ROW.test(doc.line(n).text)) {
      const target = doc.line(n)
      selectCell(target.from, target.text, forward ? 0 : tableCells(target.text).length - 1)
    } else if (forward) {
      const row = `\n|${'   |'.repeat(cells.length)}`
      view.dispatch({ changes: { from: line.to, insert: row }, selection: { anchor: line.to + 3 }, scrollIntoView: true })
    }
    return true
  }

/** Pasting a web address over selected text makes it a link. */
const pasteLink = (event: ClipboardEvent, view: EditorView): boolean => {
  const range = view.state.selection.main
  const pasted = event.clipboardData?.getData('text/plain').trim() ?? ''
  const label = view.state.sliceDoc(range.from, range.to)
  if (range.empty || label.includes('\n') || !/^https?:\/\/\S+$/.test(pasted)) {
    return false
  }
  for (let node: SyntaxNode | null = syntaxTree(view.state).resolveInner(range.from, 1); node; node = node.parent) {
    if (/^(FencedCode|CodeBlock|InlineCode|Link|URL|Autolink)$/.test(node.name)) {
      return false // pasting into code or an existing link stays a plain paste
    }
  }
  event.preventDefault()
  const insert = `[${label}](${pasted})`
  view.dispatch({ changes: { from: range.from, to: range.to, insert }, selection: { anchor: range.from + insert.length } })
  return true
}

// ---------------------------------------------------------------- the editor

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
    if (!options.onHistory || !(event.ctrlKey || event.metaKey) || event.altKey || (key !== 'z' && key !== 'y')) {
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
  const extensions: Extension[] = [
    history(),
    drawSelection(),
    EditorView.lineWrapping,
    options.codeLang === undefined ? markdown({ base: markdownLanguage }) : indentUnit.of(codeIndent),
    colorField(options),
    Prec.highest(EditorView.domEventHandlers({ keydown: pageHistory })), // before every keymap
    keymap.of([
      { key: 'Escape', run: leave },
      { key: 'Mod-Enter', run: leave },
      { key: 'ArrowDown', run: boundary('down') },
      { key: 'ArrowUp', run: boundary('up') },
      ...(options.codeLang === undefined ? [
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
        }, 120)
        options.onChange(update.state.doc.toString())
      }
    }),
    EditorView.domEventHandlers({
      paste: (event, view) => options.codeLang === undefined && pasteLink(event, view),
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
    cursorLine() {
      const at = view.coordsAtPos(view.state.selection.main.head)
      return at && (at.top + at.bottom) / 2
    },
    selection() {
      const { from, to, empty } = view.state.selection.main
      return empty || options.codeLang !== undefined ? null : { from, to }
    },
    replace({ from, to, insert, selFrom, selTo }) {
      view.dispatch({ changes: { from, to, insert }, selection: EditorSelection.range(selFrom, selTo), userEvent: 'input' })
    },
    destroy: () => {
      clearTimeout(highlightTimer)
      view.destroy()
    }
  }
}
