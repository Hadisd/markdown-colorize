// MDX: import/export lines and JSX blocks are code, not prose.

/** Raw HTML that is really a component. */
export const JSX_START = /^\s*(<>|<\/>|<\/?[A-Z][\w.]*|<[a-z][\w-]*\s[^>]*\{)/
// At column 0 only: a component on its own line(s), such as <Chart data={...} /> or </Tabs>.
const JSX_BLOCK_START = /^(<>|<\/>|<\/?[A-Z][\w.]*)/

export type Segment = { text: string; offset: number; hoist?: 'module' | 'jsx' }

/** MDX: cuts the text into normal Markdown and the import/export/JSX runs shown as code. */
export const splitMdx = (text: string): Segment[] => {
  const segments: Segment[] = []
  const lines = text.split('\n')
  let fence: string | null = null
  let offset = 0 // where the current line starts
  let normalFrom = 0
  const flush = (end: number): void => {
    if (end > normalFrom) {
      segments.push({ text: text.slice(normalFrom, end), offset: normalFrom })
    }
  }
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence !== null) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && f[2].trim() === '') {
        fence = null
      }
    } else if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = f[1]
    } else {
      const isModule = /^(import|export)\s/.test(line)
      if (isModule || JSX_BLOCK_START.test(line)) {
        const start = offset
        let length = 0
        let j = i
        while (j < lines.length && lines[j].trim() !== '') {
          length += lines[j].length + 1
          j++
        }
        flush(start)
        segments.push({ text: text.slice(start, start + length), offset: start, hoist: isModule ? 'module' : 'jsx' })
        offset = start + length
        normalFrom = offset
        i = j
        continue
      }
    }
    offset += line.length + 1
    i++
  }
  flush(text.length)
  return segments
}
