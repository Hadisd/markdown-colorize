// The numbers of equations, and the \eqref and \ref to them. They depend on the whole page, so they are filled in there.

/** KaTeX numbers equations with CSS counters, which would start again in each part of the page (styles.ts). */
export function numberEquations(docEl: HTMLElement): void {
  const count: Record<string, number> = {} // one for what is seen, one for screen readers
  for (const mark of docEl.querySelectorAll('.eqn-num, .mml-eqn-num')) {
    const n = `${(count[mark.className] = (count[mark.className] ?? 0) + 1)}`
    if (mark.getAttribute('data-n') !== n) mark.setAttribute('data-n', n)
  }
  const references = docEl.querySelectorAll<HTMLElement>('[data-eqref]')
  if (references.length === 0) return
  const numbers = new Map<string, string>()
  for (const formula of docEl.querySelectorAll<HTMLElement>('.math-block[data-labels]')) {
    const own = formula.querySelectorAll('.eqn-num')
    for (const [id, n] of JSON.parse(formula.dataset.labels!) as [string, number | string][]) {
      const number = typeof n === 'string' ? n : own[n]?.getAttribute('data-n')
      if (number && !numbers.has(id)) numbers.set(id, number)
    }
  }
  for (const reference of references) {
    const number = numbers.get(reference.dataset.eqref!)
    let text: Element = reference
    while (text.firstElementChild) text = text.firstElementChild
    if (text.textContent !== (number ?? '??')) text.textContent = number ?? '??'
    reference.title = number ? '' : `No equation here has the label ${reference.dataset.eqref!.slice('eq:'.length)}`
  }
}
