// The physics package: derivatives, brackets, vectors, bra-ket notation, matrices, and words between formulas.
import { argument, defineMacros, inMath, maybeArgument, option, take, texOf, type Reader, type Token } from './arguments'
import { quantityTex } from './units'

const D = '\\mathrm{d}'

const derivative = (sign: string) => (reader: Reader): string => {
  const isFlat = take(reader, '*')
  const order = option(reader)
  const nth = order === undefined ? '' : `^{${order}}`
  const first = argument(reader)
  const second = maybeArgument(reader)
  const third = sign === '\\partial' && second !== undefined ? maybeArgument(reader) : undefined
  const over = third !== undefined ? `${sign}^{2}{${first}}` : second !== undefined ? `${sign}${nth}{${first}}` : `${sign}${nth}`
  const under = third !== undefined ? `${sign}{${second}}\\,${sign}{${third}}` : `${sign}{${second ?? first}}${nth}`
  return isFlat ? `{${over}}/{${under}}` : `\\frac{${over}}{${under}}`
}

const differential = (sign: string) => (reader: Reader): string => {
  const order = option(reader)
  const start = `${sign}${order === undefined ? '' : `^{${order}}`}`
  const of = maybeArgument(reader)
  if (of !== undefined) return `\\mathinner{${start}{${of}}}`
  return reader.future().text === '(' ? `\\mathinner{${start}${between(reader, ')')}}` : `{${start}}`
}

/** Brackets as high as what is in them; with `size` (\big, \Bigg...) as high as that says, or as a letter with `*`. */
const inBrackets = (open: string, close: string, tex: string, size = ''): string =>
  size === '*' ? `\\mathopen{${open}}${tex}\\mathclose{${close}}`
  : size !== '' ? `${size}l${open}${tex}${size}r${close}`
  : `\\mathopen{}\\left${open}${tex}\\right${close}\\mathclose{}`
const sizeOf = (reader: Reader): string => {
  if (take(reader, '*')) return '*'
  reader.consumeSpaces()
  return /^\\[bB]igg?$/.test(reader.future().text) ? reader.popToken().text : ''
}
const brackets = (open: string, close: string) => (reader: Reader): string => {
  const size = sizeOf(reader)
  return inBrackets(open, close, argument(reader), size)
}
const pairOf = (open: string, close: string) => (reader: Reader): string => {
  const size = sizeOf(reader)
  return inBrackets(open, close, `${argument(reader)},${argument(reader)}`, size)
}

const CLOSE: Record<string, string> = { '(': ')', '[': ']', '|': '|', '\\{': '\\}' }
/** From the bracket that is next to the one that closes it, with both. */
function between(reader: Reader, close: string): string {
  const open = reader.popToken()
  const tokens: Token[] = [open]
  for (let depth = 1, braces = 0; depth > 0;) {
    if (reader.future().text === 'EOF' || (reader.future().text === '}' && braces === 0)) {
      reader.consumeArg([close]) // says what is missing
      break
    }
    const token = reader.popToken()
    if (token.text === '{') braces++
    else if (token.text === '}') braces--
    else if (braces === 0 && token.text === close) depth--
    else if (braces === 0 && token.text === open.text) depth++
    tokens.push(token)
  }
  return texOf(tokens.reverse())
}
/** What is in the brackets that are next: (…), […], |…|, \{…\} or {…}. */
const bracketed = (reader: Reader): { open: string; tex: string } => {
  reader.consumeSpaces()
  const open = reader.future().text
  if (!Object.hasOwn(CLOSE, open)) return { open: '{', tex: argument(reader) }
  return { open, tex: between(reader, CLOSE[open]).slice(open.length, -CLOSE[open].length) }
}

