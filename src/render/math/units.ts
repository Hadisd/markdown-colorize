// Numbers and units, as in the siunitx package: \qty{9.81}{\metre\per\second\squared}, \SI{3}{m/s}, \num{6.02e23},
// \unit, \si, \ang, and lists and ranges of them.
import { lookup } from '../text'
import { argument, defineMacros, inMath, option, type Reader } from './arguments'

const PREFIXES: Record<string, string> = {
  quecto: 'q', ronto: 'r', yocto: 'y', zepto: 'z', atto: 'a', femto: 'f', pico: 'p', nano: 'n',
  micro: 'µ', milli: 'm', centi: 'c', deci: 'd', deca: 'da', deka: 'da', hecto: 'h', kilo: 'k',
  mega: 'M', giga: 'G', tera: 'T', peta: 'P', exa: 'E', zetta: 'Z', yotta: 'Y', ronna: 'R', quetta: 'Q',
  kibi: 'Ki', mebi: 'Mi', gibi: 'Gi', tebi: 'Ti', mu: 'µ'
}
const UNITS: Record<string, string> = {
  metre: 'm', meter: 'm', gram: 'g', kilogram: 'kg', second: 's', kelvin: 'K', mole: 'mol', ampere: 'A', candela: 'cd', hertz: 'Hz',
  newton: 'N', pascal: 'Pa', joule: 'J', watt: 'W', coulomb: 'C', volt: 'V', farad: 'F', ohm: 'Ω', siemens: 'S',
  weber: 'Wb', tesla: 'T', henry: 'H', lumen: 'lm', lux: 'lx', becquerel: 'Bq', gray: 'Gy', sievert: 'Sv', katal: 'kat',
  litre: 'L', liter: 'L', electronvolt: 'eV', dalton: 'Da', angstrom: 'Å', percent: '%', arcminute: '′', arcsecond: '″',
  minute: 'min', hour: 'h', day: 'd', hectare: 'ha', tonne: 't', atomicmassunit: 'u', astronomicalunit: 'au',
  radian: 'rad', steradian: 'sr', bel: 'B', decibel: 'dB', neper: 'Np', byte: 'B', degree: '°', degreeCelsius: '°C',
  celsius: '°C', torr: 'Torr', calorie: 'cal', molar: 'M', Molar: 'M', Omega: 'Ω'
}
/** Short names such as \nm, \MeV and \um say what they are; only µ and Ω are written with other letters. */
const shortUnit = (name: string): string =>
  name.replace(/^u(?=(?:[msgLlAVWJNCFH]|mol|eV|Pa)$)/, 'µ').replace(/^(.?)ohm$/, '$1Ω')
const unitOf = (name: string): string => lookup(UNITS, name) ?? shortUnit(name)

/** These go right after the number, without a space. */
const isAngle = (unit: string): boolean => /^[°′″]$/.test(unit)
const SIGNS: Record<string, string> = { '°': '{}^{\\circ}', '′': "{}'", '″': "{}''", '%': '\\%', 'Ω': '\\Omega', 'Å': '\\text{\\AA}' }
const upright = (unit: string): string =>
  unit.split(/([°′″%ΩÅ])/).map((part) => lookup(SIGNS, part) ?? (part && `\\mathrm{${part}}`)).join('')

type Factor = { unit: string; power: string; isUnder: boolean; of: string }
const PIECE = /\\([a-zA-Z]+)|\{((?:[^{}]|\{[^{}]*\})*)\}|\^\s*(-?\w+)|(\^)|([/.~*·]|\s+)|([^\\{}^/.~*·\s]+)/g

/** A unit written with commands (\metre\per\second) or with letters (m/s, kg.m^2, J mol^{-1}), as LaTeX. */
export function unitTex(source: string): string {
  const found: Factor[] = []
  let tex = ''
  let prefix = ''
  let power = '' // for the next unit: \square, \cubic, \raiseto
  let isPer = false
  let wants: 'power' | 'of' | 'raise' | '' = '' // what the next {…} is
  const flush = (): void => {
    tex += found.splice(0).map(({ unit, power: own, isUnder, of }) => {
      const exponent = isUnder ? (own === '' ? '-1' : own.startsWith('-') ? own.slice(1) : `-${own}`) : own
      return upright(unit) + (of && `_{\\mathrm{${of}}}`) + (exponent && `^{${exponent}}`)
    }).join('\\,')
  }
  const add = (unit: string): void => {
    found.push({ unit: prefix + unit, power, isUnder: isPer, of: '' })
    prefix = power = ''
    isPer = false
  }
  const raise = (to: string): void => {
    const last = found.at(-1)
    if (last && to !== '') last.power = to
  }
  for (const [, command, braces, exponent, caret, between, letters] of source.matchAll(PIECE)) {
    if (command !== undefined) {
      if (command === 'per') isPer = true
      else if (command === 'square') power = '2'
      else if (command === 'cubic') power = '3'
      else if (command === 'squared') raise('2')
      else if (command === 'cubed') raise('3')
      else if (command === 'tothe') wants = 'power'
      else if (command === 'raiseto') wants = 'raise'
      else if (command === 'of') wants = 'of'
      else if (Object.hasOwn(PREFIXES, command)) prefix = PREFIXES[command]
      else add(unitOf(command))
    } else if (braces !== undefined) {
      if (wants === 'power') raise(braces.trim())
      else if (wants === 'raise') power = braces.trim()
      else if (wants === 'of' && found.length > 0) found[found.length - 1].of = braces
      else if (wants === '') add(braces) // {kg}
      wants = ''
    } else if (exponent !== undefined) raise(exponent)
    else if (caret !== undefined) wants = 'power'
    else if (between === '/') {
      flush()
      tex += '/'
    } else if (letters !== undefined) add(letters)
  }
  flush()
  return tex
}

