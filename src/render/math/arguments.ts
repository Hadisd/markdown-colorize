// How the commands in this folder read what follows them. They are KaTeX macros: functions that take tokens and
// give LaTeX that KaTeX knows.
import katex from 'katex'

export type Token = { text: string }
/** KaTeX's own form of a macro; its tokens, and those of an argument, are in reverse order. */
export type Definition = { tokens: Token[]; numArgs: number; delimiters?: string[][] }
/** The part of KaTeX's macro expander that is used here. */
export type Reader = {
  future(): Token
  popToken(): Token
  consumeSpaces(): void
  consumeArg(delimiters?: string[]): { tokens: Token[] }
  isDefined(name: string): boolean
  mode: 'math' | 'text'
  macros: { set(name: string, value: Definition): void }
}
type Macro = string | ((reader: Reader) => string)
/** What KaTeX has but does not list in its types. */
export const engine = katex as unknown as {
  __defineMacro(name: string, macro: Macro): void
  __parse(tex: string, settings: object): unknown[]
}

export const defineMacros = (macros: Record<string, Macro>): void => {
  for (const [name, macro] of Object.entries(macros)) engine.__defineMacro(`\\${name}`, macro)
}

/** The same commands, that also work in \text{…}. */
export const inMath = (macros: Record<string, (reader: Reader) => string>): Record<string, Macro> =>
  Object.fromEntries(Object.entries(macros).map(([name, macro]) => [name, (reader) => (reader.mode === 'text' ? `$${macro(reader)}$` : macro(reader))]))

/** The LaTeX of tokens in reverse order. KaTeX drops the space after a command, which keeps it apart from a letter. */
export const texOf = (tokens: Token[]): string =>
  tokens.reduceRight((tex, { text }) => tex + (/\\[a-zA-Z@]+$/.test(tex) && /^[a-zA-Z@]/.test(text) ? ' ' : '') + text, '')

/** The next argument. */
export const argument = (reader: Reader): string => texOf(reader.consumeArg().tokens)

const isNext = (reader: Reader, text: string): boolean => {
  reader.consumeSpaces()
  return reader.future().text === text
}
/** The next argument if it is in braces: commands that take one more or not. */
export const maybeArgument = (reader: Reader): string | undefined => (isNext(reader, '{') ? argument(reader) : undefined)

/** `[…]`, if it is there. */
export const option = (reader: Reader): string | undefined => {
  if (!isNext(reader, '[')) return undefined
  reader.popToken()
  return texOf(reader.consumeArg([']']).tokens)
}

/** Takes the next token if it is `text`. */
export const take = (reader: Reader, text: string): boolean => {
  if (reader.future().text !== text) return false
  reader.popToken()
  return true
}
