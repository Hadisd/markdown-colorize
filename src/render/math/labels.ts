// \label in an equation, and \eqref and \ref to it. The numbers of equations are only known on the page, where
// editor/equations.ts fills them in.
import { ANCHOR_PREFIX } from '../text'
import { argument, defineMacros, type Reader } from './arguments'

/** An equation's label, and its number: the how-manieth automatic one of its formula (from 0), or what its \tag says. */
export type Label = [id: string, number: number | string]

/** A label as an id on the page. No heading's id has a ":". */
const idOf = (label: string): string => `eq:${label.trim().replace(/[^\p{L}\p{N}:._-]/gu, '_')}`
const reference = (before: string, after: string) => (reader: Reader): string => {
  const id = idOf(argument(reader))
  return `\\text{${before}\\htmlData{eqref=${id},href=#${id}}{\\text{??}}${after}}`
}
defineMacros({
  label: (reader) => `\\htmlId{${ANCHOR_PREFIX}${idOf(argument(reader))}}{}`,
  eqref: reference('(', ')'),
  ref: reference('', '')
})

/** KaTeX refuses HTML in formulas; these commands of ours may write theirs, and nothing else may. */
export const isTrusted = (context: { command?: string; id?: string; attributes?: Record<string, string> }): boolean =>
  (context.command === '\\htmlId' && context.id!.startsWith(`${ANCHOR_PREFIX}eq:`)) ||
  (context.command === '\\htmlData' && Object.entries(context.attributes!).every(([name, value]) =>
    name === 'data-eqref' || (name === 'data-href' && value.startsWith('#eq:'))))

type Node = { type?: string; text?: string; attributes?: { id?: string }; tags?: (boolean | Node[])[]; body?: unknown; tag?: Node[] }

/** What is in a node, without its place in the text, which leads back to all of KaTeX. */
const partsOf = (node: object): unknown[] => Object.entries(node).flatMap(([name, value]) => (name === 'loc' ? [] : [value]))
const labelsIn = (tree: unknown): string[] => {
  if (Array.isArray(tree)) return tree.flatMap(labelsIn)
  if (tree === null || typeof tree !== 'object') return []
  const id = (tree as Node).type === 'html' ? (tree as Node).attributes?.id : undefined
  return id === undefined ? partsOf(tree).flatMap(labelsIn) : [id.slice(ANCHOR_PREFIX.length)]
}
/** False for what only looks like one in the text: \\label (a new line), \labels. */
export const hasLabel = (tree: unknown[]): boolean => labelsIn(tree).length > 0
const textIn = (tree: unknown): string =>
  Array.isArray(tree) ? tree.map(textIn).join('')
  : tree === null || typeof tree !== 'object' ? ''
  : (tree as Node).text ?? textIn((tree as Node).body)
const tagText = (tag: Node[]): string => textIn(tag).replace(/^\((.*)\)$/, '$1')

/** The labels in a formula KaTeX has parsed. Null when it has some, but no equation in it has a number. */
export function labelsOf(tree: unknown[]): Label[] | null {
  const labels: Label[] = []
  let numbered = 0
  let hasNumbers = false
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit)
    if (node === null || typeof node !== 'object') return
    const { type, tag, tags, body } = node as Node
    if (type === 'tag') {
      hasNumbers = true
      for (const id of labelsIn(body)) labels.push([id, tagText(tag!)])
    } else if (type === 'array' && tags) {
      hasNumbers = true
      ;(body as unknown[]).forEach((row, i) => {
        const own = tags[i]
        if (own) for (const id of labelsIn(row)) labels.push([id, own === true ? numbered : tagText(own)])
        if (own === true) numbered++
      })
    } else partsOf(node).forEach(visit)
  }
  visit(tree)
  return hasNumbers || labelsIn(tree).length === 0 ? labels : null
}