/** \qty(…) is brackets that grow; \qty{number}{unit} is a quantity, as in siunitx. */
const quantity = (reader: Reader): string => {
  const size = sizeOf(reader)
  if (size === '' && reader.future().text === '[') {
    const { tex } = bracketed(reader)
    const number = maybeArgument(reader) // after options: \qty[…]{number}{unit}
    if (number === undefined) return inBrackets('[', ']', tex)
    return quantityTex(number, argument(reader))
  }
  const { open, tex } = bracketed(reader)
  if (open !== '{') return inBrackets(open, CLOSE[open], tex, size)
  const unit = maybeArgument(reader)
  return unit === undefined ? inBrackets('\\{', '\\}', tex, size) : quantityTex(tex, unit)
}
/** \eval{x^2}_0^1, \eval(x^2|_0^1 and \eval[x^2|_0^1 */
const evaluated = (reader: Reader): string => {
  const size = sizeOf(reader)
  reader.consumeSpaces()
  const open = reader.future().text
  if (open !== '(' && open !== '[') return `\\left.${argument(reader)}\\right|`
  reader.popToken()
  const tex = texOf(reader.consumeArg(['|']).tokens)
  return size === '*' ? `${open}${tex}|` : `\\left${open}${tex}\\right|`
}

const vector = (mark: string) => (reader: Reader): string => {
  const letters = take(reader, '*') ? '\\boldsymbol' : '\\mathbf'
  return `${mark}{${letters}{${argument(reader)}}}`
}

const MATRIX: Record<string, string> = { '(': 'pmatrix', '[': 'bmatrix', '|': 'vmatrix', '\\{': 'Bmatrix', '{': 'matrix' }
const matrixOf = (kind: string, rows: string, isSmall: boolean): string => {
  if (!isSmall) return `\\begin{${kind}}${rows}\\end{${kind}}`
  const [open, close] = ({ pmatrix: ['(', ')'], bmatrix: ['[', ']'], vmatrix: ['|', '|'], Bmatrix: ['\\{', '\\}'] } as Record<string, string[]>)[kind] ?? ['.', '.']
  return `\\left${open}\\begin{smallmatrix}${rows}\\end{smallmatrix}\\right${close}`
}
const matrix = (isSmall: boolean) => (reader: Reader): string => {
  take(reader, '*')
  const { open, tex } = bracketed(reader)
  return matrixOf(MATRIX[open], tex, isSmall)
}
const matrixIn = (kind: string, isSmall = false) => (reader: Reader): string => matrixOf(kind, argument(reader), isSmall)

const MOST_ROWS = 12
const count = (reader: Reader): number => Math.min(MOST_ROWS, Math.max(1, Math.trunc(Number(argument(reader))) || 1))
const rowsOf = (rows: number, columns: number, cell: (row: number, column: number) => string): string =>
  Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_, c) => cell(r, c)).join('&')).join('\\\\')
/** \dmat{a,b} fills one diagonal, \admat{a,b} the other. */
const diagonal = (isAnti: boolean) => (reader: Reader): string => {
  const cells = argument(reader).split(',').slice(0, MOST_ROWS)
  return rowsOf(cells.length, cells.length, (r, c) => (c === (isAnti ? cells.length - 1 - r : r) ? cells[r] : ''))
}

/** \braket{a|b} is LaTeX's, \braket{a}{b} the physics package's. */
const braket = (reader: Reader): string => {
  take(reader, '*')
  const first = argument(reader)
  const second = first.includes('|') ? undefined : maybeArgument(reader)
  return braKet(second === undefined ? [first] : [first, second])
}
const braKet = (parts: string[]): string => `\\mathinner{\\langle{${parts.join('}\\vert{')}}\\rangle}`
const inner = (reader: Reader): string => {
  take(reader, '*')
  const first = argument(reader)
  return braKet([first, maybeArgument(reader) ?? first])
}
const outer = (reader: Reader): string => {
  take(reader, '*')
  const first = argument(reader)
  return `\\mathinner{\\vert{${first}}\\rangle\\langle{${maybeArgument(reader) ?? first}}\\vert}`
}
/** \ev{A} is ⟨A⟩, \ev{A}{x} is ⟨x|A|x⟩ */
const expectation = (reader: Reader): string => {
  take(reader, '*')
  const of = argument(reader)
  const state = maybeArgument(reader)
  return braKet(state === undefined ? [of] : [state, of, state])
}
const element = (reader: Reader): string => {
  take(reader, '*')
  return braKet([argument(reader), argument(reader), argument(reader)])
}

const words = (text: string): string => `\\quad\\text{${text}}\\quad `
const NABLA = '\\boldsymbol{\\nabla}'

