import { mergeText } from './vendor/sync.js'

export { mergeText }

/** The only code that talks to Orca: gives the file's text, sends edits, and merges outside writes. */
export function start() {
  const document = orca.document
  if (!document) {
    throw new Error('this file runs as a custom editor')
  }
  return document.session<string>({ merge: mergeText })
}