const NUMBER = /^(\\[a-zA-Z]+|[<>≤≥~])?([-+−])?(\d*)(?:([.,])(\d*))?(\(\d+\))?(?:(?:\+-|\\pm|±)(\d*[.,]?\d*))?(?:[eEdD]([-+−]?\d+))?$/
/** Five digits and more are in groups of three. */
const inThrees = (digits: string): string => (digits.length < 5 ? digits : digits.replace(/\B(?=(?:\d{3})+$)/g, '\\,'))
const decimals = (digits: string): string => (digits.length < 5 ? digits : digits.replace(/\d{3}(?=\d)/g, '$&\\,'))

/** 6.022e23 is 6.022 × 10²³ and 9.81+-0.02 is 9.81 ± 0.02, in brackets if something follows. What is no number stays. */
export function numberTex(source: string, hasUnit = false): string {
  const parts = source.replace(/\s+/g, '').split('x')
  if (parts.length > 1 && parts.every((part) => NUMBER.test(part) && /\d/.test(part))) return parts.map((part) => numberTex(part)).join('\\times ')
  const m = NUMBER.exec(source.replace(/\s+/g, ''))
  if (!m || !/\d/.test(source)) return source
  const [, compared = '', sign = '', whole, point = '', part = '', digits = '', spread, exponent] = m
  const written = whole + part === '' ? '' : `${inThrees(whole) || '0'}${point && part && (point === ',' ? '{,}' : '.')}${decimals(part)}${digits}`
  let tex = `${sign && `{${sign.replace('−', '-')}}`}${written}`
  if (spread) {
    tex += `\\pm ${numberTex(spread)}`
    if (hasUnit || exponent) tex = `(${tex})`
  }
  if (exponent) tex += `${written && '\\times '}10^{${exponent.replace('+', '').replace('−', '-')}}`
  return compared ? `{${compared === '~' ? '\\sim' : compared}}${tex}` : tex
}

export const quantityTex = (number: string, unit: string): string => {
  const tex = unitTex(unit)
  return `{${numberTex(number, true)}${tex && !isAngle(unitOf(unit.trim().replace(/^\\/, ''))) ? '\\,' : ''}${tex}}`
}

/** 1, 2 and 3 */
const listed = (parts: string[]): string =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(',\\ ')}\\text{ and }${parts.at(-1)}`
const split = (source: string): string[] => source.split(';').map((part) => part.trim()).filter((part) => part !== '')

const quantity = (reader: Reader): string => {
  option(reader)
  return quantityTex(argument(reader), argument(reader))
}
const number = (reader: Reader): string => {
  option(reader)
  return `{${numberTex(argument(reader))}}`
}
const unit = (reader: Reader): string => {
  option(reader)
  return `{${unitTex(argument(reader))}}`
}
const range = (reader: Reader): string => {
  option(reader)
  const [from, to, of] = [argument(reader), argument(reader), argument(reader)]
  return `${quantityTex(from, of)}\\text{ to }${quantityTex(to, of)}`
}
const list = (reader: Reader): string => {
  option(reader)
  const numbers = argument(reader)
  const of = argument(reader)
  return listed(split(numbers).map((number) => quantityTex(number, of)))
}

defineMacros(inMath({
  // \qty is in physics.ts: the physics package has one too.
  SI: quantity, qtyproduct: quantity, unit, si: unit,
  qtyrange: range, SIrange: range, qtylist: list, SIlist: list,
  num: number, numproduct: number,
  numrange: (reader) => {
    option(reader)
    return `{${numberTex(argument(reader))}}\\text{ to }{${numberTex(argument(reader))}}`
  },
  numlist: (reader) => {
    option(reader)
    return listed(split(argument(reader)).map((number) => `{${numberTex(number)}}`))
  },
  ang: (reader) => {
    option(reader)
    const marks = [SIGNS['°'], SIGNS['′'], SIGNS['″']]
    return `{${argument(reader).split(';').map((part, i) => (part.trim() === '' ? '' : numberTex(part) + (marks[i] ?? ''))).join('')}}`
  }
}))
