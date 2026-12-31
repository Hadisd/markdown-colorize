// Commands a file defines for itself (\newcommand, \def, \DeclareMathOperator), which its later formulas may use.
import { argument, defineMacros, engine, option, take, texOf, type Definition, type Reader } from './arguments'

type Known = Record<string, Definition>

const DEFINES = /\\(?:(?:re)?newcommand|providecommand|DeclareMathOperator|[gex]?def|g?let|global)(?![a-zA-Z@])/
/** Whether a formula defines a command. */
export const defines = (tex: string): boolean => DEFINES.test(tex)

/** Unlike KaTeX's own: a name that KaTeX has already (\R, \abs) can be defined, and the first argument can be optional. */
const newCommand = (isOnlyIfNew: boolean) => (reader: Reader): string => {
  take(reader, '*')
  const name = argument(reader).trim()
  const numArgs = Number(option(reader) ?? 0)
  const preset = option(reader)
  const { tokens } = reader.consumeArg()
  if (!/^\\/.test(name) || (isOnlyIfNew && reader.isDefined(name))) return ''
  if (preset === undefined) {
    reader.macros.set(name, { tokens, numArgs })
    return ''
  }
  const full = `${name.replace(/[^a-zA-Z\\]/g, '')}@with`
  reader.macros.set(full, { tokens, numArgs, delimiters: [['['], [']'], ...Array<string[]>(Math.max(0, numArgs - 1)).fill([])] })
  return `\\def${name}{\\@ifnextchar[{${full}}{${full}[{${preset}}]}}`
}
defineMacros({
  newcommand: newCommand(false),
  renewcommand: newCommand(false),
  providecommand: newCommand(true),
  DeclareMathOperator: (reader) => {
    const star = take(reader, '*') ? '*' : ''
    return `\\def${argument(reader).trim()}{\\operatorname${star}{${argument(reader)}}}`
  }
})

const NAME = /\\(?:[a-zA-Z@]+|[^a-zA-Z@\s])/g
/** KaTeX keeps an equation's number in one of these. */
const isOwn = (name: string): boolean => /^\\(?:@|df@)/.test(name)

/** The commands defined so far, going down the page. */
export type FileMacros = {
  /** Takes in what the formula `tex` defines. */
  read(tex: string): void
  /** The commands used in `source`, and in those, with a text that changes when one of them does. */
  usedIn(source: string): { macros: Known; key: string }
}

export const createFileMacros = (settings: object): FileMacros => {
  const known: Known = Object.create(null)
  let isEmpty = true
  const written = ({ tokens, numArgs, delimiters }: Definition): string => `${numArgs}${delimiters ? JSON.stringify(delimiters) : ''}${texOf(tokens)}`
  return {
    read(tex) {
      const macros: Known = { ...known }
      try {
        engine.__parse(tex, { ...settings, macros, globalGroup: true })
      } catch {
        // What it defines before the mistake counts.
      }
      for (const name of Object.keys(macros)) {
        if (isOwn(name) || macros[name] === undefined) continue
        known[name] = macros[name]
        isEmpty = false
      }
    },
    usedIn(source) {
      const macros: Known = {}
      if (isEmpty) return { macros, key: '' }
      let key = ''
      const add = (tex: string): void => {
        for (const [name] of tex.matchAll(NAME)) {
          if (!(name in known) || Object.hasOwn(macros, name)) continue
          macros[name] = known[name]
          key += `${name}=${written(known[name])}\n`
          add(texOf(known[name].tokens))
        }
      }
      add(source)
      return { macros, key }
    }
  }
}
