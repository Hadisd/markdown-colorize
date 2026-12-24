import { changesBetween, mergeText, type Edit } from './vendor/sync.js'

export { changesBetween, mergeText, type Edit }

/** The line ending to write `text` with; `before` when it has no line break to tell from. */
export const lineEnding = (text: string, before: string): string =>
  text.includes('\r\n') ? '\r\n' : text.includes('\n') ? '\n' : before

/** The only code that talks to Orca: gives the file's text, sends edits, and merges outside writes. */
export function start() {
  const document = orca.document
  if (!document) {
    throw new Error('this file runs as a custom editor')
  }
  return document.session<string>({ merge: mergeText })
}
