// Formulas: chemistry, units, physics, the file's own commands, labels, and LaTeX's brackets. Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { allBracketMath } from '../editor/bracketMath.ts'
import { numberTex, quantityTex, unitTex } from '../src/render/math/units.ts'
import { renderBlocks } from '../src/render.ts'

const T = String.raw
const seen = (html: string): string =>
  html.replace(/<span class="katex-mathml">[\s\S]*?<\/math><\/span>/g, '').replace(/<[^>]+>/g, '').replace(/\u200b/g, '').trim()
const isWrong = (html: string): boolean => /katex-error|#e06c84/.test(html)
/** The letters of a formula as drawn, from left to right and in a fraction from below. */
const drawn = (tex: string): string => {
  const { html } = renderBlocks(`$${tex}$`).blocks[0]
  return isWrong(html) ? 'wrong' : seen(html).replace(/\u00a0/g, ' ')
}
/** What each block of `source` reads as. */
const page = (source: string): string[] => renderBlocks(source).blocks.map(({ html }) => (isWrong(html) ? `wrong: ${seen(html)}` : seen(html)))

test('chemistry', () => {
  assert.equal(drawn(T`\ce{2H2 + O2 -> 2H2O}`), '2HX2+OX22HX2O')
  assert.equal(drawn(T`\ce{SO4^2-}`), 'SOX4X2−')
  assert.notEqual(drawn(T`\pu{9.81 m s-2}`), 'wrong')
})

test('numbers', () => {
  const written: [string, string][] = [
    ['6.022e23', T`6.022\times 10^{23}`], ['1e-3', T`1\times 10^{-3}`], ['e5', '10^{5}'], ['-5', '{-}5'], ['.5', '0.5'], ['1.23(4)', '1.23(4)'],
    ['12345.67891', T`12\,345.678\,91`], ['1234', '1234'], ['1234567', T`1\,234\,567`], ['1,5', '1{,}5'], ['9.81 +- 0.02', T`9.81\pm 0.02`],
    ['1+-2e3', T`(1\pm 2)\times 10^{3}`], ['<5', '{<}5'], ['~5', T`{\sim}5`], ['2 x 3', T`2\times 3`], ['n', 'n'], ['x', 'x'], ['', '']
  ]
  for (const [source, tex] of written) assert.equal(numberTex(source), tex, source)
})

test('units, with commands or with letters', () => {
  const written: [string, string][] = [
    [T`\metre\per\second\squared`, T`\mathrm{m}\,\mathrm{s}^{-2}`], ['m.s^-2', T`\mathrm{m}\,\mathrm{s}^{-2}`], ['m/s^2', T`\mathrm{m}/\mathrm{s}^{2}`],
    [T`\joule\per\mole\per\kelvin`, T`\mathrm{J}\,\mathrm{mol}^{-1}\,\mathrm{K}^{-1}`], ['J mol^{-1} K^{-1}', T`\mathrm{J}\,\mathrm{mol}^{-1}\,\mathrm{K}^{-1}`],
    [T`\kilo\gram\square\metre`, T`\mathrm{kg}\,\mathrm{m}^{2}`], [T`\per\cubic\metre`, T`\mathrm{m}^{-3}`], [T`\raiseto{4}\metre\tothe{n}`, T`\mathrm{m}^{n}`],
    [T`\micro\metre`, T`\mathrm{µm}`], [T`\mu m`, T`\mathrm{µm}`], [T`\um`, T`\mathrm{µm}`], [T`\kohm`, T`\mathrm{k}\Omega`], [T`\MeV`, T`\mathrm{MeV}`],
    [T`\degreeCelsius`, T`{}^{\circ}\mathrm{C}`], [T`\percent`, T`\%`], [T`\angstrom`, T`\text{\AA}`], [T`\kilogram\of{metal}`, T`\mathrm{kg}_{\mathrm{metal}}`],
    [T`\constructor`, T`\mathrm{constructor}`], ['', '']
  ]
  for (const [source, tex] of written) assert.equal(unitTex(source), tex, source)
})

test('quantities', () => {
  assert.equal(quantityTex('9.81+-0.02', 'm'), T`{(9.81\pm 0.02)\,\mathrm{m}}`)
  assert.equal(quantityTex('90', T`\degree`), T`{90{}^{\circ}}`)
  assert.equal(quantityTex('25', T`\degreeCelsius`), T`{25\,{}^{\circ}\mathrm{C}}`)
  for (const tex of [T`\qty{3}{m}`, T`\qty[per-mode=symbol]{3}{m}`, T`\SI{3}{m}`, T`\qty{3}{\metre}`, T`\text{\qty{3}{m}}`]) assert.equal(drawn(tex), '3m', tex)
  assert.equal(drawn(T`\qtyrange{1}{5}{m}`), '1m to 5m')
  assert.equal(drawn(T`\qtylist{1;2;3}{m}`), '1m, 2m and 3m')
  assert.equal(drawn(T`\numlist{7}`), '7')
  assert.equal(drawn(T`\ang{30;15;10}`), '30∘15′10′′')
  assert.equal(drawn(T`\ang{;;10}`), '10′′')
})

