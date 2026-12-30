// The file most of these tests start from.
export const LIST = '- one\n- two\n  - sub'
export const TABLE = '| a | b |\n| --- | --- |\n| c1 | c2 |\n| c3 | c4 |'
export const DOC = `# Title

First para.

- one
- two
  - sub

\`\`\`js
const a = 1
const b = 2
\`\`\`

| a | b |
| --- | --- |
| c1 | c2 |
| c3 | c4 |

Last **bold** [link](u.md) one.
`

/** The file with `from` changed to `to`. */
export const edit = (from, to) => {
  if (!DOC.includes(from)) throw new Error(`a mistake in the test: no ${from}`)
  return DOC.replace(from, to)
}