defineMacros({
  dv: derivative(D), derivative: derivative(D), pdv: derivative('\\partial'), partialderivative: derivative('\\partial'),
  fdv: derivative('\\delta'), functionalderivative: derivative('\\delta'),
  dd: differential(D), differential: differential(D), var: differential('\\delta'), variation: differential('\\delta'),

  ...inMath({ qty: quantity, quantity }), pqty: brackets('(', ')'), bqty: brackets('[', ']'), vqty: brackets('|', '|'), Bqty: brackets('\\{', '\\}'),
  abs: brackets('|', '|'), absolutevalue: brackets('|', '|'), norm: brackets('\\|', '\\|'), eval: evaluated, evaluated,
  order: (reader) => `\\mathcal{O}${brackets('(', ')')(reader)}`,
  comm: pairOf('[', ']'), commutator: pairOf('[', ']'), acomm: pairOf('\\{', '\\}'), anticommutator: pairOf('\\{', '\\}'),
  pb: pairOf('\\{', '\\}'), poissonbracket: pairOf('\\{', '\\}'),

  vb: vector(''), vectorbold: vector(''), va: vector('\\vec'), vectorarrow: vector('\\vec'), vu: vector('\\hat'), vectorunit: vector('\\hat'),
  vdot: '\\boldsymbol{\\cdot}', dotproduct: '\\boldsymbol{\\cdot}', cross: '\\boldsymbol{\\times}', crossproduct: '\\boldsymbol{\\times}', cp: '\\boldsymbol{\\times}',
  grad: `{${NABLA}}`, gradient: `{${NABLA}}`, divergence: `{${NABLA}\\cdot}`, curl: `{${NABLA}\\times}`, laplacian: '{\\nabla^{2}}',

  braket, ip: inner, innerproduct: inner, op: outer, outerproduct: outer, ketbra: outer, dyad: outer,
  ev: expectation, expval: expectation, expectationvalue: expectation, mel: element, matrixel: element, matrixelement: element,

  mqty: matrix(false), matrixquantity: matrix(false), smqty: matrix(true), smallmatrixquantity: matrix(true),
  pmqty: matrixIn('pmatrix'), bmqty: matrixIn('bmatrix'), vmqty: matrixIn('vmatrix'), Pmqty: matrixIn('pmatrix'),
  spmqty: matrixIn('pmatrix', true), sbmqty: matrixIn('bmatrix', true), svmqty: matrixIn('vmatrix', true), sPmqty: matrixIn('pmatrix', true),
  imat: (reader) => {
    const n = count(reader)
    return rowsOf(n, n, (r, c) => (r === c ? '1' : '0'))
  },
  zmat: (reader) => rowsOf(count(reader), count(reader), () => '0'),
  xmat: (reader) => {
    const hasPlaces = take(reader, '*')
    const x = argument(reader)
    const [rows, columns] = [count(reader), count(reader)]
    if (!hasPlaces) return rowsOf(rows, columns, () => x)
    return rowsOf(rows, columns, (r, c) => `${x}_{${rows > 1 ? r + 1 : ''}${columns > 1 ? c + 1 : ''}}`)
  },
  dmat: diagonal(false), admat: diagonal(true),

  tr: '\\operatorname{tr}', Tr: '\\operatorname{Tr}', trace: '\\operatorname{tr}', Trace: '\\operatorname{Tr}',
  rank: '\\operatorname{rank}', erf: '\\operatorname{erf}', Res: '\\operatorname{Res}', Residue: '\\operatorname{Res}',

  qq: (reader) => {
    const isTight = take(reader, '*')
    const text = argument(reader)
    return isTight ? `\\text{${text}}\\quad ` : words(text)
  },
  qc: ',\\quad ', qcomma: ',\\quad ', qcc: words('c.c.')
})
defineMacros(Object.fromEntries(
  ['if', 'then', 'else', 'otherwise', 'unless', 'given', 'using', 'assume', 'since', 'let', 'for', 'all', 'even', 'odd', 'integer', 'and', 'or', 'as', 'in']
    .map((word) => [`q${word}`, words(word)])
))