test('physics: derivatives, brackets, bra-ket, matrices', () => {
  const read: [string, string][] = [
    [T`\dv{x}`, 'dxd'], [T`\dv{f}{x}`, 'dxdf'], [T`\dv[2]{f}{x}`, 'dx2d2f'], [T`\dv*{f}{x}`, 'df/dx'], [T`\pdv{f}{x}{y}`, '∂x∂y∂2f'],
    [T`\int f \dd{x}`, '∫fdx'], [T`\dd[3]{r}`, 'd3r'], [T`\dd(\cos x)`, 'd(cosx)'], [T`\dd x`, 'dx'],
    [T`\qty(f(x) + 1)y`, '(f(x)+1)y'], [T`\qty[x]`, '[x]'], [T`\qty\{x\}`, '{x}'], [T`\qty{x}`, '{x}'], [T`\abs*{x}`, '∣x∣'],
    [T`\eval{x}_0^1`, 'x∣01'], [T`\eval(x|_0^1`, '(x∣01'], [T`\comm{A}{B}`, '[A,B]'],
    [T`\braket{a|b}`, '⟨a∣b⟩'], [T`\braket{a}{b}`, '⟨a∣b⟩'], [T`\ev{A}`, '⟨A⟩'], [T`\ev{A}{x}`, '⟨x∣A∣x⟩'], [T`\mel{a}{b}{c}`, '⟨a∣b∣c⟩'], [T`\op{a}{b}`, '∣a⟩⟨b∣'],
    [T`\mqty(a & b \\ c & d)`, '(acbd)'], [T`\mqty(\imat{2})`, '(1001)'], [T`\mqty(\dmat{1,2})`, '(12)'], [T`\mqty(\xmat*{a}{1}{2})`, '(a1a2)'],
    [T`x \qq{for} y`, 'xfory']
  ]
  for (const [tex, letters] of read) assert.equal(drawn(tex).replace(/x01$/, 'x∣01'), letters, tex)
  const html = (tex: string): string => renderBlocks(`$${tex}$`).blocks[0].html.replace(/<annotation[\s\S]*?<\/annotation>/g, '')
  assert.equal(html(T`\qty((a)+b)c`), html(T`\mathopen{}\left((a)+b\right)\mathclose{}c`)) // up to its own bracket
  assert.equal(drawn(T`\dv`), 'wrong')
  assert.equal(drawn(T`\qty(a`), 'wrong')
  assert.equal(drawn(T`\imat{99999999}`), 'wrong') // rows outside a matrix, but not that many
})

test('a command defined in a formula works in those after it, and only there', () => {
  assert.deepEqual(page(T`$\foo$

$$\newcommand{\foo}{X}\foo$$

$\foo^2$ and **$\foo$**

## A $\foo$

- $\foo$

$$\renewcommand{\foo}{Y}\foo$$

$\foo$`), [T`wrong: \foo`, 'X', 'X2 and X', '#A X', 'X', 'Y', 'Y'])
  assert.deepEqual(page('```latex\n' + T`\newcommand{\no}{N}` + '\n```\n\n' + T`$\no$`).at(-1), T`wrong: \no`)
})

test('commands KaTeX has, with an optional argument, and operators', () => {
  assert.deepEqual(page(T`$\newcommand{\R}{\mathbb{Q}}\newcommand{\abs}[1]{<#1>}\R\abs{x}$

$\newcommand{\p}[2][n]{#1#2}\p{a}\p[m]{b}$ then $\p{c}$

$\DeclareMathOperator{\foo}{foo}\foo x$

$\newcommand{\bar}{\foo Y}\bar$

$\bar$`), ['Q&lt;x&gt;', 'namb then nc', 'foox', 'fooY', 'fooY'])
})

test('a formula that only defines commands is shown as written', () => {
  assert.equal(renderBlocks(T`$$\newcommand{\a}{<b>}$$`).blocks[0].html, T`<div class="math-defs">\newcommand{\a}{&lt;b&gt;}</div>` + '\n')
})

test('a block drawn on its own knows the commands before it', () => {
  const source = T`$$\newcommand{\foo}{X}$$

$\foo$

$\renewcommand{\foo}{Y}$`
  const { commands, blocks } = renderBlocks(source, { metaOnly: true })
  assert.deepEqual(commands.map(({ at }) => at), [0, source.indexOf('$\\renew')])
  const before = commands.filter(({ at }) => at < blocks[1].from).map(({ tex }) => tex)
  assert.equal(seen(renderBlocks(T`$\foo$`, { definitions: '', commands: before }).blocks[0].html), 'X')
})

