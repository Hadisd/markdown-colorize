// Formulas, drawn by KaTeX with the commands of the other files here: chemistry (\ce, \pu), units, physics.
import katex from 'katex'
import 'katex/contrib/mhchem'
import { escapeHtml } from '../text'
import { engine, type Definition } from './arguments'
import { hasLabel, isTrusted, labelsOf, type Label } from './labels'
import { createFileMacros, defines, type FileMacros } from './macros'
import './physics'
import './units'

const SETTINGS = {
  throwOnError: false,
  errorColor: '#e06c84',
  strict: 'ignore',
  trust: isTrusted,
  maxSize: 30,
  maxExpand: 1000,
  output: 'htmlAndMathml'
} as const

export const fileMacros = (): FileMacros => createFileMacros(SETTINGS)

const parse = (tex: string, macros: Record<string, Definition>): unknown[] | null => {
  try {
    return engine.__parse(tex, { ...SETTINGS, displayMode: true, macros: { ...macros } })
  } catch {
    return null
  }
}

/** The formula, with a number if it has a label and none yet, and its labels. */
const withLabels = (tex: string, macros: Record<string, Definition>): { tex: string; labels: Label[] } => {
  if (!tex.includes('\\label')) return { tex, labels: [] }
  // Most have no number yet: reading those only once saves a third of their time.
  const mayHaveNumber = /\\(?:begin|tag)(?![a-zA-Z])/.test(tex) || Object.keys(macros).length > 0
  const labels = mayHaveNumber ? labelsOf(parse(tex, macros) ?? []) : null
  if (labels) return { tex, labels }
  const numbered = `\\begin{equation}${tex}\\end{equation}`
  const found = parse(numbered, macros)
  return found && hasLabel(found) ? { tex: numbered, labels: labelsOf(found) ?? [] } : { tex, labels: [] }
}

/** `macros` are the file's own commands that the formula may use. */
export const renderMath = (source: string, display: boolean, macros: Record<string, Definition>, inParagraph = false): string => {
  // A formula that only defines commands draws nothing: it is shown as written, or it could not be found and edited.
  if (defines(source) && parse(source, macros)?.length === 0) {
    const tag = display && !inParagraph ? 'div' : 'span'
    return `<${tag} class="math-defs">${escapeHtml(source)}</${tag}>${tag === 'div' ? '\n' : ''}`
  }
  try {
    const { tex, labels } = display ? withLabels(source, macros) : { tex: source, labels: [] }
    const out = katex.renderToString(tex, { ...SETTINGS, displayMode: display, macros: { ...macros } })
    if (!display) return out
    const numbers = labels.length > 0 ? ` data-labels="${escapeHtml(JSON.stringify(labels))}"` : ''
    // $$…$$ inside a sentence: a <div> there would end the paragraph, so the same box as a <span>.
    return inParagraph ? `<span class="math-block"${numbers}>${out}</span>` : `<div class="math-block"${numbers}>${out}</div>\n`
  } catch {
    return `<code class="ic">${escapeHtml(source)}</code>`
  }
}
