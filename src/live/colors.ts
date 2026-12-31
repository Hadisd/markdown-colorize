// The block editor's colors: headings, emphasis, links, lists, quotes and fenced code, as CodeMirror
// decorations over the plain Markdown.
import { StateEffect, StateField, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { FRONT_MATTER } from '../../editor/frontMatter'
import { colorCodes } from '../colorCodes'
import { isTree } from '../tree'

/** `codeLang` and `highlight` as in LiveOptions; without `highlight`, code gets no colors. */
type DecoOptions = { codeLang?: string; highlight?: (code: string, lang: string) => string }
type Colors = { syntax: DecorationSet; code: DecorationSet; hasCode: boolean }

const PARSE_MS = 150 // the longest a letter typed waits for the text to be read
const MAX_DECORATED = 400_000 // characters; a bigger block stays plain so typing stays fast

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

/** The colors and line styles the editor adds on top of the plain text. Exported for tests. */
export function buildDecorations(state: EditorState, options: DecoOptions): Colors {
  const doc = state.doc
  if (doc.length > MAX_DECORATED) {
    return { syntax: Decoration.none, code: Decoration.none, hasCode: false }
  }
  const items: Range<Decoration>[] = []
  const codeItems: Range<Decoration>[] = []
  let hasCode = options.codeLang !== undefined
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
    return { syntax: Decoration.none, code: Decoration.set(codeItems, true), hasCode: true }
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

  const swatches = (from: number, to: number, inCode: boolean): void => {
    for (const found of colorCodes(doc.sliceString(from, to), inCode)) {
      items.push(Decoration.mark({ class: 'swatch', attributes: { style: `--c:${found.code}` } }).range(from + found.from, from + found.to))
    }
  }

  // Front matter is plain YAML: dim and monospace, with no Markdown styling inside it.
  const fmEnd =
    doc.length >= 7 && doc.sliceString(0, 3) === '---'
      ? FRONT_MATTER.exec(doc.sliceString(0, Math.min(doc.length, 64_000)))?.[0].length ?? 0
      : 0
  if (fmEnd > 0) {
    addLines(0, Math.max(0, fmEnd - 1), 'cm-front')
  }

  const codeSpans: [number, number][] = fmEnd > 0 ? [[0, fmEnd]] : []
  const tree = ensureSyntaxTree(state, doc.length, PARSE_MS) ?? syntaxTree(state)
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
          hasCode = true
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
          swatches(from, to, true)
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

  let from = 0
  for (const [start, end] of [...codeSpans, [text.length, text.length]]) {
    if (start > from) swatches(from, start, false)
    from = Math.max(from, end)
  }

  for (const [start, classes] of lineClasses) {
    items.push(Decoration.line({ class: [...classes].join(' ') }).range(start))
  }
  return { syntax: Decoration.set(items, true), code: Decoration.set(codeItems, true), hasCode }
}

export const refreshCodeColors = StateEffect.define<null>()

export const colorField = (options: DecoOptions): StateField<Colors & { pending: boolean }> =>
  StateField.define<Colors & { pending: boolean }>({
    create: (state) => ({ ...buildDecorations(state, options), pending: false }),
    update(value, tr) {
      const refresh = tr.effects.some((e) => e.is(refreshCodeColors))
      if (!tr.docChanged && !refresh && syntaxTree(tr.state) === syntaxTree(tr.startState)) return value
      if (refresh && !tr.docChanged && !value.pending) return value
      if (tr.state.doc.length > MAX_DECORATED) {
        return { syntax: Decoration.none, code: Decoration.none, hasCode: false, pending: false }
      }
      const pending = tr.docChanged || (value.pending && !refresh)
      if (pending) {
        // Keep existing code colors aligned with edits; only the cheap Markdown styles rebuild.
        const next = buildDecorations(tr.state, { codeLang: options.codeLang })
        const needCodeRefresh = next.hasCode || value.hasCode
        return {
          syntax: next.syntax,
          code: needCodeRefresh ? value.code.map(tr.changes) : Decoration.none,
          hasCode: next.hasCode,
          pending: needCodeRefresh
        }
      }
      return { ...buildDecorations(tr.state, options), pending: false }
    },
    provide: (field) => [
      EditorView.decorations.from(field, (value) => value.syntax),
      EditorView.decorations.from(field, (value) => value.code)
    ]
  })
