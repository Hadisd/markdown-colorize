// Link reference definitions ([id]: url). Each block is drawn on its own, so it is given the ones it uses.

const LABEL = /\[((?:[^[\]\\]|\\.)+)\]/g

/** Labels compare without case, and any run of white space counts as one space. */
const normalize = (label: string): string => label.trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * From link reference definitions, a function giving the ones a block may use: those whose label
 * the block writes as `[label]` (a shortcut, a collapsed or a full reference). A definition whose
 * label cannot be read is always given.
 */
export const definitionPicker = (all: string): ((source: string) => string) => {
  if (all.trim() === '') {
    return () => ''
  }
  // One entry per definition; a title on the next line stays with its definition.
  const entries = all.split(/\n(?= {0,3}\[)/)
  const always: number[] = []
  const byLabel = new Map<string, number[]>()
  entries.forEach((text, i) => {
    const label = /^ {0,3}\[((?:[^[\]\\]|\\.)+)\]:/.exec(text)?.[1]
    if (label === undefined) {
      always.push(i)
      return
    }
    const same = byLabel.get(normalize(label))
    if (same) same.push(i)
    else byLabel.set(normalize(label), [i])
  })
  return (source) => {
    if (!source.includes('[')) {
      return ''
    }
    const used = new Set(always)
    // `[^[\]\\]` already matches line breaks, and normalize() collapses whitespace on each label.
    for (const m of source.matchAll(LABEL)) {
      for (const i of byLabel.get(normalize(m[1])) ?? []) used.add(i)
    }
    // In the file's order: of two definitions with one label, the first counts.
    return [...used].sort((a, b) => a - b).map((i) => entries[i]).join('\n')
  }
}