test('a formula in a kept block is drawn again when its command changes', () => {
  const source = (body: string): string => T`$$\newcommand{\foo}{${body}}$$

text $\foo$`
  assert.equal(page(source('X'))[1], 'text X')
  assert.equal(page(source('Z'))[1], 'text Z')
})

test('labels: the numbers they stand for', () => {
  const labels = (tex: string): unknown => JSON.parse((/data-labels="([^"]*)"/.exec(renderBlocks(`$$${tex}$$`).blocks[0].html)?.[1] ?? 'null').replace(/&quot;/g, '"'))
  assert.deepEqual(labels(T`x\label{a}`), [['eq:a', 0]])
  assert.deepEqual(labels(T`x\tag{A 1}\label{eq:a_b}`), [['eq:eq:a_b', 'A 1']])
  assert.deepEqual(labels(T`\begin{align}a\label{a}\\b\nonumber\label{b}\\c\tag{7}\label{c}\\d\label{d}\end{align}`), [['eq:a', 0], ['eq:c', '7'], ['eq:d', 1]])
  assert.deepEqual(labels(T`\begin{equation}\begin{split}a\\b\end{split}\label{a}\end{equation}`), [['eq:a', 0]])
  assert.equal(labels('x'), null)
  assert.match(renderBlocks(T`$$x\label{a}$$`).blocks[0].html, /class="eqn-num"/)
  // Only a real label gives a formula a number, and a command of the file can have given it one already.
  for (const tex of [T`x \\label y`, T`x \labels`]) assert.doesNotMatch(renderBlocks(`$$${tex}$$`).blocks[0].html, /eqn-num/, tex)
  // One with a number of its own is drawn as it is written, or it would get two.
  const own = [T`\begin{equation}x\label{a}\end{equation}`, T`x\tag{9}\label{a}`, T`\mine x\label{a}\end{equation}`]
  for (const tex of own) {
    const { html } = renderBlocks(T`$$\newcommand{\mine}{\begin{equation}}$$

$$${tex}$$`).blocks.at(-1)!
    assert.match(html, /data-labels="\[\[&quot;eq:a&quot;,/, tex)
    assert.ok(html.includes(`<annotation encoding="application/x-tex">${tex}</annotation>`), tex)
  }
})

test('references, in a formula or a sentence, but nothing else may write HTML', () => {
  for (const source of [T`see \eqref{a}`, T`see $\eqref{a}$`]) assert.match(renderBlocks(source).blocks[0].html, /data-eqref="eq:a" data-href="#eq:a"/)
  assert.match(renderBlocks(T`see \eqref{"<b>#1}`).blocks[0].html, /data-eqref="eq:__b__1"/)
  for (const tex of [T`\htmlData{img=x}{a}`, T`\htmlData{href=https://a.b}{x}`, T`\htmlId{user-content-a}{x}`, T`\href{https://a.b}{x}`, T`\htmlStyle{color:red}{x}`]) {
    assert.equal(drawn(tex), 'wrong', tex)
  }
})

test('\\(…\\) and \\[…\\] are formulas, escaped brackets are not', () => {
  const html = (source: string): string => renderBlocks(source).blocks.map((b) => b.html).join('')
  for (const source of [T`a \(x^2\) b`, T`a \(n\)`, T`a \(f(x)\), \(AB\)`, T`\(a\) is the length`, T`| \(j\) |
| - |`, T`\[x = 1\]`, T`a \[x = 1\] b`, '\\[\nx\n\\]', 'a\n\\[\nx\n\\]\nb', '- a\n\n  \\[\n  x\n  \\]', T`\[ a_1 \\[4pt] b \]`, T`\[\begin{pmatrix}0&1\\-1&0\end{pmatrix}\]`, T`# \(x\)`]) {
    assert.match(html(source), /class="katex/, source)
  }
  for (const source of [T`\[1\]`, T`\[TOC\]`, T`\[not a link\](u.md)`, T`\[--port=80\]`, T`a \(see below\)`, T`a \(\#1855\) \(2162\) \(v2\) \(1.34.0\)`, T`\(a\) the first`,
    T`- \(1\) the first`, T`\\(x\\)`, '`\\(x\\)`', '\\[\nx\n\ny\n\\]', T`\[<i>x0</i>, <i>y0</i>\]`, T`\(p \< 0\.05\)`, T`\[key=value name\]`]) {
    assert.doesNotMatch(html(source), /class="katex/, source)
  }
  assert.equal(html('a\n\\[\nx\n\\]\nb').match(/<p>/g)?.length, 2)
})

test('brackets in long texts are read once', () => {
  const ms = (text: string): number => {
    const began = performance.now()
    void [...allBracketMath(text)]
    renderBlocks(text)
    return performance.now() - began
  }
  for (const part of [T`\(a `, T`\[a `, T`\(AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.\) `, T`\[a^`, 'rgb(1 1 1 1 1 1 1 1 1 1 1 ']) {
    ms(part.repeat(500))
    assert.ok(ms(part.repeat(20_000)) < 2000, part)
  }
})
